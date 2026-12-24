import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { readCapabilityTtl } from "../server/utils/capability-ttl";
import { resolveOnebotEvent, type OnebotHandlers } from "../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { GROUP_CHAT_DEFAULTS } from "../server/utils/channel-adapter/onebot/group-chat";
import {
  createOnebotCapabilityRuntime,
  onebotCapabilityResourceDrivers,
  type CapabilityTurn,
} from "../server/utils/channel-adapter/onebot/capability-turn";
import type { OnebotTurnAuthority } from "../server/utils/channel-adapter/onebot/image-authorization";
import {
  runPreparedOnebotTurn,
  type OnebotMessageSource,
} from "../server/utils/channel-adapter/onebot/message-handoff";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { consumeOnebotStickerLabelGrantForMessage } from "../server/utils/channel-adapter/onebot/sticker-authorization";
import { createReplySender } from "../server/utils/channel-adapter/onebot/serve";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";
import type { ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { setMediaFetchForTest } from "../server/utils/safe-media-download";
import { collectSticker, collectStickersFromTurn, type StickerCollectCandidate } from "../server/utils/sticker-collect";
import { stickerFilePath } from "../server/utils/stickers";

type IdentityRow = {
  externalUserId: string;
  kind: "AI" | "HUMAN" | "UNKNOWN";
  isOwner: boolean;
};

type FixtureOptions = {
  characterId?: string;
  bindingId?: string;
  stickerAutoCollect?: boolean;
  imageUnderstanding?: boolean;
  allowGroupVision?: boolean;
  ttlConfigured?: boolean;
  identities: Record<string, IdentityRow>;
  messages: ChannelTurnMessage[];
};

const CHAR_ID = "char-sticker-auth-1";
const BINDING_ID = "bind-sticker-auth-1";
const GROUP_ID = "50001";
const ACCOUNT_QQ = "88888";
const OWNER_QQ = "30000001";
const HUMAN_QQ = "30000002";
const UNKNOWN_QQ = "30000003";
const AI_QQ = "30000004";
const NOW = new Date("2026-12-24T12:00:00Z");
const IMG_BASE = "https://93.184.216.34";
const VISION_BASE = "https://fixture.invalid/v1";

const ownerRow: IdentityRow = { externalUserId: OWNER_QQ, kind: "HUMAN", isOwner: true };
const humanRow: IdentityRow = { externalUserId: HUMAN_QQ, kind: "HUMAN", isOwner: false };
const unknownRow: IdentityRow = { externalUserId: UNKNOWN_QQ, kind: "UNKNOWN", isOwner: false };
const aiRow: IdentityRow = { externalUserId: AI_QQ, kind: "AI", isOwner: false };
const allIdentities: Record<string, IdentityRow> = {
  [OWNER_QQ]: ownerRow,
  [HUMAN_QQ]: humanRow,
  [UNKNOWN_QQ]: unknownRow,
  [AI_QQ]: aiRow,
};

function makeMessage(input: {
  id: string;
  author: string;
  url?: string;
  summary?: string;
  kind?: "AI" | "HUMAN" | "UNKNOWN";
  isOwner?: boolean;
  readOnly?: boolean;
  addressedToSelf?: boolean;
}): ChannelTurnMessage {
  const url = input.url ?? `${IMG_BASE}/${input.id}.png`;
  return {
    externalMessageId: input.id,
    authorOpenId: input.author,
    authorPlatformUid: input.author,
    authorDisplayName: `成员_${input.author}`,
    content: "[图片]",
    kind: input.kind ?? "HUMAN",
    ...(input.readOnly !== undefined ? { readOnly: input.readOnly } : {}),
    ...(input.addressedToSelf !== undefined ? { addressedToSelf: input.addressedToSelf } : {}),
    images: [{ url, ...(input.summary ? { summary: input.summary } : {}) }],
    speaker: { isOwner: input.isOwner ?? false },
  };
}

function makeCandidate(message: ChannelTurnMessage, sourceMessage?: ChannelTurnMessage): StickerCollectCandidate {
  const img = message.images![0]!;
  return {
    url: img.url,
    sourceMessageId: (sourceMessage ?? message).externalMessageId,
    authorKey: (sourceMessage ?? message).authorOpenId,
    message,
    ...(sourceMessage ? { sourceMessage } : {}),
    ...(img.summary ? { summary: img.summary } : {}),
  };
}

type StoredSticker = {
  id: string;
  characterId: string;
  name: string;
  usage: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  source: string;
  enabled: boolean;
  useCount: number;
  lastUsedAt: Date | null;
  createdAt: Date;
  qqEmojiId: string | null;
  deletedAt: Date | null;
};

const originalFetch = globalThis.fetch;
function installNetworkStub(stub: typeof fetch) {
  globalThis.fetch = stub;
  setMediaFetchForTest(stub as unknown as Parameters<typeof setMediaFetchForTest>[0]);
}
function restoreNetworkStub() {
  globalThis.fetch = originalFetch;
  setMediaFetchForTest(null);
}

/** Real ResourceLedger + superviseOnebotConnection + runtime.deriveIdentity + runPreparedOnebotTurn. */
async function withRealTurn<T>(
  options: FixtureOptions,
  fn: (ctx: {
    turn: CapabilityTurn;
    authority: OnebotTurnAuthority;
    messages: ChannelTurnMessage[];
    sourceMessages: ChannelTurnMessage[];
    modelConfig: Record<string, unknown>;
    characterId: string;
    bindingId: string;
    stickers: StoredSticker[];
    prisma: unknown;
  }) => Promise<T>,
): Promise<T> {
  const characterId = options.characterId ?? CHAR_ID;
  const bindingId = options.bindingId ?? BINDING_ID;
  const modelConfig: Record<string, unknown> = {
    stickerAutoCollect: options.stickerAutoCollect ?? true,
    imageUnderstanding: options.imageUnderstanding ?? true,
    allowGroupVision: options.allowGroupVision ?? false,
    visionModel: "vision-test",
    visionApiBaseUrl: VISION_BASE,
  };

  const ledger = new ResourceLedger({
    limits: {
      capacity: 64,
      usageHigh: 64,
      usageLow: 0,
      cleanupHigh: 64,
      cleanupLow: 0,
      batchSize: 64,
      retryMinMs: 1,
      retryMaxMs: 2,
    },
    now: () => NOW.getTime(),
    drivers: onebotCapabilityResourceDrivers,
  });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger, undefined, () => NOW.getTime());

  const record: OnebotConnectionRecord = {
    id: "fixture-sticker-auth-conn",
    platform: "qq-onebot",
    accountQq: ACCOUNT_QQ,
    ownerQq: OWNER_QQ,
    ownerName: "Owner",
    snowlumaPassword: "",
    config: { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" },
    replyOnlyWhenMentioned: false,
    groupAnnouncementEnabled: false,
    bindings: [
      {
        id: bindingId,
        characterId,
        routingKey: "*",
        characterName: "fixture",
        replyWindowMinutes: 10,
        replyLimitPerWindow: 0,
        groupChat: GROUP_CHAT_DEFAULTS,
        groupChatModes: {},
        replyOnlyWhenMentioned: false,
        storeAmbientGroupMessages: false,
      },
    ],
  };

  const stickers: StoredSticker[] = [];
  const store = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
  const previous = store.__yilingPrisma;
  const prisma = {
    platformConnection: {
      findUnique: async () => ({
        id: record.id,
        platform: record.platform,
        status: "CONNECTED",
        platformAccountKey: record.accountQq,
        metadata: { ownerQq: record.ownerQq },
        characterBindings: record.bindings,
      }),
    },
    character: {
      findUnique: async () => ({ modelConfig }),
    },
    externalIdentity: {
      findUnique: async (args: { where?: { platform_platformUid?: { platformUid?: string } } }) => {
        const platformUid = args?.where?.platform_platformUid?.platformUid ?? "";
        const row = options.identities[platformUid];
        return row ? { kind: row.kind } : null;
      },
    },
    characterSticker: {
      findFirst: async (args: { where?: { characterId?: string; contentHash?: string } }) => {
        const hit = stickers.find(s => s.characterId === args?.where?.characterId && s.contentHash === args?.where?.contentHash);
        return hit ? { id: hit.id } : null;
      },
      create: async (args: { data: Omit<StoredSticker, "id" | "enabled" | "useCount" | "lastUsedAt" | "createdAt" | "qqEmojiId" | "deletedAt"> }) => {
        const row: StoredSticker = {
          id: randomUUID(),
          ...args.data,
          enabled: true,
          useCount: 0,
          lastUsedAt: null,
          createdAt: new Date(NOW),
          qqEmojiId: null,
          deletedAt: null,
        };
        stickers.push(row);
        return row;
      },
    },
    $transaction: (read: (tx: unknown) => unknown) => read(prisma),
  };
  store.__yilingPrisma = prisma;

  const controller = new AbortController();
  let handlers: OnebotHandlers | undefined;
  const supervised = superviseOnebotConnection({
    record,
    signal: controller.signal,
    log() {},
    handleEvent: async () => ({}),
    async connect(_config, incoming) {
      handlers = incoming;
      return () => {};
    },
  });

  try {
    assert.ok(handlers, "superviseOnebotConnection must attach handlers");
    const projected = new WeakMap<ChannelTurnMessage, OnebotMessageSource>();
    const originals: OnebotMessageSource[] = [];
    for (const row of options.messages) {
      const event = resolveOnebotEvent({
        post_type: "message",
        message_type: "group",
        self_id: Number(ACCOUNT_QQ),
        group_id: Number(GROUP_ID),
        user_id: Number(row.authorOpenId),
        message_id: Number(row.externalMessageId),
        message: [{ type: "image", data: { url: row.images?.[0]?.url ?? "" } }],
      });
      assert.ok(event, `event must resolve for ${row.externalMessageId}`);
      void handlers.onMessage(event);
      const identity = runtime.deriveIdentity(record, event, { isOwner: row.speaker?.isOwner, kind: row.kind });
      assert.ok(identity, `deriveIdentity must succeed for ${row.externalMessageId}`);
      const source: OnebotMessageSource = { event, identity };
      originals.push(source);
      projected.set(row, source);
    }

    const ttl = options.ttlConfigured === false
      ? readCapabilityTtl(undefined)
      : readCapabilityTtl(JSON.stringify({ grantMs: 30000, selfCheckMs: 15000 }));

    const out = await runPreparedOnebotTurn(
      { runtime, ttl, connectionId: record.id, originals, projected },
      options.messages,
      { characterId, bindingId, externalConversationId: `g:${GROUP_ID}`, eventType: "GROUP_MESSAGE" },
      async (turn, getIdentity) => {
        assert.ok(turn && getIdentity, "real CapabilityTurn must be active");
        const authority: OnebotTurnAuthority = { turn, getIdentity };
        return fn({
          turn,
          authority,
          messages: options.messages,
          sourceMessages: options.messages,
          modelConfig,
          characterId,
          bindingId,
          stickers,
          prisma,
        });
      },
    );
    return out as T;
  } finally {
    controller.abort();
    await supervised.catch(() => undefined);
    for (const row of stickers) {
      const fp = stickerFilePath(row.characterId, row.fileName);
      if (fp) await fs.rm(fp, { force: true });
    }
    if (previous === undefined) delete store.__yilingPrisma;
    else store.__yilingPrisma = previous;
  }
}

function makePng(tag: number): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag, tag, tag]),
    Buffer.from(randomUUID()),
  ]);
}

// ── 1. 主人合法来源图片：正常授权、消费、下载、命名及入库（含 allowGroupVision=false） ──
{
  const msg = makeMessage({ id: "101", author: OWNER_QQ, isOwner: true, summary: "猫猫委屈" });
  const png = makePng(1);
  let downloads = 0;
  let visionCalls = 0;
  installNetworkStub(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(IMG_BASE)) {
      downloads += 1;
      const response = new Response(png, { status: 200, headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: url });
      return response as Response;
    }
    visionCalls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ name: "委屈猫猫", usage: "被冤枉时" }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }) as Response;
  });
  try {
    await withRealTurn({ identities: allIdentities, messages: [msg], allowGroupVision: false }, async ctx => {
      const dto = await collectSticker(
        { ...makeCandidate(msg), identity: ctx.authority.getIdentity(msg) },
        {
          characterId: ctx.characterId,
          bindingId: ctx.bindingId,
          modelConfig: ctx.modelConfig,
          chatModel: "test-model",
          chatApiBaseUrl: VISION_BASE,
          chatApiKey: "sk-test",
          authority: ctx.authority,
        },
      );
      assert.ok(dto, "主人图片在 stickerAutoCollect + imageUnderstanding 开启时应收集成功");
      assert.equal(dto.name, "委屈猫猫");
      assert.equal(dto.usage, "被冤枉时");
      assert.equal(dto.source, "collected");
      assert.equal(ctx.stickers.length, 1);
      assert.equal(downloads, 1, "应只下载 1 次");
      assert.equal(visionCalls, 1, "应只调视觉模型 1 次");
    });
  } finally {
    restoreNetworkStub();
  }
}

// ── 2. HUMAN 来源图片按 vision 家族现有权限策略处理 ─────────────────────────
{
  const msg = makeMessage({ id: "102", author: HUMAN_QQ, kind: "HUMAN" });
  let downloads = 0;
  let visionCalls = 0;
  installNetworkStub(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(IMG_BASE)) {
      downloads += 1;
      const response = new Response(makePng(2), { status: 200, headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: url });
      return response as Response;
    }
    visionCalls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ name: "偷笑", usage: "看热闹时" }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }) as Response;
  });
  try {
    // 2a. allowGroupVision=false 时拒绝
    await withRealTurn({ identities: allIdentities, messages: [msg], allowGroupVision: false }, async ctx => {
      const dto = await collectSticker(makeCandidate(msg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(dto, null, "allowGroupVision 关闭时 HUMAN 图片必须拒绝");
      assert.equal(ctx.stickers.length, 0);
    });
    assert.equal(downloads, 0, "未授权时不得下载图片");
    assert.equal(visionCalls, 0, "未授权时不得调用视觉模型");

    // 2b. allowGroupVision=true 时允许
    await withRealTurn({ identities: allIdentities, messages: [msg], allowGroupVision: true }, async ctx => {
      const dto = await collectSticker(makeCandidate(msg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.ok(dto, "allowGroupVision 开启时 HUMAN 图片应允许收集");
      assert.equal(ctx.stickers.length, 1);
    });
    assert.equal(downloads, 1);
    assert.equal(visionCalls, 1);
  } finally {
    restoreNetworkStub();
  }
}

// ── 3. UNKNOWN / AI / readOnly / 身份缺失 / 错误绑定 全部拒绝且零网络调用 ───
{
  let networkCalls = 0;
  installNetworkStub(async () => {
    networkCalls += 1;
    throw new Error("未授权情况下不得发起任何网络请求");
  });
  try {
    // UNKNOWN (即使 allowGroupVision=true 且伪造 speaker.isOwner=true)
    const unknownMsg = makeMessage({ id: "201", author: UNKNOWN_QQ, kind: "UNKNOWN", isOwner: true });
    await withRealTurn({ identities: allIdentities, messages: [unknownMsg], allowGroupVision: true }, async ctx => {
      const res = await collectSticker(makeCandidate(unknownMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(res, null, "UNKNOWN 必须拒绝");
      assert.equal(ctx.stickers.length, 0);
    });

    // AI (即使 allowGroupVision=true 且伪造 speaker.isOwner=true)
    const aiMsg = makeMessage({ id: "202", author: AI_QQ, kind: "AI", isOwner: true });
    await withRealTurn({ identities: allIdentities, messages: [aiMsg], allowGroupVision: true }, async ctx => {
      const res = await collectSticker(makeCandidate(aiMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(res, null, "AI 必须拒绝");
      assert.equal(ctx.stickers.length, 0);
    });

    // readOnly 拒绝（搭配一条正常消息以启动真实轮次，验证 readOnly 消息不获得身份且被拒绝）
    const readOnlyMsg = makeMessage({ id: "203", author: OWNER_QQ, isOwner: true, readOnly: true });
    const companionMsg = makeMessage({ id: "2031", author: OWNER_QQ, isOwner: true });
    await withRealTurn({ identities: allIdentities, messages: [readOnlyMsg, companionMsg], allowGroupVision: true }, async ctx => {
      const res = await collectSticker(makeCandidate(readOnlyMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(res, null, "readOnly 必须拒绝");
      assert.equal(ctx.stickers.length, 0);
    });

    // 身份缺失 / 错误 characterId / 错误 bindingId / 错误 sourceMessageId
    const ownerMsg = makeMessage({ id: "204", author: OWNER_QQ, isOwner: true });
    await withRealTurn({ identities: allIdentities, messages: [ownerMsg], allowGroupVision: true }, async ctx => {
      assert.equal(await collectSticker(makeCandidate(ownerMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
      }), null, "缺少 authority 必须拒绝");

      assert.equal(await collectSticker(makeCandidate(ownerMsg), {
        characterId: "wrong-char",
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      }), null, "错误 characterId 必须拒绝");

      assert.equal(await collectSticker(makeCandidate(ownerMsg), {
        characterId: ctx.characterId,
        bindingId: "wrong-binding",
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      }), null, "错误 bindingId 必须拒绝");

      assert.equal(await collectSticker({ ...makeCandidate(ownerMsg), sourceMessageId: "999" }, {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      }), null, "错误 sourceMessageId 必须拒绝");

      assert.equal(ctx.stickers.length, 0);
    });

    // TTL 未配置时失败关闭
    await withRealTurn({ identities: allIdentities, messages: [ownerMsg], allowGroupVision: true, ttlConfigured: false }, async ctx => {
      const denied = consumeOnebotStickerLabelGrantForMessage({
        authority: ctx.authority,
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        message: ownerMsg,
      });
      assert.deepEqual(denied, { ok: false, reason: "ttl_unconfigured" }, "TTL 未配置必须返回 ttl_unconfigured");
      assert.equal(await collectSticker(makeCandidate(ownerMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      }), null, "TTL 未配置必须拒绝收集");
    });

    // stickerAutoCollect 关闭时不执行
    await withRealTurn({ identities: allIdentities, messages: [ownerMsg], stickerAutoCollect: false, allowGroupVision: true }, async ctx => {
      assert.equal(await collectSticker(makeCandidate(ownerMsg), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      }), null, "stickerAutoCollect 关闭时必须拒绝");
    });

    assert.equal(networkCalls, 0, "所有拒绝场景都必须零网络调用");
  } finally {
    restoreNetworkStub();
  }
}

// ── 4. 多作者混合图片隔离：A(UNKNOWN)、B(HUMAN)、C(OWNER) ───────────────────
{
  const msgUnknown = makeMessage({ id: "301", author: UNKNOWN_QQ, kind: "UNKNOWN", url: `${IMG_BASE}/u.png` });
  const msgHuman = makeMessage({ id: "302", author: HUMAN_QQ, kind: "HUMAN", url: `${IMG_BASE}/h.png` });
  const msgOwner = makeMessage({ id: "303", author: OWNER_QQ, isOwner: true, url: `${IMG_BASE}/o.png` });
  const downloaded: string[] = [];
  let visionCalls = 0;
  installNetworkStub(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(IMG_BASE)) {
      downloaded.push(url);
      const response = new Response(makePng(4), { status: 200, headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: url });
      return response as Response;
    }
    visionCalls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ name: "乖巧", usage: "撒娇时" }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }) as Response;
  });
  try {
    await withRealTurn({
      identities: allIdentities,
      messages: [msgUnknown, msgHuman, msgOwner],
      allowGroupVision: false,
    }, async ctx => {
      const forgedIdentity = ctx.authority.getIdentity(msgOwner);
      assert.ok(forgedIdentity);
      const crossAttempt = consumeOnebotStickerLabelGrantForMessage({
        authority: ctx.authority,
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        message: msgUnknown,
        identity: forgedIdentity,
      });
      assert.deepEqual(crossAttempt, { ok: false, reason: "not_authorized" }, "不得借用其他作者的 TurnIdentity");

      await collectStickersFromTurn(
        [makeCandidate(msgUnknown), makeCandidate(msgHuman), makeCandidate(msgOwner)],
        {
          characterId: ctx.characterId,
          bindingId: ctx.bindingId,
          modelConfig: ctx.modelConfig,
          chatModel: "test-model",
          chatApiBaseUrl: VISION_BASE,
          chatApiKey: "sk-test",
          authority: ctx.authority,
        },
      );
      assert.deepEqual(downloaded, [`${IMG_BASE}/o.png`], "只能下载合法授权的主人图片");
      assert.equal(visionCalls, 1);
      assert.equal(ctx.stickers.length, 1);
    });
  } finally {
    restoreNetworkStub();
  }
}

// ── 5. 凭证生命周期：重复消费、跨消息、跨轮次、轮次结束后 ───────────────────
{
  const msgA = makeMessage({ id: "401", author: OWNER_QQ, isOwner: true });
  const msgB = makeMessage({ id: "402", author: HUMAN_QQ, kind: "HUMAN" });
  let capturedTurn!: CapabilityTurn;
  let capturedGrant: unknown;
  let capturedExpected!: { characterId: string; authorKey: string; sourceMessageId: string; capability: "vision.sticker_label"; trigger: "autonomous" };

  await withRealTurn({ identities: allIdentities, messages: [msgA, msgB], allowGroupVision: true }, async ctx => {
    const consumed = consumeOnebotStickerLabelGrantForMessage({
      authority: ctx.authority,
      characterId: ctx.characterId,
      bindingId: ctx.bindingId,
      message: msgA,
    });
    assert.equal(consumed.ok, true);
    if (!consumed.ok) return;
    capturedTurn = ctx.turn;
    capturedGrant = consumed.grant;
    capturedExpected = consumed.expected;

    assert.equal(ctx.turn.consume(consumed.grant, consumed.expected), null, "同一凭证不得重复消费");
    const fresh = ctx.turn.authorize({
      identity: ctx.authority.getIdentity(msgA)!,
      capability: "vision.sticker_label",
      trigger: "autonomous",
      addressedToSelf: false,
    });
    assert.equal(fresh.allowed, true);
    if (fresh.allowed) {
      assert.equal(ctx.turn.consume(fresh, { ...consumed.expected, sourceMessageId: msgB.externalMessageId }), null, "跨消息消费必须失败");
      assert.equal(ctx.turn.consume(fresh, { ...consumed.expected, authorKey: HUMAN_QQ }), null, "跨作者消费必须失败");
    }
  });

  assert.equal(capturedTurn.consume(capturedGrant, capturedExpected), null, "轮次结束后消费必须失败");

  await withRealTurn({ identities: allIdentities, messages: [msgA], allowGroupVision: true }, async ctx => {
    assert.equal(ctx.turn.consume(capturedGrant, capturedExpected), null, "跨轮次消费必须失败");
  });
}

// ── 6. Lineage 克隆 + 去重 + 每轮最多一张 + 下载/视觉失败静默 ───────────────
{
  const msg1 = makeMessage({ id: "501", author: OWNER_QQ, isOwner: true, url: `${IMG_BASE}/first.png` });
  const msg2 = makeMessage({ id: "502", author: OWNER_QQ, isOwner: true, url: `${IMG_BASE}/second.png` });
  const cloned1: ChannelTurnMessage = { ...msg1, content: "[图片: 猫]" };
  const sharedPng = makePng(6);
  let downloads = 0;
  let visionCalls = 0;
  installNetworkStub(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(IMG_BASE)) {
      downloads += 1;
      const response = new Response(sharedPng, { status: 200, headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: url });
      return response as Response;
    }
    visionCalls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ name: "开心猫", usage: "开心时" }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } }) as Response;
  });
  try {
    await withRealTurn({ identities: allIdentities, messages: [msg1, msg2], allowGroupVision: false }, async ctx => {
      await collectStickersFromTurn(
        [makeCandidate(cloned1, msg1), makeCandidate(msg2, msg2)],
        {
          characterId: ctx.characterId,
          bindingId: ctx.bindingId,
          modelConfig: ctx.modelConfig,
          chatModel: "test-model",
          chatApiBaseUrl: VISION_BASE,
          chatApiKey: "sk-test",
          authority: ctx.authority,
        },
      );
      assert.equal(downloads, 1, "同一轮最多下载尝试 1 张");
      assert.equal(visionCalls, 1, "同一轮最多调视觉模型 1 次");
      assert.equal(ctx.stickers.length, 1);

      const dup = await collectSticker(makeCandidate(msg2, msg2), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(dup, null, "同一图片 SHA-256 重复时不入库");
      assert.equal(visionCalls, 1, "去重命中后不得调用视觉模型");
      assert.equal(ctx.stickers.length, 1);
    });
  } finally {
    restoreNetworkStub();
  }

  installNetworkStub(async () => {
    throw new Error("IMAGE_HTTP_404");
  });
  try {
    await withRealTurn({ identities: allIdentities, messages: [msg1], allowGroupVision: false }, async ctx => {
      const dto = await collectSticker(makeCandidate(msg1), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(dto, null, "下载失败应静默返回 null");
      assert.equal(ctx.stickers.length, 0);
    });
  } finally {
    restoreNetworkStub();
  }

  installNetworkStub(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(IMG_BASE)) {
      const response = new Response(makePng(7), { status: 200, headers: { "content-type": "image/png" } });
      Object.defineProperty(response, "url", { value: url });
      return response as Response;
    }
    return new Response("boom", { status: 500 }) as Response;
  });
  try {
    await withRealTurn({ identities: allIdentities, messages: [msg1], allowGroupVision: false }, async ctx => {
      const dto = await collectSticker(makeCandidate(msg1), {
        characterId: ctx.characterId,
        bindingId: ctx.bindingId,
        modelConfig: ctx.modelConfig,
        chatModel: "test-model",
        chatApiBaseUrl: VISION_BASE,
        chatApiKey: "sk-test",
        authority: ctx.authority,
      });
      assert.equal(dto, null, "视觉模型失败应静默返回 null");
      assert.equal(ctx.stickers.length, 0);
    });
  } finally {
    restoreNetworkStub();
  }
}

// ── 7. 出站表情包发送生命周期保护（createReplySender） ───────────────────────
{
  const scope = { characterId: CHAR_ID, bindingId: BINDING_ID, conversationKey: `g:${GROUP_ID}`, connectionId: "fixture-send-conn" };
  const unboundSender = createReplySender(
    { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" },
    { messageType: "group", groupId: GROUP_ID, userId: OWNER_QQ, tempGroupId: "" },
    undefined,
    scope,
  );
  const unboundRefusal = await unboundSender("", {
    sticker: { id: "s1", filePath: "/nonexistent.png", qqEmojiId: "123" },
  });
  assert.equal(unboundRefusal?.refused?.reason, "unbound_capability_content", "未绑定轮次的 sender 不得发送表情包");

  const ledger = new ResourceLedger({
    limits: { capacity: 32, usageHigh: 32, usageLow: 0, cleanupHigh: 32, cleanupLow: 0, batchSize: 32, retryMinMs: 1, retryMaxMs: 2 },
    now: () => NOW.getTime(),
    drivers: onebotCapabilityResourceDrivers,
  });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger, undefined, () => NOW.getTime());
  const boundBase = createReplySender(
    { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" },
    { messageType: "group", groupId: GROUP_ID, userId: OWNER_QQ, tempGroupId: "" },
    undefined,
    scope,
  );
  const ttl = readCapabilityTtl(JSON.stringify({ grantMs: 30000, selfCheckMs: 15000 }));
  const control = runtime.beginCapabilityTurn(scope, [], boundBase, ttl);
  assert.ok(control);
  await control.turn.run(async () => {
    assert.ok(true);
  });
  const endedRefusal = await boundBase("", {
    sticker: { id: "s1", filePath: "/nonexistent.png", qqEmojiId: "123" },
  });
  assert.equal(endedRefusal?.refused?.reason, "turn_ended", "已结束轮次的 sender 不得发送表情包");
}

console.log("OneBot 表情包自动收集授权专项测试：全部通过");
