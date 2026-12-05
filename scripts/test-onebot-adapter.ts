import "dotenv/config";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { encryptApiKey } from "../server/utils/credential-encryption";
import { loadOnebotConnections } from "../server/utils/channel-adapter/onebot/configure";
import { markOnebotReloadApplied } from "../server/utils/channel-adapter/onebot/runtime";
import { createOnebotMessageHandler } from "../server/utils/channel-adapter/onebot/serve";
import { createOnebotCapabilityRuntime, onebotCapabilityResourceDrivers } from "../server/utils/channel-adapter/onebot/capability-turn";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { ResourceCleanupScheduler } from "../server/utils/channel-adapter/onebot/resource-cleanup-scheduler";
import { startSupervisedOnebotRun } from "../server/utils/channel-adapter/onebot/runner";
import { readModelTurnDetail } from "../server/utils/model-turn-detail";
import { connectOnebot, POKE_CONTENT, resolveOnebotEvent, resolveOnebotPokeEvent, type OnebotHandlers, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("缺少 DATABASE_URL，OneBot 渠道测试无法运行。");

/** Reserve distinct ephemeral ports together, then release before the mock processes bind. */
async function allocateMockPorts(): Promise<number[]> {
  const reservations: ReturnType<typeof createServer>[] = [];
  try {
    const ports: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const server = createServer();
      reservations.push(server);
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          resolve();
        });
      });
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("无法分配 mock 端口。");
      ports.push(address.port);
    }
    assert.equal(new Set(ports).size, 3, "mock 端口必须互异");
    return ports;
  } finally {
    await Promise.all(reservations.map(server => new Promise<void>((resolve, reject) => {
      if (!server.listening) return resolve();
      server.close(error => error ? reject(error) : resolve());
    })));
  }
}
const [llmPort, wsPort, httpPort] = await allocateMockPorts();
const llmBaseUrl = `http://127.0.0.1:${llmPort}/v1`;
const onebotWsUrl = `ws://127.0.0.1:${wsPort}`;
const onebotHttpUrl = `http://127.0.0.1:${httpPort}`;
process.env.LLM_BASE_URL = llmBaseUrl;
process.env.LLM_API_KEY = "ci-only";
process.env.LLM_MODEL = "ci-channel-test";
process.env.ONEBOT_WS_URL = onebotWsUrl;
process.env.ONEBOT_HTTP_URL = onebotHttpUrl;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function spawnServer(script: string, env: NodeJS.ProcessEnv, readyMarker: string): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let settled = false;
    const onData = (data: Buffer) => {
      out += data.toString("utf8");
      if (out.includes(readyMarker) && !settled) {
        settled = true;
        cleanup();
        resolve(child);
      }
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      // A failed child is never returned to the caller's children list.
      // Kill it here, including timeout while the process is still alive.
      if (child.exitCode === null && child.signalCode === null) child.kill();
      reject(error);
    };
    const onError = (error: Error) => fail(error);
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      fail(new Error(`${script} 就绪前退出（code=${code}, signal=${signal}）。输出：${out.slice(0, 500)}`));
    const timer = setTimeout(() => {
      fail(new Error(`${script} 未在超时内就绪。输出：${out.slice(0, 500)}`));
    }, 20_000);
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("error", onError);
    child.once("exit", onExit);
    function cleanup() {
      clearTimeout(timer);
      child.stdout.off("data", onData);
      child.stderr.off("data", onData);
      child.off("error", onError);
      child.off("exit", onExit);
    }
  });
}

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await sleep(200);
  }
  throw new Error("等待条件超时。");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const suffix = randomUUID();
const characterId = randomUUID();
const connectionId = randomUUID();
const prismaGlobal = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
const previousPrisma = prismaGlobal.__yilingPrisma;
// Keep the mock row disabled to other processes. Only this client's N1 read of the exact
// isolated test connection sees it as active. Every other query retains real DB semantics.
prismaGlobal.__yilingPrisma = prisma.$extends({ query: { platformConnection: {
  async findUnique({ args, query }) {
    if (args.where.id !== connectionId || !args.select?.characterBindings) return query(args);
    const record = await query({ ...args, where: { ...args.where, status: "DISABLED" } });
    return record ? { ...record, status: "CONNECTED" } : record;
  },
} } });
let closeGateway: (() => Promise<void>) | undefined;
let fixtureUserId = "";
let fixtureOwnerIdentityId = "";

/**
 * 固定的小号 key。`platform_connections` 上有 `(platform, platformAccountKey)` 唯一约束,
 * 所以这个值一旦被上一次没跑完的用例留在库里，下一次就开始就撞 23505。
 *
 * 2026-11-07 就踩到了：一次 Ctrl-C 中断，cleanup 没执行，之后再跑直接
 * `duplicate key value violates unique constraint "platform_connections_platform_platformAccountKey_key"`。
 * 因此开跑前先把用同一套固定标识的残骸清掉 —— 这比“换独立数据库”省事，也不影响
 * 本机正在跑的真实适配器（它用的是真实 QQ 号，不是这个假号）。
 */
const FIXTURE_ACCOUNT_KEY = "123456789";

async function purgeStaleFixtures(): Promise<void> {
  const stale = await prisma.platformConnection.findMany({
    where: { platform: "qq-onebot", platformAccountKey: FIXTURE_ACCOUNT_KEY },
    select: { id: true },
  });
  for (const { id } of stale) {
    const bindings = await prisma.characterChannelBinding.findMany({
      where: { connectionId: id },
      select: { id: true, characterId: true },
    });
    for (const binding of bindings) {
      await prisma.conversation.deleteMany({ where: { channelBindingId: binding.id } }).catch(() => undefined);
      await prisma.character.deleteMany({ where: { id: binding.characterId } }).catch(() => undefined);
    }
    await prisma.onebotGroupAnnouncement.deleteMany({ where: { connectionId: id } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { entityType: "PlatformConnection", entityId: id } }).catch(() => undefined);
    await prisma.characterChannelBinding.deleteMany({ where: { connectionId: id } }).catch(() => undefined);
    await prisma.platformConnection.deleteMany({ where: { id } }).catch(() => undefined);
  }
  // Do not delete other runs' users by prefix; this run cleans only its own fixture below.
}
let conversationId = "";
let bindingId = "";

/**
 * 闸门早退只留一行 `[onebot] 群聊 {...}`，既没有消息落库也没有回执可查。
 * 所以把这一行接住 —— 否则「被闸门拦了」和「事件压根没进来」在断言层面长得一模一样。
 */
const roundLogs: string[] = [];
const originalConsoleLog = console.log;
console.log = (...args: unknown[]) => {
  roundLogs.push(args.map((value) => String(value)).join(" "));
  originalConsoleLog(...args);
};
const sawGroupRoundLog = (groupId: number, reason: string) => roundLogs.some(
  (line) => line.includes("[onebot] 群聊") && line.includes(`"groupId":"${groupId}"`) && line.includes(`"reason":"${reason}"`),
);
/**
 * 等一条闸门日志出现。
 *
 * 适配器是子进程，日志经 stdout 回传，有几十毫秒的缓冲。原来紧跟回复断言「必须按 direct 放行」，
 * 等于和日志赛跑 —— CI 上偶发红过一次（2026-10-31 实测：同一份代码重跑就绿）。
 * 断言本身的意图是「这一轮走了哪个闸门」，不是「日志什么时候到」，所以这里等到超时为止。
 */
const waitForGroupRoundLog = async (groupId: number, reason: string, timeoutMs = 8000): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (sawGroupRoundLog(groupId, reason)) return true;
    await sleep(100);
  }
  return sawGroupRoundLog(groupId, reason);
};

/**
 * 某一群最近几轮的批大小，从 `[onebot] 群聊 {...}` 日志里读。
 *
 * 只用于失败信息：引用断言红的时候，第一件要分清的事是「她没引用」还是
 * 「这一轮压根只有一条消息」（后者按规则本来就不该引用）。日志里现成有 `"messages":N`。
 */
const groupRoundSizes = (groupId: number): string[] => roundLogs
  .filter((line) => line.includes("[onebot] 群聊") && line.includes(`"groupId":"${groupId}"`))
  .map((line) => /"messages":(\d+)/.exec(line)?.[1] ?? "?")
  .slice(-4);

const children: ChildProcess[] = [];
try {
  children.push(await spawnServer("scripts/mock-llm-server.mjs", { LLM_MOCK_PORT: String(llmPort), LLM_MOCK_API_KEY: "ci-only" }, "mock-llm-ready"));
  children.push(await spawnServer("scripts/mock-onebot-gateway.mjs", { ONEBOT_MOCK_HTTP_PORT: String(httpPort), ONEBOT_MOCK_WS_PORT: String(wsPort), ONEBOT_MOCK_REQUIRE_TOKEN: "mock-ws-token" }, "mock-onebot-ready"));

  // 1. Seed a character (with a global scope) and an OneBot connection + default binding.
  //    先清上一次中断留下的同名 fixture，否则唯一约束直接挡住这一轮。
  await purgeStaleFixtures();
  const user = await prisma.user.create({ data: { username: `onebot-test-${suffix}`, passwordHash: "x", role: "ADMIN" }, select: { id: true } });
  fixtureUserId = user.id;
  await prisma.character.create({
    data: {
      id: characterId,
      ownerId: user.id,
      name: "测试角色",
      avatar: "测",
      basePrompt: "你是一个用于 OneBot 渠道联调的测试角色。",
      modelConfig: {},
      status: "ACTIVE",
      memoryScopes: { create: { scopeType: "CHARACTER_GLOBAL", scopeKey: `character:${characterId}:global` } },
    },
  });
  const credentialsCiphertext = Buffer.from(await encryptApiKey(JSON.stringify({
    wsUrl: onebotWsUrl,
    httpUrl: onebotHttpUrl,
    accessToken: "mock-ws-token",
    httpToken: "mock-http-token",
  })), "utf8");
  await prisma.platformConnection.create({
    data: {
      id: connectionId,
      platform: "qq-onebot",
      platformAccountKey: FIXTURE_ACCOUNT_KEY,
      displayName: "测试 QQ 小号",
      // 本机可能正跑着真实适配器；DISABLED 让它不会被 runner 加载，测试用直连验证协议层。
      status: "DISABLED",
      credentialsCiphertext,
      metadata: { onebotReloadRequestedAt: "2026-10-29T00:00:00.000Z", keep: { nested: true }, replyOnlyWhenMentioned: false },
    },
  });
  // 端到端这部分设为 all：每轮必须回复，仍经过短窗口攒批。
  // 攒批与闸门另有 test-onebot-group-chat.ts 专门测。
  const binding = await prisma.characterChannelBinding.create({
    data: { characterId, connectionId, status: "ACTIVE", routingKey: null, config: { groupChatMode: "all" } },
    select: { id: true },
  });
  bindingId = binding.id;

  // 2. The adapter discovers the connection and decrypts its credentials.
  // 只按本用例自己建的 id 找：库里可能还躺着真实连接（本地联调用的那个），断言总数会被它带偏。
  const records = await loadOnebotConnections(undefined, { includeDisabled: true });
  const record = records.find((item) => item.id === connectionId);
  assert(record, "The adapter must discover the OneBot connection.");
  assert.equal(record.config.wsUrl, onebotWsUrl);
  assert.equal(record.config.httpUrl, onebotHttpUrl);
  assert.equal(record.config.accessToken, "mock-ws-token");
  assert.equal(record.config.httpToken, "mock-http-token");
  // 这个用例显式设了「所有消息都回复」，后面才好用「不 @ 也回」的群消息验证端到端链路。
  // 「默认仅 @ 回复」这个安全默认值由 configure.ts 兜底（没写时取 true），不在这里重复断言。
  assert.equal(record.replyOnlyWhenMentioned, false);
  // self_id 缺失时靠它判断「@ 的是不是她」，所以连接上必须带着小号自己的号。
  assert.equal(record.accountQq, "123456789");
  assert.equal(record.reloadRequestedAt, "2026-10-29T00:00:00.000Z");
  // A newer request/config save must survive acknowledgment of the initial loaded request.
  await prisma.platformConnection.update({ where: { id: connectionId }, data: {
    metadata: { onebotReloadRequestedAt: "2026-10-29T00:00:01.000Z", keep: { nested: true }, replyOnlyWhenMentioned: true },
  } });
  await markOnebotReloadApplied(connectionId, record.reloadRequestedAt!);
  const acknowledged = await prisma.platformConnection.findUniqueOrThrow({ where: { id: connectionId } });
  assert.deepEqual(acknowledged.metadata, {
    onebotReloadRequestedAt: "2026-10-29T00:00:01.000Z",
    onebotReloadAppliedAt: "2026-10-29T00:00:00.000Z",
    keep: { nested: true }, replyOnlyWhenMentioned: true,
  });

  // 3. Unit-check the segment flattening + event resolution before the live round-trip.
  const resolved = resolveOnebotEvent({
    post_type: "message",
    message_type: "group",
    self_id: 123456789,
    message_id: 42,
    user_id: 111,
    group_id: 999,
    sender: { user_id: 111, nickname: "小明", card: "小明(群)" },
    message: [
      { type: "text", data: { text: "你好" } },
      { type: "at", data: { qq: 123456789 } },
      { type: "image", data: { url: "http://x/y.png" } },
    ],
  });
  assert(resolved, "A group message must resolve.");
  assert.equal(resolved.conversationKey, "g:999");
  assert.equal(resolved.content, "你好@123456789[图片]");
  assert.equal(resolved.displayName, "小明(群)");

  // 3a. 戳一戳：notice 不是 message，但戳的是她本人时要翻译成一条可处理的入站事件。
  const pokeAtSelf = resolveOnebotPokeEvent({
    post_type: "notice",
    notice_type: "notify",
    sub_type: "poke",
    self_id: 123456789,
    group_id: 999,
    user_id: 111,
    target_id: 123456789,
    action: "拍了拍",
    suffix: "我的脑袋",
  });
  assert(pokeAtSelf, "戳她本人要能解析出来。");
  assert.equal(pokeAtSelf.messageType, "group");
  assert.equal(pokeAtSelf.conversationKey, "g:999");
  assert.equal(pokeAtSelf.content, POKE_CONTENT, "正文统一成动作，模型才知道这是戳不是说话。");
  assert.equal(pokeAtSelf.poke?.targetId, "123456789");
  assert.equal(pokeAtSelf.userId, "111", "发件人是戳她的那个人。");
  assert(
    resolveOnebotPokeEvent({
      post_type: "notice",
      notice_type: "notify",
      sub_type: "poke",
      self_id: 123456789,
      group_id: 999,
      user_id: 111,
      target_id: 666,
    }) === null,
    "戳的是别人 → 直接丢掉，连背景都不进。",
  );
  assert(
    resolveOnebotPokeEvent({
      post_type: "notice",
      notice_type: "notify",
      sub_type: "poke",
      group_id: 999,
      user_id: 111,
      target_id: 666,
    }) === null,
    "没有 self_id 就不知道自己是不是被戳的那个。",
  );
  assert.equal(resolveOnebotPokeEvent(resolved.data), null, "普通消息不该被当成戳。");
  const privatePoke = resolveOnebotPokeEvent({
    post_type: "notice",
    notice_type: "notify",
    sub_type: "poke",
    self_id: 123456789,
    user_id: 111,
    sender_id: 111,
    target_id: 123456789,
  });
  assert(privatePoke, "私聊里的戳同样要叫她。");
  assert.equal(privatePoke.messageType, "private");
  assert.equal(privatePoke.conversationKey, "c:111");

  const limits = { capacity: 512, usageHigh: 512, usageLow: 0, cleanupHigh: 512, cleanupLow: 0,
    batchSize: 32, retryMinMs: 5, retryMaxMs: 25, patrolMs: 50, finalPassMs: 100 };
  const now = () => performance.now();
  const ledger = new ResourceLedger({ limits, now, drivers: onebotCapabilityResourceDrivers });
  const runtime = createOnebotCapabilityRuntime(ledger, { policy: { ttlMs: 100, batchSize: 16, intervalMs: 25 }, now });
  const resources = new ResourceCleanupScheduler(ledger, limits, { now, repairPending: runtime.repairPendingScan });
  const controller = new AbortController();
  assert(await resources.start(controller.signal));
  const boundReplies = new Set<string>();
  const handler = createOnebotMessageHandler(record, { ...runtime,
    beginCapabilityTurn(...args: Parameters<typeof runtime.beginCapabilityTurn>) {
      const control = runtime.beginCapabilityTurn(...args);
      if (!control) return null;
      return { ...control, turn: { ...control.turn, async replySender(...reply: Parameters<typeof control.turn.replySender>) {
        const receipt = await control.turn.replySender(...reply);
        if (!receipt?.refused) boundReplies.add(args[0].conversationKey.slice(0, 2));
        return receipt;
      } } };
    },
  });
  const ready = Promise.withResolvers<void>();
  let ingress!: OnebotHandlers;
  type Outcome = Awaited<ReturnType<typeof handler>>;
  const outcomes = new WeakMap<OnebotResolvedEvent, ReturnType<typeof Promise.withResolvers<Outcome>>>();
  function dispatchTrusted(event: OnebotResolvedEvent) {
    const dispatched = Promise.withResolvers<Outcome>();
    outcomes.set(event, dispatched);
    void ingress.onMessage(event);
    return dispatched.promise;
  }
  const run = startSupervisedOnebotRun({ record, controller,
    connect(config, handlers, signal) { ingress = handlers; return connectOnebot(config, handlers, signal); },
    log(event) { if (event.event === "onebot-connected") ready.resolve(); },
    handleEvent: Object.assign(async (event: OnebotResolvedEvent) => {
      try {
        const outcome = await handler(event);
        outcomes.get(event)?.resolve(outcome);
        return outcome;
      } catch (error) { outcomes.get(event)?.reject(error); throw error; }
    }, { stop: handler.stop }),
  });
  closeGateway = async () => { run.stop(); try { await run.done; } finally { resources.finish(); } };
  await Promise.race([ready.promise, waitFor(async () => false, 3000)]);

  // 3b. WS 鉴权与握手次数：token 只能挂查询参数（Node 内置 WebSocket 加不了自定义头），
  // 且一次连接只该有一次握手 —— 反复重连会在这条断言上炸。
  const readHandshakes = async () => ((await (await fetch(`${onebotHttpUrl}/__mock/handshakes`)).json()) as {
    handshakes: Array<{ url: string; query: Record<string, string>; authorization: string | null; authorized: boolean }>;
  }).handshakes;
  const firstHandshakes = await readHandshakes();
  assert.equal(firstHandshakes.length, 1, "连上一次就够，不能反复握手。");
  assert.equal(firstHandshakes[0]!.authorized, true, "握手必须带上 WS token。");
  assert.equal(
    firstHandshakes[0]!.query.access_token,
    "mock-ws-token",
    "token 必须拼成 ?access_token= 查询参数。",
  );

  // 4. Emit a group message event and wait for a reply.
  await fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "group",
        self_id: 123456789,
        message_id: 1,
        user_id: 111,
        group_id: 999,
        sender: { user_id: 111, nickname: "小明" },
        message: [{ type: "text", data: { text: "你好呀" } }],
      },
    }),
  });

  await waitFor(async () => {
    const res = await fetch(`${onebotHttpUrl}/__mock/messages`);
    const payload = await res.json() as { messages: unknown[] };
    return payload.messages.length >= 1;
  });

  const sent = (await (await fetch(`${onebotHttpUrl}/__mock/messages`)).json()) as { messages: Array<Record<string, unknown>> };
  assert.equal(sent.messages.length, 1, "Exactly one reply must be sent for one event.");
  const sentMessage = sent.messages[0]!;
  assert.equal(sentMessage.action, "send_group_msg");
  assert.equal((sentMessage.body as Record<string, unknown>).group_id, 999);
  assert(String((sentMessage.body as Record<string, unknown>).message).includes("CI 模拟模型回复"), "The reply must come from the mock LLM.");

  // 5. The conversation and both messages are persisted, with an ExternalIdentity created.
  const conversation = await prisma.conversation.findFirst({
    where: { channelBindingId: bindingId, externalConversationId: "g:999" },
    select: { id: true },
  });
  assert(conversation, "A channel conversation must be persisted.");
  conversationId = conversation.id;
  const messages = await prisma.message.findMany({ where: { conversationId }, orderBy: { occurredAt: "asc" } });
  assert.equal(messages.length, 2);
  assert.equal(messages[0]!.role, "USER");
  assert.equal(messages[1]!.role, "ASSISTANT");

  const identity = await prisma.externalIdentity.findUnique({
    where: { platform_platformUid: { platform: "qq-onebot", platformUid: "111" } },
  });
  assert(identity, "An ExternalIdentity must be upserted for the OneBot author.");

  // 6. A re-delivered event with the same message id is deduplicated.
  await fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "group",
        self_id: 123456789,
        message_id: 1,
        user_id: 111,
        group_id: 999,
        sender: { user_id: 111, nickname: "小明" },
        message: [{ type: "text", data: { text: "重复消息" } }],
      },
    }),
  });
  await sleep(1500);
  const afterDuplicate = (await (await fetch(`${onebotHttpUrl}/__mock/messages`)).json()) as { messages: unknown[] };
  assert.equal(afterDuplicate.messages.length, 1, "A duplicate event must not trigger a second reply.");

  // 7. 表情：开关打开后正文一条、表情单独一条；额度用完后只发正文（不再跟表情）。
  // 额度显式配成「1 分钟 1 张」：默认 10 分钟 3 张的话，下面两条回复都还在额度里，
  // 断言就验不到「用完就停」这件事了。
  const readSent = async () => ((await (await fetch(`${onebotHttpUrl}/__mock/messages`)).json()) as {
    messages: Array<{ action: string; body: Record<string, unknown> }>;
  }).messages;
  const emitText = (messageId: number, text: string) => fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "group",
        self_id: 123456789,
        message_id: messageId,
        user_id: 111,
        group_id: 999,
        sender: { user_id: 111, nickname: "小明" },
        message: [{ type: "text", data: { text } }],
      },
    }),
  });

  const beforeFaces = (await readSent()).length;
  await prisma.character.update({
    where: { id: characterId },
    data: { modelConfig: { emojiEnabled: true, emojiWindowMinutes: 1, emojiPerWindow: 1 } },
  });

  await emitText(2, "你猜");
  await waitFor(async () => (await readSent()).length >= beforeFaces + 2);
  const withFace = await readSent();
  assert.equal(withFace.length, beforeFaces + 2, "一次回复带表情时，恰好是正文加表情两条。");
  assert(String(withFace[beforeFaces]!.body.message).includes("CI 模拟模型回复"), "正文必须先发。");
  assert.deepEqual(
    withFace[beforeFaces + 1]!.body.message,
    [{ type: "face", data: { id: "0" } }],
    "表情必须是独立的 face 段，不能拼进正文。",
  );

  await emitText(3, "然后呢");
  await waitFor(async () => (await readSent()).length >= beforeFaces + 3);
  await sleep(800);
  const cooled = await readSent();
  assert.equal(cooled.length, beforeFaces + 3, "额度用完后只发正文，不再跟一张表情。");
  assert.equal(typeof cooled[beforeFaces + 2]!.body.message, "string", "额度用完时发出去的必须是纯文本。");

  // 表情段不进 content（否则会被当成用户打的字），只记在 metadata 里。
  const assistantMeta = await prisma.message.findMany({
    where: { conversationId, role: "ASSISTANT" },
    orderBy: { occurredAt: "asc" },
    select: { content: true, metadata: true },
  });
  const faceIdsPerReply = assistantMeta.map((item) => (item.metadata as { faceIds?: string[] } | null)?.faceIds ?? []);
  assert.deepEqual(faceIdsPerReply, [[], ["0"], []], "只有开了开关的那一条带 faceIds。");
  assert(
    assistantMeta.every((item) => !item.content.includes("face")),
    "正文里不能残留任何段标记。",
  );

  const stillOneHandshake = await readHandshakes();
  assert.equal(
    stillOneHandshake.length,
    1,
    `整个用例期间连接一直活着，不该再有第二次握手。握手记录：${JSON.stringify(stillOneHandshake)}`,
  );

  // 8. 群公告：管理员拟稿 → 回复草稿 → 确认发布才真正调用公告接口。普通成员不能触发。
  await prisma.platformConnection.update({
    where: { id: connectionId },
    data: { metadata: { onebotReloadRequestedAt: "2026-10-29T00:00:01.000Z", keep: { nested: true }, replyOnlyWhenMentioned: false, groupAnnouncementEnabled: true } },
  });
  record.groupAnnouncementEnabled = true;

  const readNotices = async () => ((await (await fetch(`${onebotHttpUrl}/__mock/notices`)).json()) as {
    notices: Array<{ body: Record<string, unknown> }>;
  }).notices;
  const emitAs = (messageId: number, userId: number, role: string, text: string) => fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "group",
        self_id: 123456789,
        message_id: messageId,
        user_id: userId,
        group_id: 999,
        sender: { user_id: userId, nickname: role === "owner" ? "群主" : role === "admin" ? "管理员" : "群友", role },
        message: [{ type: "at", data: { qq: 123456789 } }, { type: "text", data: { text } }],
      },
    }),
  });

  const beforeAnnouncement = (await readSent()).length;
  await emitAs(10, 222, "owner", " 写个群公告：周末活动");
  await waitFor(async () => (await readSent()).length >= beforeAnnouncement + 1);
  const draftReply = String((await readSent())[beforeAnnouncement]!.body.message);
  assert(draftReply.includes("公告草稿"), "管理员请求后必须先回复草稿，而不是直接发公告。");
  assert(draftReply.includes("CI 公告草稿"), "草稿正文来自模型。");
  assert.equal((await readNotices()).length, 0, "未确认前不能调用公告接口。");

  const pendingRows = await prisma.onebotGroupAnnouncement.findMany({ where: { connectionId } });
  assert.equal(pendingRows.length, 1, "必须落一条待确认草稿。");
  assert.equal(pendingRows[0]!.status, "PENDING");
  assert.equal(pendingRows[0]!.requestedBy, "222");

  await emitAs(11, 222, "owner", "确认发布");
  await waitFor(async () => (await readNotices()).length >= 1);
  const notices = await readNotices();
  assert.equal(notices.length, 1, "确认一次只发一条公告。");
  assert.equal(notices[0]!.body.group_id, 999);
  assert(String(notices[0]!.body.content).includes("CI 公告草稿"), "公告内容必须是确认过的那份草稿。");
  const published = await prisma.onebotGroupAnnouncement.findUniqueOrThrow({ where: { id: pendingRows[0]!.id } });
  assert.equal(published.status, "PUBLISHED");
  assert(published.publishedAt, "发布成功必须记录时间。");
  const readAnnouncementAudit = () => prisma.auditLog.findFirst({
    where: { entityType: "PlatformConnection", entityId: connectionId, action: "channel.group_announcement_published" },
  });
  // 审计写在公告接口回执之后、给用户回话之前；公告接口回执先到，别在这里和落库赛跑。
  await waitFor(async () => Boolean(await readAnnouncementAudit()));
  const audit = await readAnnouncementAudit();
  assert(audit, "群公告发布必须留审计记录。");

  // 普通成员即使 @ 她也只能走普通聊天，不能产生草稿或公告。
  const beforeMember = (await readSent()).length;
  await emitAs(12, 333, "member", "写个群公告：我来发");
  await waitFor(async () => (await readSent()).length >= beforeMember + 1);
  assert.equal((await prisma.onebotGroupAnnouncement.count({ where: { connectionId } })), 1, "普通成员不能新增草稿。");
  assert.equal((await readNotices()).length, 1, "普通成员不能发布公告。");

  // 重复投递确认事件不能二次发布。
  await emitAs(11, 222, "owner", "确认发布");
  await sleep(1200);
  assert.equal((await readNotices()).length, 1, "重复确认不能重复发布。");

  // 9. 群发言频率：每 10 分钟最多 2 条时，第 3 条必须静默（不调模型、不发消息）。
  await prisma.characterChannelBinding.update({
    where: { id: bindingId },
    data: { config: { groupChatMode: "all", replyWindowMinutes: 10, replyLimitPerWindow: 2 } },
  });
  record.bindings[0]!.replyWindowMinutes = 10;
  record.bindings[0]!.replyLimitPerWindow = 2;

  /** `mention` 传 `true` = @ 她本人，传数字 = @ 那个 QQ，传 `"all"` = @ 全体。 */
  type GroupMention = boolean | number | "all";
  const groupEventOf = (
    groupId: number,
    messageId: number,
    text: string,
    userId: number,
    mention: GroupMention,
  ): Record<string, unknown> => ({
    post_type: "message",
    message_type: "group",
    self_id: 123456789,
    message_id: messageId,
    user_id: userId,
    group_id: groupId,
    sender: { user_id: userId, nickname: userId === 222 ? "主人" : userId === 666 ? "外部 bot" : "群友", role: "member" },
    message: mention === false
      ? [{ type: "text", data: { text } }]
      : [
        { type: "at", data: { qq: mention === true ? 123456789 : mention } },
        { type: "text", data: { text } },
      ],
  });

  const emitToGroup = (
    groupId: number,
    messageId: number,
    text: string,
    userId = 444,
    mention: GroupMention = false,
  ) => fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event: groupEventOf(groupId, messageId, text, userId, mention) }),
  });

  /** 模拟部分网关把整条消息拍平成字符串，而不是 OneBot 段数组。 */
  const emitRawGroupMessage = (
    groupId: number,
    messageId: number | string,
    message: string,
    userId = 444,
  ) => fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "group",
        self_id: 123456789,
        message_id: messageId,
        user_id: userId,
        group_id: groupId,
        sender: { user_id: userId, nickname: "群友", role: "member" },
        message,
      },
    }),
  });
  const groupReplies = async () => (await readSent()).filter(
    (item) => item.action === "send_group_msg" && Number(item.body.group_id) === 1001,
  );
  const assistantCount = async (groupId: number) => {
    const conversation = await prisma.conversation.findFirst({
      where: { channelBindingId: bindingId, externalConversationId: `g:${groupId}` },
      select: { id: true },
    });
    return conversation
      ? prisma.message.count({ where: { conversationId: conversation.id, role: "ASSISTANT" } })
      : 0;
  };
  const groupAssistantCount = () => assistantCount(1001);
  const userCount = async (groupId: number) => {
    const conversation = await prisma.conversation.findFirst({
      where: { channelBindingId: bindingId, externalConversationId: `g:${groupId}` },
      select: { id: true },
    });
    return conversation
      ? prisma.message.count({ where: { conversationId: conversation.id, role: "USER" } })
      : 0;
  };

  // 三条消息分三轮发：群聊统一攒批后，「同时涌入」会合成一轮，
  // 这里要验证的是「已经说到上限后还要静默」，所以一条一条等回执。
  record.bindings[0]!.groupChat.mentionWindowSeconds = 1;
  await emitToGroup(1001, 20, "第一条");
  await waitFor(async () => (await groupAssistantCount()) >= 1);
  await emitToGroup(1001, 21, "第二条");
  await waitFor(async () => (await groupAssistantCount()) >= 2);
  await emitToGroup(1001, 22, "第三条应该被静默");
  await sleep(2500);
  assert.equal(await groupAssistantCount(), 2, "达到上限后的消息必须被限流挡住，不能一起放行。");
  const sentTexts = (await groupReplies()).map((item) => String(item.body.message));
  assert(!sentTexts.some((text) => text.includes("第三条应该被静默")), "被静默的请求不能发出回复。");
  const rateConversation = await prisma.conversation.findFirst({
    where: { channelBindingId: bindingId, externalConversationId: "g:1001" },
    select: { id: true },
  });
  assert(rateConversation, "限流群也要有会话记录。");

  // 9.5 群聊只回 @ 她的：别人的闲聊不能进模型，@ 了才回。
  const mentionBinding = record.bindings[0]!;
  const previousGroupChat = mentionBinding.groupChat;
  mentionBinding.groupChat = { ...previousGroupChat, mode: "ambient", aliases: ["测试别名"] };
  mentionBinding.groupChatModes = { "1003": "mention" };
  const dispatchMentionGroup = async (id: number, text: string, userId: number, mention: GroupMention) => {
    const event = resolveOnebotEvent(groupEventOf(1003, id, text, userId, mention));
    assert(event);
    return dispatchTrusted(event);
  };
  const ignoredMention = { status: "ignored", reason: "not_mentioned" };
  assert.deepEqual(await dispatchMentionGroup(40, "这是别人在聊天", 555, false), ignoredMention);
  assert.deepEqual(await dispatchMentionGroup(401, "测试别名在吗", 555, false), ignoredMention);
  assert.deepEqual(await dispatchMentionGroup(402, "广播不算点名", 555, "all"), ignoredMention);
  assert.equal((await dispatchMentionGroup(41, "叫她一声", 555, true)).status, "buffered");
  assert(await waitForGroupRoundLog(1003, "direct"), "真实 @ 应完成回复并登记话题。");
  assert.equal(await assistantCount(1003), 1);
  assert.deepEqual(await dispatchMentionGroup(403, "接着刚才的话题", 555, false), ignoredMention,
    "按群设置仅被 @ 时，同一参与者的无 @ 续句也不能触发回复。");
  mentionBinding.groupChat = previousGroupChat;
  mentionBinding.groupChatModes = {};

  // 9.6 自然接话：一段连发合成一轮只回一条；闸门不过时整轮不进模型。
  const ambientSettings = {
    mode: "ambient" as const,
    batchWindowSeconds: 3,
    mentionWindowSeconds: 1,
    minGapSeconds: 0,
    dailyMax: 0,
    quietStart: "00:00",
    quietEnd: "00:00",
    ambientChance: 1,
    aliases: [],
  };
  await prisma.characterChannelBinding.update({
    where: { id: bindingId },
    data: { config: { groupChatMode: "ambient", batchWindowSeconds: 3, mentionWindowSeconds: 1, minGapSeconds: 0, dailyMax: 0, quietStart: "00:00", quietEnd: "00:00", ambientChance: 1 } },
  });
  record.bindings[0]!.groupChat = { ...ambientSettings };
  await Promise.all([
    emitToGroup(1004, 50, "今天好热", 555, false),
    emitToGroup(1004, 51, "热死了", 556, false),
  ]);
  await sleep(6500);
  assert.equal(await assistantCount(1004), 1, "同一轮里的几条消息只该回一条，不能一句一答。");
  assert.equal(await userCount(1004), 2, "这一轮的每条用户消息都要落库，不能只留第一条。");

  // 9.6.1 被闸门挡下、但确实是 @ 她的轮次：原文仍要落库（storedReason=mentioned）。
  // 用「每日上限」挡：@ 能绕过安静时段和最短间隔，但绕不过 dailyMax，所以这是
  // 唯一能稳定制造的「@ 了她、却没回」的场景。
  {
    const limitedConfig = {
      groupChatMode: "mention",
      batchWindowSeconds: 3,
      mentionWindowSeconds: 1,
      minGapSeconds: 0,
      dailyMax: 1,
      quietStart: "00:00",
      quietEnd: "00:00",
      ambientChance: 1,
    };
    await prisma.characterChannelBinding.update({ where: { id: bindingId }, data: { config: limitedConfig } });
    record.bindings[0]!.groupChat = { ...ambientSettings, mode: "mention", dailyMax: 1 };
    await emitToGroup(1009, 90, "先回我一句", 555, true);
    await waitFor(async () => (await assistantCount(1009)) >= 1);
    // 额度已用满：这一条仍然 @ 她，但闸门会以 daily_limit 挡下。
    await emitToGroup(1009, 91, "再叫你一声", 555, true);
    await sleep(4000);
    assert.equal(await assistantCount(1009), 1, "额度用完后再 @ 也不该回。");
    assert.equal(await userCount(1009), 2, "@ 她被额度挡下时，这一轮原文仍要落库。");
    const mentioned = await prisma.message.findFirst({
      where: {
        conversation: { is: { channelBindingId: bindingId, externalConversationId: "g:1009" } },
        metadata: { path: ["storedReason"], equals: "mentioned" },
      },
      select: { id: true },
    });
    assert(mentioned, "被挡下的点名轮次要标 storedReason=mentioned，方便按原因做保留策略。");
    await prisma.characterChannelBinding.update({
      where: { id: bindingId },
      data: {
        config: {
          groupChatMode: "ambient",
          batchWindowSeconds: 3,
          mentionWindowSeconds: 1,
          minGapSeconds: 0,
          dailyMax: 0,
          quietStart: "00:00",
          quietEnd: "00:00",
          ambientChance: 1,
        },
      },
    });
    record.bindings[0]!.groupChat = { ...ambientSettings };
  }

  // 闸门不通过（抽中概率 0）时，整轮直接丢掉：不调模型、不落库、不发消息。
  record.bindings[0]!.groupChat.ambientChance = 0;
  await emitToGroup(1005, 60, "跟他完全无关的闲聊", 555, false);
  await sleep(5000);
  assert.equal(await assistantCount(1005), 0, "闸门不过时不该落助手消息。");
  assert.equal(await userCount(1005), 0, "闸门不过时连用户消息都不落库，省得下次重投再判一遍。");
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };

  // 9.7 按群覆盖模式：同一条绑定挂多个群时，各群走自己那一档。
  // 默认档设成「自然接话 + 抽签概率 0」= 无关闲聊一律不接，只有被覆盖的群例外。
  record.bindings[0]!.groupChat = { ...ambientSettings, ambientChance: 0 };
  record.bindings[0]!.groupChatModes = { "1006": "all" };
  await emitToGroup(1006, 70, "这个群设了全都回", 555, false);
  await waitFor(async () => (await assistantCount(1006)) >= 1);
  assert.equal(await assistantCount(1006), 1, "覆盖成「全都回」的群必须回，哪怕默认档抽签不过。");
  await emitToGroup(1007, 71, "这个群沿默认档", 555, false);
  await sleep(5000);
  assert.equal(await assistantCount(1007), 0, "没被覆盖的群仍沿默认档：抽签不过就该静默。");
  record.bindings[0]!.groupChatModes = {};
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };

  /**
   * 9.8 引用与 @ 分开管：
   *   - 回「中间夹了别人话」的那句 → 引用，但**不** @（用户原话：经常 @ 也不好）；
   *   - 回的就是最新一条 → 连引用都不要，纯文本；
   *   - 主动点名某人 → 只 @，不引用。
   */
  const groupSends = async (groupId: number) => (await readSent()).filter(
    (item) => item.action === "send_group_msg" && Number(item.body.group_id) === groupId,
  );
  const findSegments = (sends: Array<{ body: Record<string, unknown> }>, type: string) => sends
    .map((item) => item.body.message as unknown)
    .find((message): message is Array<{ type: string; data: Record<string, unknown> }> =>
      Array.isArray(message) && message.some((segment) => segment.type === type));

  // 冻结攒批定时器，直接走与 WS 相同的 handler 入口。
  // 两条都确认入缓冲后才推进时钟，不依赖 HTTP/WS 延迟或机器调度速度。
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const event of [
      groupEventOf(1008, 80, "CI_QUOTE_REPLY 你刚说的那句什么意思", 555, false),
      groupEventOf(1008, 81, "对了我明天请假", 556, false),
    ]) {
      const resolved = resolveOnebotEvent(event);
      assert(resolved);
      assert.equal((await dispatchTrusted(resolved)).status, "buffered", "引用测试的两条消息必须先进入缓冲。");
    }
    mock.timers.tick(3000);
  } finally {
    mock.timers.reset();
  }
  await waitFor(async () => (await assistantCount(1008)) >= 1);
  assert.ok(await waitForGroupRoundLog(1008, "all_messages"));
  assert.deepEqual(groupRoundSizes(1008), ["2"], "引用旧消息的前提是两条消息在同一轮。");
  const quotedSegments = findSegments(await groupSends(1008), "reply");
  assert.ok(
    quotedSegments,
    `接的不是最新一条时必须引用，否则认不出接的是哪句。（本轮批大小：${groupRoundSizes(1008).join(",") || "未知"} 条）`,
  );
  assert.deepEqual(
    quotedSegments.map((segment) => segment.type),
    ["reply", "text"],
    "只引用、不 @：引用已经指明接哪句，再 @ 一次就是多余提醒。",
  );
  assert.equal(String(quotedSegments[0]!.data.id), "80", "引用的是她决定接的那条消息。");

  // 回的就是最新一条：模型照惯例给了 replyToMessageId，代码要把它丢掉。
  await emitToGroup(1026, 92, "CI_QUOTE_REPLY 在吗", 557, false);
  await waitFor(async () => (await assistantCount(1026)) >= 1);
  const adjacentSends = (await groupSends(1026)).map((item) => item.body.message as unknown);
  const hasQuoteOrAt = (message: unknown) => Array.isArray(message)
    && message.some((segment) => segment.type === "reply" || segment.type === "at");
  assert.ok(adjacentSends.some((message) => typeof message === "string"), "回上一条时正文要按纯文本发。");
  assert.ok(adjacentSends.every((message) => !hasQuoteOrAt(message)), "回上一条不该带引用块，也不该带 @。");

  // 主动点名：只 @ 那个人，不引用。
  await emitToGroup(1010, 95, "CI_AT_REPLY 你们都在干嘛", 558, false);
  await waitFor(async () => (await assistantCount(1010)) >= 1);
  const atSegments = findSegments(await groupSends(1010), "at");
  assert.ok(atSegments, "主动点名必须发 at 段 —— 这是唯一会给对方亮提醒的方式。");
  assert.deepEqual(
    atSegments.map((segment) => segment.type),
    ["at", "text"],
    "点名不需要引用：引用回答「接哪句」，这里是在叫人。",
  );
  assert.equal(String(atSegments[0]!.data.qq), "558", "@ 的必须是那条消息的作者。");

  /**
   * 9.9 别人 @ 别人，不是 @ 她：「全都回」档也不该抢话。
   *
   * 「全都回」的原意是「每一轮都接」，不是「连别人的私事也插一嘴」。
   * 判据只认 at 段：@all 里有她，算叫她；只 @ 了第三个人，才算「这轮不是找她的」。
   */
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };
  await emitToGroup(1011, 96, "你那边迁移是怎么做的，我需要适配一下", 555, 666);
  await sleep(5000);
  assert.equal(await assistantCount(1011), 0, "别人 @ 别人时不能抢话，哪怕这个群设的是「全都回」。");
  assert.equal((await groupSends(1011)).length, 0, "被闸门挡下的一轮不该有任何 send_group_msg。");
  assert.ok(await waitForGroupRoundLog(1011, "addressed_to_others"), "日志要写明是被「@ 的是别人」挡下的，否则事后无法区分是没收到还是被拦了。");

  // 对照：同一个群、同一个说话人，只要 @ 的是她，就照常回 —— 证明上面挡下来的原因是 at 段指向，不是群本身哑了。
  await emitToGroup(1011, 97, "那你说说看", 555, true);
  await waitFor(async () => (await assistantCount(1011)) >= 1);
  assert.equal(await assistantCount(1011), 1, "@ 她本人时照常回，说明差别只在 at 段指向谁。");

  // @all 是冲着所有人说的，她也是其中之一，不能被当成「别人的私事」挡掉。
  await emitToGroup(1012, 98, "全体注意一下", 555, "all");
  await waitFor(async () => (await assistantCount(1012)) >= 1);
  assert.equal(await assistantCount(1012), 1, "@all 不能算「@ 的是别人」，否则群里喊话她永远不接。");

  // 切到「仅 @ 时回复」档，确保下面测试只验证是否识别为真实 at。
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "mention" };
  // 字符串消息里的普通文本「@QQ」不能冒充真正的 CQ at 段。
  // 但真正的 CQ:at 字符串仍须识别，兼容把消息拍平的网关。
  await emitRawGroupMessage(1013, 99, "@123456789 这个号码只是正文，不是在叫她");
  await sleep(2500);
  assert.equal(await assistantCount(1013), 0, "字符串正文手打 @self QQ 不能触发回复。");
  // Message IDs are globally deduplicated across the application, not scoped to a group.
  // Use a fresh numeric OneBot ID so earlier CI fixtures cannot make this event look replayed.
  const rawMentionMessageId = String(9_000_000_000_000 + Number.parseInt(randomUUID().slice(0, 10), 16));
  await emitRawGroupMessage(1014, rawMentionMessageId, "[CQ:at,qq=123456789] 这次是真的叫你");
  await waitFor(async () => (await assistantCount(1014)) >= 1);
  assert.equal(await assistantCount(1014), 1, "字符串消息中的真实 CQ at 仍应触发回复。");

  /**
   * 9.9b 被挡下的 @other 轮次也要把「@ 的是谁」写进库。
   *
   * 这一条是长期记忆认错人的源头：只存 `@<外部账号>` + mentionTargets:["other"]，
   * 提炼模型不知道这个号是另一个 AI，会把它写成当前角色自己。目标身份必须
   * 以「代号 + 显示名 + kind」落库，且真实 QQ 不冒充自己。
   */
  const blockedAi = await prisma.externalIdentity.upsert({
    where: { platform_platformUid: { platform: "qq-onebot", platformUid: "666" } },
    create: {
      platform: "qq-onebot", platformUid: "666", displayName: "外部 bot",
      kind: "AI", status: "UNVERIFIED",
    },
    update: { displayName: "外部 bot", kind: "AI" },
  });
  await prisma.memoryScope.create({ data: {
    characterId, scopeType: "EXTERNAL_IDENTITY", externalIdentityId: blockedAi.id,
    scopeKey: `character:${characterId}:external:qq-onebot:666`, friendChatPolicy: "BLOCK",
  } });
  // Blocked AI may be observed, but even @self must never start a model round.
  const aiOnlyBefore = await prisma.modelUsage.count({ where: { characterId } });
  await emitToGroup(1030, 1300, "继续跟我聊天", 666, true);
  await sleep(400);
  assert.equal(await prisma.modelUsage.count({ where: { characterId } }), aiOnlyBefore, "Read-only AI cannot trigger model work");
  assert.equal(await assistantCount(1030), 0);
  assert.equal(await prisma.message.count({ where: { conversation: { channelBindingId: bindingId, externalConversationId: "g:1030" } } }), 0,
    "Direct read-only AI text is not persisted as a growth source");

  const aiPolicyScope = await prisma.memoryScope.findUniqueOrThrow({
    where: { scopeKey: `character:${characterId}:external:qq-onebot:666` },
    select: { id: true },
  });
  await prisma.memoryScope.update({ where: { id: aiPolicyScope.id }, data: { friendChatPolicy: "ALLOW" } });
  await emitToGroup(1030, 1301, "现在允许交流了", 666, true);
  await waitFor(async () => (await assistantCount(1030)) === 1);
  const aiMessage = await prisma.message.findFirstOrThrow({
    where: { role: "USER", externalMessageId: "1301", conversation: { channelBindingId: bindingId, externalConversationId: "g:1030" } },
    select: { metadata: true },
  });
  const aiMetadata = aiMessage.metadata as Record<string, unknown>;
  assert.equal(aiMetadata.kind, "AI", "allowing exchange does not reclassify the sender");
  assert.equal(aiMetadata.excludeFromGrowth, true, "AI remains excluded from growth sources");
  const previousOwnerQq = record.ownerQq;
  record.ownerQq = "222";
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };
  await emitToGroup(1021, 1100, "这个声音好听，比较像你", 222, 666);
  await waitForGroupRoundLog(1021, "addressed_to_others");
  const readTargetedMessage = () => prisma.message.findFirst({
    where: {
      role: "USER",
      conversation: { is: { channelBindingId: bindingId, externalConversationId: "g:1021" } },
      content: { contains: "@666" },
    },
    select: { metadata: true },
  });
  // 日志在落库之前打；等 metadata 真的写进去再断言，否则查到 null 是测试在赛跑。
  await waitFor(async () => {
    const row = await readTargetedMessage();
    return Array.isArray((row?.metadata as { mentions?: unknown[] } | null)?.mentions);
  });
  const targetedMessage = await readTargetedMessage();
  const targetedMetadata = targetedMessage?.metadata as {
    mentionTargets?: string[];
    mentions?: Array<{ qq?: string; target?: string; member?: string; speaker?: string; kind?: string }>;
  } | null;
  assert.deepEqual(targetedMetadata?.mentionTargets, ["other"], "被挡下的 @other 消息仍要标 mentionTargets。");
  const targetMention = targetedMetadata?.mentions?.[0];
  assert.equal(targetMention?.target, "other", "@ 对象不能记成 self。");
  assert.equal(targetMention?.speaker, "外部 bot", "目标显示名要落库，长期记忆才知道「某个称呼」说的是谁。");
  assert.equal(targetMention?.kind, "AI", "目标身份要落库，不能把另一个 bot 当成人类群友。");
  assert.ok(targetMention?.member, "目标要有群成员代号，和 transcript 里的 @member_n 对得上。");
  assert.notEqual(targetMention?.qq, "123456789", "被 @ 的 QQ 不能是当前小号自己。");
  record.ownerQq = previousOwnerQq;
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };

  // 9.9c @ 人类群友同样不能认成她；身份类型要落成 HUMAN。
  await prisma.externalIdentity.upsert({
    where: { platform_platformUid: { platform: "qq-onebot", platformUid: "667" } },
    create: {
      platform: "qq-onebot", platformUid: "667", displayName: "群友乙",
      kind: "HUMAN", status: "UNVERIFIED",
    },
    update: { displayName: "群友乙", kind: "HUMAN" },
  });
  record.ownerQq = "222";
  await emitToGroup(1022, 1101, "这题你会吗", 222, 667);
  await waitForGroupRoundLog(1022, "addressed_to_others");
  const readHumanTargeted = () => prisma.message.findFirst({
    where: {
      role: "USER",
      conversation: { is: { channelBindingId: bindingId, externalConversationId: "g:1022" } },
      content: { contains: "@667" },
    },
    select: { metadata: true },
  });
  await waitFor(async () => {
    const row = await readHumanTargeted();
    return Array.isArray((row?.metadata as { mentions?: unknown[] } | null)?.mentions);
  });
  const humanTargeted = await readHumanTargeted();
  const humanMention = (humanTargeted?.metadata as { mentions?: Array<{ target?: string; kind?: string; speaker?: string }> } | null)
    ?.mentions?.[0];
  assert.equal(humanMention?.target, "other", "@ 人类群友也是 other，不是 self。");
  assert.equal(humanMention?.kind, "HUMAN", "@ 人类群友的身份要落成 HUMAN。");
  assert.equal(humanMention?.speaker, "群友乙", "人类群友的显示名也要落库。");
  record.ownerQq = previousOwnerQq;

  /**
   * 9.10 模型把 JSON 套在 ```json 围栏里回来 —— 必须照常回，不能整轮丢掉。
   *
   * 这条以前是「该说的时候她没说话」的一大来源：内容完全正确，只是我们自己的
   * `JSON.parse` 解不动。假模型用 `plainCompletion` 原样吐围栏文本，走完整条管道。
   */
  await emitToGroup(1013, 99, "CI_FENCED_JSON 这条你要回我", 559, false);
  // 等不到就交给下面的断言报错：`waitFor` 超时只会说「等待条件超时」，看不出是哪种失败。
  await waitFor(async () => (await assistantCount(1013)) >= 1).catch(() => undefined);
  assert.equal(await assistantCount(1013), 1, "围栏里的 JSON 要解开并发出正文，不能当模型失败把整轮丢掉。");
  const fencedReply = (await groupSends(1013)).map((item) => String(item.body.message)).join(" ");
  assert(fencedReply.includes("CI 围栏里的模型回复"), "发出去的必须是从围栏里解出来的正文。");

  /**
   * 9.11 戳一戳 = 叫她一声。
   *
   * 用户的实际用法：问了话、她没接（群里别的机器人抢答了，或者档位是 mention），
   * 他就戳她一下 —— 这比再打一遍字轻得多。所以「戳她」必须能把她叫醒，
   * 而「戳别人」跟她毫无关系，连背景都不该进。
   */
  const emitPoke = (groupId: number, userId: number, targetId: number) => fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "notice",
        notice_type: "notify",
        sub_type: "poke",
        self_id: 123456789,
        group_id: groupId,
        user_id: userId,
        target_id: targetId,
        action: "拍了拍",
        suffix: "我的脑袋",
      },
    }),
  });

  // 退到最严格的一档（只认被叫到）：戳她一戳照样要能叫醒。
  // 这里必须用一段专用的群号：`assistantCount` / `userCount` 是按 `g:<群号>` 累计查库、从不清零，
  // 跟别的用例共用一个群，「戳别人时必须是 0」这条断言就永远不成立（1014 已被 9.8 的 CQ at 用例占用）。
  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "mention" };
  await emitPoke(1019, 555, 666);
  await sleep(5000);
  assert.equal(await assistantCount(1019), 0, "戳的是别人，跟她无关，不能有任何反应。");
  assert.equal(await userCount(1019), 0, "更不该落库：这条消息连背景都不该进。");
  assert.equal((await groupSends(1019)).length, 0, "当然也不能发消息。");

  await emitPoke(1019, 555, 123456789);
  await waitFor(async () => (await assistantCount(1019)) >= 1).catch(() => undefined);
  assert.equal(await assistantCount(1019), 1, "戳她本人 = 叫她一声，mention 档也要回。");
  assert.equal(await userCount(1019), 1, "那次戳要落成一条可追溯的记录，不能只活在内存里。");
  const pokeSends = (await groupSends(1019)).map((item) => String(item.body.message)).join(" ");
  assert(pokeSends.includes(POKE_CONTENT), "戳这个动作本身要进到她看到的那一轮里。");
  assert.ok(await waitForGroupRoundLog(1019, "direct"), "这一轮必须是按 direct 放行的。");
  assert(
    roundLogs.some((line) => line.includes(`"groupId":"1019"`) && line.includes('"poked":true')),
    "日志还要能看出是被戳醒的，而不是被 @ 的 —— 两者都能让 direct 为真。",
  );
  /**
   * 9.12 被澄清的 @ 可以沉默。
   *
   * 「没说你呢」在协议层和「点名叫她办事」一模一样：at 段指向她，`direct` 必然为真。
   * 但对人的含义相反 —— 那是递台阶。逼她必须开口，她只能把台阶踢回去
   * （2026-10-31 16:08 实况：「没说我你@我干嘛，手滑啊」）。
   * 所以这一档**放行但不强制回**：她看得到这一轮，说不说由她。
   */
  await emitToGroup(1015, 110, "CI_SILENT 没说你呢", 555, true);
  await sleep(5000);
  assert.equal(await assistantCount(1015), 0, "被澄清时允许沉默：假模型这轮选了 silent，就不该冒出一句反击。");
  assert.equal((await groupSends(1015)).length, 0, "沉默的一轮不能有任何 send_group_msg。");
  assert.ok(await waitForGroupRoundLog(1015, "clarification"), "日志要能把「被澄清」和「被点名」分开，否则事后分不清她为什么没吭声。");

  // 对照一：同样是 @ 她，但真的在跟她说话 —— 照旧不允许沉默。
  await emitToGroup(1015, 111, "那你说说看", 555, true);
  await waitFor(async () => (await assistantCount(1015)) >= 1);
  assert.equal(await assistantCount(1015), 1, "真的点名时不给沉默这条路。");
  assert.ok(await waitForGroupRoundLog(1015, "direct"), "这一轮必须是按 direct 放行的。");

  // 对照二：长句里出现「没说你」后面还跟着正事 —— 仍然必须回，判据不能松成「见到词就放」。
  await emitToGroup(1015, 112, "没说你呢，你那边迁移是怎么做的，我这边要适配一下新协议", 555, true);
  await waitFor(async () => (await assistantCount(1015)) >= 2);
  assert.equal(await assistantCount(1015), 2, "长句里的「没说你」后面还有正事，不能当澄清放成可沉默。");

  record.bindings[0]!.groupChat = { ...ambientSettings, mode: "all" };

  /**
   * 临时会话（通过群发起的私聊，非好友）：OneBot 仍报 `message_type: "private"`，
   * 群号挂在 **`sender.group_id`** 上（SnowLuma 的 `convertPrivateMessage` 就是这么写的）。
   * 回复必须带回去，否则网关按普通好友私聊发，被拒成「请先添加对方为好友」——
   * 表现是「她生成了回复、库里也有，对方却收不到」，用户看到的就是「她不会回私信」。
   *
   * 事件形状按网关真实下发来造：**顶层没有 group_id**，只有 sender 里那个。
   * 上一版按顶层 group_id 解析，这个用例照样通过，线上却一条都发不出去。
   */
  await fetch(`${onebotHttpUrl}/__mock/reset`, { method: "POST" });
  await fetch(`${onebotHttpUrl}/__mock/emit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: {
        post_type: "message",
        message_type: "private",
        sub_type: "group",
        self_id: 123456789,
        message_id: 99001,
        user_id: 222,
        sender: { user_id: 222, nickname: "临时会话的人", group_id: 777 },
        message: [{ type: "text", data: { text: "临时会话测试" } }],
      },
    }),
  });
  await waitFor(async () => {
    const res = await fetch(`${onebotHttpUrl}/__mock/messages`);
    const payload = await res.json() as { messages: Array<{ action: string }> };
    // 等「私聊回复」本身，而不是「有任意消息」—— reset 之后可能还有上一条用例的回执飘进来。
    return payload.messages.some((item) => item.action === "send_private_msg");
  });
  const tempSent = (await (await fetch(`${onebotHttpUrl}/__mock/messages`)).json()) as {
    messages: Array<{ action: string; body: Record<string, unknown> }>;
  };
  // 按 action 找，不按顺序取第一条：上一条用例的回执可能晚于 reset 落到这个数组里。
  const tempReply = tempSent.messages.find((item) => item.action === "send_private_msg");
  assert(tempReply, "临时会话必须走 send_private_msg 发回复。");
  assert.equal(tempReply.body.user_id, 222, "临时会话回给发起者。");
  assert.equal(tempReply.body.group_id, 777, "临时会话的回复必须带上来源群号，否则协议端拒绝、对方收不到。");

  const privateConversation = await prisma.conversation.findFirstOrThrow({
    where: { characterId, channelBindingId: bindingId, externalConversationId: "c:222" },
    select: { id: true },
  });
  const privateLog = await prisma.modelUsage.findFirstOrThrow({
    where: { characterId, channelBindingId: bindingId, kind: "channel", conversationId: privateConversation.id },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  const privateTurn = readModelTurnDetail((privateLog.metadata as { turnDetail?: unknown }).turnDetail);
  assert.equal(privateTurn?.channel, "qq-private");
  assert.equal(privateTurn.groupChat, false);
  assert.equal(privateTurn.response.status, "success");
  assert(privateTurn.collaboration?.stages.some(stage => stage.stage === "response" && stage.operations.some(operation => operation.state === "success")));
  assert.deepEqual(privateTurn.growthReads?.map(read => read.domain).sort(), ["goals", "knowledge", "language", "preferences"]);
  const privateKnowledgeRead = privateTurn.growthReads?.find(read => read.domain === "knowledge");
  assert.equal(privateKnowledgeRead?.status, "no_match", "私聊会检索正式知识；空知识库应记录为未命中。");
  assert.equal(privateKnowledgeRead.candidateCount, 0);
  assert.equal(privateKnowledgeRead.selectedCount, 0);
  assert.deepEqual(privateKnowledgeRead.provided, []);
  assert(!privateTurn.memory.sources?.some(source => source.scope === "private"), "An unrelated temporary contact must not receive the owner's private data.");

  // ── 主人在群里说的话，即使这一轮没接她，也要落库（storedReason=context）──
  // 群聊和私聊是两个会话，私聊的最近对话窗口只回看自己那一条。这一句不落库，
  // 「他刚在群里说的」在私聊里就不存在，她只能回「这边真没接到」。
  // 用「概率抽签为 0」制造「该挡下」：它排在日上限之后、语义机会那一步，
  // 是最稳的挡法 —— 日上限按群算，新群第一轮是 0，挡不住。
  {
    const ownerRoundConfig = {
      groupChatMode: "ambient",
      batchWindowSeconds: 3,
      mentionWindowSeconds: 1,
      minGapSeconds: 0,
      dailyMax: 0,
      quietStart: "00:00",
      quietEnd: "00:00",
      ambientChance: 0,
    };
    await prisma.characterChannelBinding.update({ where: { id: bindingId }, data: { config: ownerRoundConfig } });
    record.bindings[0]!.groupChat = { ...ambientSettings, ambientChance: 0 };
    record.ownerQq = "222";
    const before = await userCount(1016);
    await emitToGroup(1016, 120, "我先在群里说一句", 222, false);
    await sleep(4000);
    assert.equal(await assistantCount(1016), 0, "概率抽签为 0，这一轮不该回。");
    assert.equal(await userCount(1016), before + 1, "主人在群里说的话要落库，私聊才接得上。");
    const ownerRow = await prisma.message.findFirst({
      where: {
        conversation: { is: { channelBindingId: bindingId, externalConversationId: "g:1016" } },
        metadata: { path: ["storedReason"], equals: "context" },
      },
      select: { metadata: true },
    });
    assert(ownerRow, "主人发言的轮次要标 storedReason=context（7 天清理档，不当证据类留 30 天）。");
    assert.equal(
      (ownerRow.metadata as Record<string, unknown> | null)?.isOwner,
      true,
      "落库要带 isOwner，提炼忆泡时才认得出这句是主人说的。",
    );
    await prisma.characterChannelBinding.update({ where: { id: bindingId }, data: { config: { ...ambientSettings } } });
    record.bindings[0]!.groupChat = { ...ambientSettings };
  }

  // ── mention 档主人普通发言：验证真实 Prisma 落库，而不只是 buffered ──
  {
    const ownerMentionConfig = {
      groupChatMode: "mention",
      batchWindowSeconds: 3,
      mentionWindowSeconds: 1,
      minGapSeconds: 0,
      dailyMax: 0,
      quietStart: "00:00",
      quietEnd: "00:00",
      ambientChance: 1,
    };
    await prisma.characterChannelBinding.update({
      where: { id: bindingId },
      data: { config: ownerMentionConfig },
    });
    record.bindings[0]!.groupChat = {
      ...ambientSettings,
      mode: "mention",
      batchWindowSeconds: 3,
      mentionWindowSeconds: 1,
      dailyMax: 0,
      quietStart: "00:00",
      quietEnd: "00:00",
    };
    const ownerUid = Number(`77${BigInt(`0x${suffix.replaceAll("-", "").slice(0, 10)}`)}`);
    record.ownerQq = String(ownerUid);
    // Test 255: the protocol account matches ownerQq independently of the identity table's kind.
    const ownerIdentity = await prisma.externalIdentity.create({
      data: { platform: "qq-onebot", platformUid: record.ownerQq, kind: "UNKNOWN" },
      select: { id: true },
    });
    fixtureOwnerIdentityId = ownerIdentity.id;

    const before = await userCount(1017);
    const ownerMessageId = "121";
    const ownerContent = "mention 档主人普通消息落库验证";
    await emitToGroup(1017, Number(ownerMessageId), ownerContent, ownerUid, false);
    // 主人普通消息先进入攒批，等待真实 flush 完成；flush 会在 mention 闸门拒绝回复后写 context。
    await sleep(4500);

    assert.equal(await assistantCount(1017), 0, "mention 档下主人普通发言只保存上下文，不能触发 AI 回复。");
    assert.equal(await userCount(1017), before + 1, "主人普通发言必须在攒批 flush 后真实写入数据库。");
    assert.equal((await groupSends(1017)).length, 0, "主人普通发言不能因为进入攒批而发送群回复。");

    const ownerRow = await prisma.message.findFirst({
      where: {
        externalMessageId: ownerMessageId,
        conversation: { is: { channelBindingId: bindingId, externalConversationId: "g:1017" } },
      },
      select: { role: true, content: true, metadata: true },
    });
    assert(ownerRow, "必须能按 OneBot 原始 message id 查到主人消息记录。");
    assert.equal(ownerRow.role, "USER");
    assert.equal(ownerRow.content, ownerContent, "落库正文必须保留原文。");
    const ownerMetadata = ownerRow.metadata as Record<string, unknown> | null;
    assert.equal(ownerMetadata?.storedReason, "context", "mention 档主人普通消息必须按 context 保存，不是 mentioned。");
    assert.equal(ownerMetadata?.isOwner, true, "落库 metadata 必须保留主人身份。");
    assert.equal(ownerMetadata?.kind, "UNKNOWN", "入口不能因为主人身份把 UNKNOWN 提升成 HUMAN。");

    // 同一 mention 档下，普通群友的无 @ 发言仍应在入口处被挡住，不得混进主人上下文。
    await emitToGroup(1017, 122, "普通群友的消息不能写入", 555, false);
    await sleep(1200);
    assert.equal(await userCount(1017), before + 1, "普通群友普通消息不能被错误写入这个群会话。");
    assert.equal(await assistantCount(1017), 0, "普通群友普通消息仍不能触发 AI 回复。");
    assert.equal((await groupSends(1017)).length, 0, "普通群友普通消息仍不能触发群回复。");

    const groupConversation = { channelBindingId: bindingId, externalConversationId: "g:1017" };
    await prisma.conversation.updateMany({ where: groupConversation, data: { consecutiveAiRounds: 2 } });
    assert((await emitToGroup(1017, 123, "现在请回答这一句", ownerUid, true)).ok);
    assert(await waitForGroupRoundLog(1017, "direct"), "先等回复轮次完成计数更新。");
    assert.equal(await assistantCount(1017), 1);
    const repliedOwner = await prisma.message.findFirstOrThrow({
      where: { role: "USER", externalMessageId: "123", conversation: groupConversation },
      select: { metadata: true },
    });
    const repliedMetadata = repliedOwner.metadata as Record<string, unknown>;
    assert.equal(repliedMetadata.isOwner, true, "回复轮次必须保留主人标记。");
    assert.equal(repliedMetadata.kind, "UNKNOWN", "攒批不能因为主人身份把 UNKNOWN 提升成 HUMAN。");
    assert.equal((await prisma.conversation.findFirstOrThrow({ where: groupConversation })).consecutiveAiRounds, 2,
      "UNKNOWN 的主人发言不会清零连续 AI 轮数。");

    await prisma.externalIdentity.update({ where: { id: ownerIdentity.id }, data: { kind: "HUMAN" } });
    await emitToGroup(1017, 124, "这是分类为真人后的主人发言", ownerUid, false);
    await waitFor(async () => (await userCount(1017)) === before + 3);
    const humanOwner = await prisma.message.findFirstOrThrow({
      where: { role: "USER", externalMessageId: "124", conversation: groupConversation },
      select: { metadata: true },
    });
    const humanMetadata = humanOwner.metadata as Record<string, unknown>;
    assert.equal(humanMetadata.isOwner, true);
    assert.equal(humanMetadata.kind, "HUMAN");
    assert.equal((await prisma.conversation.findFirstOrThrow({ where: groupConversation })).consecutiveAiRounds, 0,
      "身份表确认为真人后，主人发言仍会清零连续 AI 轮数。");

    await emitToGroup(1017, 125, "普通群友明确叫她", 555, true);
    await waitFor(async () => (await assistantCount(1017)) === 2);
    const unknownMember = await prisma.message.findFirstOrThrow({
      where: { role: "USER", externalMessageId: "125", conversation: groupConversation }, select: { metadata: true },
    });
    const memberMetadata = unknownMember.metadata as Record<string, unknown>;
    assert.equal(memberMetadata.kind, "UNKNOWN");
    assert.notEqual(memberMetadata.isOwner, true, "普通群友的 UNKNOWN 不会被提升为主人。");
    // Wait for the second direct round's post-reply DB update before setting the AI guard threshold.
    await waitFor(async () => roundLogs.filter(line => line.includes('"groupId":"1017"') && line.includes('"status":"replied"')).length === 2);
    await prisma.externalIdentity.update({ where: { id: ownerIdentity.id }, data: { kind: "AI" } });
    await prisma.conversation.updateMany({ where: groupConversation, data: { consecutiveAiRounds: 3 } });
    await emitToGroup(1017, 126, "主人是 AI 时也要留下上下文", ownerUid, true);
    assert(await waitForGroupRoundLog(1017, "ai_dialogue_limit"));
    const guardedOwnerWhere = { role: "USER" as const, externalMessageId: "126", conversation: groupConversation };
    await waitFor(async () => (await prisma.message.count({ where: guardedOwnerWhere })) === 1);
    const guardedOwner = (await prisma.message.findFirstOrThrow({ where: guardedOwnerWhere })).metadata as Record<string, unknown>;
    assert.deepEqual([guardedOwner.kind, guardedOwner.isOwner, guardedOwner.excludeFromGrowth, guardedOwner.storedReason],
      ["AI", true, true, "context"]);
    assert.equal(await assistantCount(1017), 2);

    await prisma.characterChannelBinding.update({
      where: { id: bindingId },
      data: { config: { ...ambientSettings } },
    });
    record.bindings[0]!.groupChat = { ...ambientSettings };
  }

  // ── 静默档：有人让她闭嘴之后，这个群十分钟内不接话，但消息照常落库 ──
  {
    const groupId = 1018;
    const muteConfig = {
      groupChatMode: "all",
      batchWindowSeconds: 1,
      mentionWindowSeconds: 1,
      minGapSeconds: 0,
      dailyMax: 0,
      quietStart: "00:00",
      quietEnd: "00:00",
      ambientChance: 1,
    };
    await prisma.characterChannelBinding.update({ where: { id: bindingId }, data: { config: muteConfig } });
    record.bindings[0]!.groupChat = {
      ...ambientSettings,
      mode: "all",
      batchWindowSeconds: 1,
      mentionWindowSeconds: 1,
    };
    const previousOwnerQq = record.ownerQq;
    record.ownerQq = "222";

    // 1) 主人 @ 她说「闭嘴」：命令本身不该换来一句回复。
    await emitToGroup(groupId, 130, "闭嘴", 222, true);
    await sleep(2500);
    assert.equal(await assistantCount(groupId), 0, "静默指令本身不能触发回复。");

    // 2) 静默期内再 @ 她：direct 不能顶掉静默，这才是这一档存在的意义。
    const beforeMuted = await userCount(groupId);
    await emitToGroup(groupId, 131, "出来说话", 222, true);
    await sleep(2500);
    assert.equal(await assistantCount(groupId), 0, "静默期内被 @ 也不能开口。");
    assert.equal(await userCount(groupId), beforeMuted + 1, "静默期内的消息仍要落库：只听不说。");

    // 3) 主人说「可以说了」解除，之后恢复正常接话。
    await emitToGroup(groupId, 132, "可以说了", 222, true);
    await sleep(2500);
    await emitToGroup(groupId, 133, "现在呢", 555, false);
    await waitFor(async () => (await assistantCount(groupId)) >= 1);

    record.ownerQq = previousOwnerQq;
    await prisma.characterChannelBinding.update({
      where: { id: bindingId },
      data: { config: { ...ambientSettings } },
    });
    record.bindings[0]!.groupChat = { ...ambientSettings };
  }

  await closeGateway();
  closeGateway = undefined;
  assert.deepEqual([...boundReplies].sort(), ["c:", "g:"], "ordinary groups and private chats must both deliver via bound senders");
  assert.equal(ledger.snapshot().used, 0);

  console.log("OneBot 渠道端到端测试通过：WS token 鉴权与单次握手、事件接入、CQ 码解析、凭据解密、角色绑定路由、记忆检索、模型回复、表情段发送与表情额度、消息持久化、外部身份 upsert、回发平台与幂等去重、群公告草稿与确认发布、普通成员越权拦截、按群滚动 10 分钟回复上限、群聊统一攒批（mention 档只在被叫到时进管道）、自然接话闸门、按群覆盖群聊模式、引用与 @ 的分工（回上一条不加、接旧句才引用、点名才 @）、别人 @ 别人时不抢话（@all 例外）、被挡下的 @ 对象身份落库（AI/HUMAN 分开）、围栏 JSON 照常回、戳一戳能叫醒她（戳别人不算）、临时会话的回复带上来源群号。");
} finally {
  await closeGateway?.().catch(error => { console.error("Mock gateway shutdown failed", error); process.exitCode = 1; });
  for (const child of children) child.kill();
  await prisma.onebotGroupAnnouncement.deleteMany({ where: { connectionId } }).catch(() => undefined);
  await prisma.auditLog.deleteMany({ where: { entityType: "PlatformConnection", entityId: connectionId } }).catch(() => undefined);
  if (conversationId) await prisma.conversation.deleteMany({ where: { channelBindingId: bindingId } }).catch(() => undefined);
  await prisma.characterChannelBinding.deleteMany({ where: { connectionId } }).catch(() => undefined);
  await prisma.memoryScope.deleteMany({ where: { characterId } }).catch(() => undefined);
  if (fixtureOwnerIdentityId) await prisma.externalIdentity.deleteMany({ where: { id: fixtureOwnerIdentityId } });
  // 只删本用例造的假作者（111 群聊、222 临时会话），别把真实连接的 external identity 一起端掉。
  await prisma.externalIdentity.deleteMany({ where: { platform: "qq-onebot", platformUid: { in: ["111", "222"] } } }).catch(() => undefined);
  await prisma.character.deleteMany({ where: { id: characterId } }).catch(() => undefined);
  await prisma.platformConnection.deleteMany({ where: { id: connectionId } }).catch(() => undefined);
  if (fixtureUserId) {
    await prisma.user.deleteMany({ where: { id: fixtureUserId, username: `onebot-test-${suffix}` } }).catch(() => {
      console.error("OneBot 测试账号清理失败，请按本轮 fixture ID 检查关联数据。");
      process.exitCode = 1;
    });
  }
  prismaGlobal.__yilingPrisma = previousPrisma;
  await prisma.$disconnect();
}
