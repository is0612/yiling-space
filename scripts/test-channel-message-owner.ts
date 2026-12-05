import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { createOnebotCapabilityRuntime, onebotCapabilityResourceDrivers } from "../server/utils/channel-adapter/onebot/capability-turn";
import { resolveOnebotEvent, resolveOnebotPokeEvent, type OnebotHandlers, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { GROUP_CHAT_DEFAULTS } from "../server/utils/channel-adapter/onebot/group-chat";
import { isOwnerActor } from "../server/utils/channel-adapter/onebot/identity";
import type { runPreparedOnebotTurn } from "../server/utils/channel-adapter/onebot/message-handoff";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";
import type { OnebotSegment } from "../server/utils/channel-adapter/onebot/types";
import type { ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { resolveTurnTrigger } from "../server/utils/channel-adapter/turn-trigger";
import { readSourceMessageIsOwner } from "../server/utils/conversation-message";

// Enable module mocking for this script alone through both the Yarn and shared test entries.
const moduleMockFlag = "--experimental-test-module-mocks";
if (!process.execArgv.includes(moduleMockFlag)) {
  const child = spawnSync(process.execPath, [moduleMockFlag, "--import", import.meta.resolve("tsx"), fileURLToPath(import.meta.url)], {
    stdio: "inherit",
  });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}

// Observe the messages after both real pipeline entry points and turn preparation.
const preparedTurns = new Map<string, readonly ChannelTurnMessage[]>();
const capturePreparedTurn: typeof runPreparedOnebotTurn = async (_handoff, messages, route) => {
  const previous = preparedTurns.get(route.externalConversationId) ?? [];
  preparedTurns.set(route.externalConversationId, [...previous, ...messages]);
  return null;
};
mock.module(new URL("../server/utils/channel-adapter/onebot/message-handoff.ts", import.meta.url), {
  namedExports: { runPreparedOnebotTurn: capturePreparedTurn },
});
const { buildStoredMessageMetadata, resolveOwnerPrivateScopeRepair } = await import("../server/utils/channel-adapter/pipeline");
const { createOnebotMessageHandler } = await import("../server/utils/channel-adapter/onebot/serve");

/**
 * 提炼/忆泡侧的两条确定性判据：
 * - 桌面对话没有渠道账号，USER 消息按主人算，否则私聊忆泡的 participantRefs 少一个「对方」；
 * - 主人私聊的老会话来自身份范围时要归位到 USER_PRIVATE，非主人绝不搬回去。
 */

assert.equal(
  readSourceMessageIsOwner({ source: "yiling-chat-ui" }, { origin: "本地对话", role: "USER" }),
  true,
  "桌面对话的 USER 消息就是主人说的。",
);
assert.equal(
  readSourceMessageIsOwner({ source: "yiling-chat-ui" }, { origin: "本地对话", role: "ASSISTANT" }),
  false,
  "她自己的消息不能标成主人。",
);
assert.equal(
  readSourceMessageIsOwner({ authorOpenId: "556" }, { origin: "私聊", role: "USER" }),
  false,
  "渠道私聊里的普通用户不是主人，仍然只认 isOwner。",
);
assert.equal(
  readSourceMessageIsOwner({ isOwner: true }, { origin: "QQ群 123456", role: "USER" }),
  true,
  "群聊里渠道明确标了 isOwner 的才是主人。",
);

assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: "owner-scope", currentScopeId: "external-scope" }),
  "owner-scope",
  "主人发言时，挂在外部身份范围上的老会话要迁到主人私人范围。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: "owner-scope", currentScopeId: "owner-scope" }),
  null,
  "已经在主人范围里就不用再写。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: false, ownerPrivateScopeId: "owner-scope", currentScopeId: "external-scope" }),
  null,
  "不是主人的私聊绝不往主人范围搬 —— 猜错等于把主人的私聊暴露给外人。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: null, currentScopeId: "external-scope" }),
  null,
  "没有主人私人范围时什么都不做。",
);

// 253: the configured QQ account decides ownership, independent of the call site.
assert.equal(isOwnerActor("123456789", "123456789"), true);
assert.equal(isOwnerActor("123456789", "987654321"), false);
assert.equal(isOwnerActor(" 123456789 ", "123456789"), true);
assert.equal(isOwnerActor("123456789", " 123456789 "), false, "do not normalize the protocol sender");

// 255: the storage boundary keeps the supplied classification independent of the owner flag.
for (const kind of ["UNKNOWN", "HUMAN", "AI"] as const) {
  for (const authorOpenId of ["123456789", "987654321"]) {
    const isOwner = isOwnerActor("123456789", authorOpenId);
    const metadata = buildStoredMessageMetadata({ platform: "qq-onebot", storedReason: "replied", message: {
      authorOpenId, content: "synthetic message", kind, speaker: { isOwner },
    } });
    assert.equal(metadata.kind, kind);
    assert.equal(readSourceMessageIsOwner(metadata, { origin: "群聊", role: "USER" }), isOwner);
  }
}

// 258: missing or blank configuration never matches, even with an empty sender.
for (const missing of [undefined, null, "", " \t"]) {
  for (const sender of [undefined, null, "", " \t", "123456789"]) {
    assert.equal(isOwnerActor(missing, sender), false);
  }
}

// K1: feed protocol events through the adapter and observe the prepared group and private turns.
const ownerQq = "10001";
const memberQq = "10002";
const accountQq = "20001";
const mixedGroup = "30001";
const mentionGroup = "30002";
const ambientGroup = "30003";
const groupChat = {
  ...GROUP_CHAT_DEFAULTS, mode: "all" as const, aliases: ["Echo"], ambientChance: 0,
  quietStart: "00:00", quietEnd: "00:00", dailyMax: 0,
};
const record: OnebotConnectionRecord = {
  id: "fixture-connection", platform: "qq-onebot", accountQq, ownerQq, ownerName: "Fixture Owner",
  config: { wsUrl: "ws://127.0.0.1:1", httpUrl: "http://127.0.0.1:1" },
  replyOnlyWhenMentioned: false, groupAnnouncementEnabled: false, snowlumaPassword: "",
  bindings: [{
    id: "fixture-binding", characterId: "fixture-character", characterName: "Lumi", routingKey: "*",
    replyWindowMinutes: 10, replyLimitPerWindow: 0, replyOnlyWhenMentioned: false, storeAmbientGroupMessages: false,
    groupChat, groupChatModes: { [mentionGroup]: "mention", [ambientGroup]: "ambient" },
  }],
};
(globalThis as typeof globalThis & { __yilingPrisma?: unknown }).__yilingPrisma = {
  platformConnection: {
    update: async () => undefined,
    findUnique: async () => ({ metadata: { ownerQq }, platformAccountKey: accountQq }),
  },
  character: { findUnique: async () => ({ status: "ACTIVE", memoryScopes: [{ id: "fixture-scope" }] }) },
  characterChannelBinding: { findUnique: async () => null },
  roleplayRoute: { findUnique: async () => null },
  roleplayMessage: { count: async () => 0 },
  memoryScope: { findUnique: async () => null },
  externalIdentity: {
    findUnique: async () => null,
    findMany: async () => [{ platformUid: memberQq, kind: "HUMAN", memoryScopes: [] }],
  },
  groupActivity: { upsert: async () => undefined },
  conversation: { findFirst: async () => null },
  message: { findMany: async () => [] },
  characterSticker: { findMany: async () => [] },
};

const network: Pick<typeof globalThis, "fetch"> = globalThis;
const fetchMock = mock.method(network, "fetch", async () => assert.fail("fixture must not send network requests"));
const ledger = new ResourceLedger({
  limits: { capacity: 32, usageHigh: 32, usageLow: 0, cleanupHigh: 32, cleanupLow: 0, batchSize: 8, retryMinMs: 5, retryMaxMs: 20 },
  now: Date.now,
  drivers: onebotCapabilityResourceDrivers,
});
ledger.markReady();
const handler = createOnebotMessageHandler(record, createOnebotCapabilityRuntime(ledger));

function message(
  id: string,
  author: string,
  content: string | OnebotSegment[],
  { groupId = mixedGroup, privateChat = false, omitSelfId = false } = {},
): OnebotResolvedEvent {
  const event = resolveOnebotEvent({
    post_type: "message", message_type: privateChat ? "private" : "group", message_id: id, user_id: author,
    self_id: omitSelfId ? undefined : accountQq, group_id: privateChat ? undefined : groupId, message: content,
  });
  assert.ok(event, `fixture message ${id} should parse`);
  return event;
}
const at = (qq: string): OnebotSegment[] => [{ type: "at", data: { qq } }, { type: "text", data: { text: "ping" } }];
const poke = resolveOnebotPokeEvent({
  post_type: "notice", notice_type: "notify", sub_type: "poke",
  self_id: accountQq, user_id: memberQq, target_id: accountQq, group_id: mixedGroup,
});
assert.ok(poke);

const mixedMessages = [
  { event: message("owner-plain", ownerQq, "hello"), direct: false, addressedToSelf: false, isOwner: true },
  { event: message("member-at", memberQq, at(accountQq)), direct: true, addressedToSelf: true, isOwner: false },
  { event: message("role-name", memberQq, "Lumi, hello"), direct: false, addressedToSelf: true, isOwner: false },
  { event: message("alias", memberQq, "Echo: hello"), direct: false, addressedToSelf: true, isOwner: false },
  { event: message("plain-mention", memberQq, `@${accountQq} hello`), direct: false, addressedToSelf: false, isOwner: false },
  { event: message("at-all", memberQq, at("all")), direct: false, addressedToSelf: false, isOwner: false },
  { event: message("at-other", memberQq, at(ownerQq)), direct: false, addressedToSelf: false, isOwner: false },
  { event: message("owner-cq-at", ownerQq, `[CQ:at,qq=${accountQq}] hello`, { omitSelfId: true }), direct: true, addressedToSelf: true, isOwner: true },
  { event: poke, direct: true, addressedToSelf: true, isOwner: false },
];

let onMessage: OnebotHandlers["onMessage"] | undefined;
const outcomes: Record<string, unknown>[] = [];
const abort = new AbortController();
const supervised = superviseOnebotConnection({
  record, signal: abort.signal, handleEvent: handler,
  log(entry) { outcomes.push(entry); },
  async connect(_config, handlers) {
    onMessage = handlers.onMessage;
    return () => undefined;
  },
});
async function receive(event: OnebotResolvedEvent) {
  assert.ok(onMessage);
  const next = outcomes.length;
  await onMessage(event);
  const outcome = outcomes[next];
  assert.ok(outcome, event.messageId);
  assert.equal(outcome.event, "onebot-message-handled", JSON.stringify(outcome));
  return outcome;
}

mock.timers.enable({ apis: ["setTimeout"] });
try {
  for (const { event } of mixedMessages) assert.equal((await receive(event)).status, "buffered", event.messageId);
  const ambient = await receive(message("name-in-text", memberQq, "about echo today", { groupId: ambientGroup }));
  assert.equal(ambient.status, "buffered");
  const mentionOnly = await receive(message("name-only", memberQq, "Lumi, hello", { groupId: mentionGroup }));
  assert.equal(mentionOnly.reason, "not_mentioned");

  await receive(message("owner-private", ownerQq, "hello", { privateChat: true }));
  await receive(message("member-private", memberQq, "hello", { privateChat: true }));

  mock.timers.tick(groupChat.mentionWindowSeconds * 1000);
  // The queue starts handed-off batches in a microtask before stop waits for active work.
  await Promise.resolve();
} finally {
  await handler.stop();
  abort.abort();
  await supervised;
  mock.timers.reset();
}

const addressing = ({ direct, addressedToSelf, speaker }: ChannelTurnMessage) => ({
  direct, addressedToSelf, isOwner: speaker?.isOwner,
});
const mixed = preparedTurns.get(`g:${mixedGroup}`);
assert.ok(mixed, "the group batch must reach turn preparation");
assert.deepEqual(mixed.map(item => item.externalMessageId), mixedMessages.map(({ event }) => event.messageId));
for (const [index, { event, ...expected }] of mixedMessages.entries()) {
  assert.deepEqual(addressing(mixed[index]!), expected, event.messageId);
}
const triggerInputs = mixed.slice(0, 2).map(item => ({
  ...item, sourceMessageId: item.externalMessageId, authorKey: item.authorOpenId,
}));
assert.deepEqual(resolveTurnTrigger(triggerInputs, "group"), {
  kind: "user", sourceMessageId: "member-at", authorKey: memberQq, isOwner: false, layer: "direct",
}, "the member's @ triggers the turn even when the owner spoke in the same batch");
assert.deepEqual(preparedTurns.get(`g:${ambientGroup}`)?.map(addressing), [
  { direct: false, addressedToSelf: false, isOwner: false },
], "a name in the body lets ambient chat see the message as a weak cue");
assert.equal(preparedTurns.has(`g:${mentionGroup}`), false);
for (const [author, isOwner] of [[ownerQq, true], [memberQq, false]] as const) {
  assert.deepEqual(preparedTurns.get(`c:${author}`)?.map(addressing), [{ direct: true, addressedToSelf: true, isOwner }]);
}
assert.equal(fetchMock.mock.callCount(), 0);

console.log("渠道主人与消息寻址测试通过：主人身份、落库边界、私聊范围及 OneBot 群聊和私聊寻址。");
