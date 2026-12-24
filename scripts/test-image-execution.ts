import assert from "node:assert/strict";
import type { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { readOnebotCommandText, readOnebotAddressedCommandText, readOnebotMessageText } from "../server/utils/channel-adapter/onebot/types";
import { resolveImageRequest } from "../server/utils/image-request-policy";
import { planImageReplyDecision } from "../server/utils/image-generation";
import { imageDecisionReply, imageStatusReply, imageExecutionLimitForPrompt } from "../server/utils/image-execution";
import { PUBLIC_HISTORY_BODY_VERSION, projectStoredHistoryContent } from "../server/utils/public-chat-history";
import { describeFixtureAttachments } from "./fixtures/onebot-a1-vision";
import { createMediaVisionBudget, isExplicitMediaQuestion, isLatestGeneratedImageQuestion, isLatestGeneratedPromptQuestion } from "../server/utils/media-questions";
import { attachQuotedImageDescriptions, generatedImageWithoutObservation, isLatestImageObservationIntent, projectQuotedTurnHistory } from "../server/utils/channel-adapter/quoted-image-observation";
import { generateConversationReply, type ConversationReplyInput } from "../server/utils/chat-reply";
import { analyzeGroupContext, CONTEXT_ASSISTANT_DEFAULTS } from "../server/utils/context-assistant";
import { attachVoiceTranscripts, buildStoredMessageMetadata, storedChannelUserContent, syncRecordedPrivateMessages, type ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { mergeSuppressedAtDelivery } from "../server/utils/channel-adapter/reply-delivery";
import type { GeneratedImageFacts } from "../server/utils/image-facts";
import { createOnebotCapabilityRuntime, onebotCapabilityResourceDrivers } from "../server/utils/channel-adapter/onebot/capability-turn";
import { runPreparedOnebotTurn } from "../server/utils/channel-adapter/onebot/message-handoff";
import { resolveOnebotEvent, type OnebotHandlers } from "../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { GROUP_CHAT_DEFAULTS } from "../server/utils/channel-adapter/onebot/group-chat";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";

const event = { message: [
  { type: "at", data: { qq: "123456789" } },
  { type: "image", data: { summary: "画一只猫", url: "https://media.invalid/private?rkey=secret" } },
  { type: "mface", data: { summary: "画一只猫" } },
  { type: "reply", data: { id: "101" } },
  { type: "text", data: { text: "只是给她加个画画功能而已" } },
] };
assert.equal(readOnebotCommandText(event), "只是给她加个画画功能而已");
assert.equal(readOnebotCommandText({ message: [{ type: "image", data: { summary: "画一只猫" } }] }), "");
assert.deepEqual(readOnebotAddressedCommandText({ message: [{ type: "text", data: { text: "测试角色，画一只猫" } }] }, ["测试角色"]), { commandText: "画一只猫", namedAddressed: true });
assert.equal(readOnebotAddressedCommandText({ message: [{ type: "text", data: { text: "画一只测试角色" } }] }, ["测试角色"]).namedAddressed, false);
const current = { externalMessageId: "current", authorOpenId: "synthetic-user", content: readOnebotMessageText(event), commandText: readOnebotCommandText(event), source: "current" as const,
  kind: "HUMAN" as const, mentionTargets: ["self"], addressedToSelf: true, quotedToSelf: false };
const none = resolveImageRequest({ channel: "group", current: [current], history: [] });
assert.equal(none.kind, "none");
assert.equal(planImageReplyDecision({ modelConfig: { imageEnabled: true, imageChance: 0 }, channelSupported: true, configured: true, request: none, todayCount: 0 }).status, "not_requested");
const denied = planImageReplyDecision({ modelConfig: { imageEnabled: true, imageDailyLimit: 8 }, channelSupported: true, configured: true, request: { kind: "direct" }, todayCount: 8 });
assert.equal(denied.blockedReason, "daily_limit");
// 不限张数时不能把 0 当上限发给模型：它会读成「额度用完」，然后自己编冷却和张数。
assert.deepEqual(imageExecutionLimitForPrompt(0), {}, "limit 0 是不限，不是上限 0 张。");
assert.deepEqual(imageExecutionLimitForPrompt(-1), {}, "非法值也不给数字。");
assert.deepEqual(imageExecutionLimitForPrompt(8), { dailyLimit: 8 }, "真有上限才给。");
assert.match(imageDecisionReply(denied)!, /没有开始.*额度/);
assert.equal(imageDecisionReply(planImageReplyDecision({ modelConfig: { imageEnabled: true, imageChance: 0 }, request: { kind: "none" }, todayCount: 0 })), null, "ordinary chat must not get a drawing failure response");
assert.match(imageStatusReply([{ role: "ASSISTANT", metadata: { imageAttempt: { status: "blocked", reason: "daily_limit", todayCount: 8, limit: 8 } } }]), /没有开始/);
assert(!imageStatusReply([]).includes("等等"));
assert(!imageStatusReply([{ role: "ASSISTANT", metadata: { imageOffer: { prompt: "an apple" } } }]).includes("排队"));
assert.match(imageStatusReply([{ role: "ASSISTANT", metadata: { replyDelivery: { image: { status: "sent" } } } }]), /确认发出/);
// Same group, distinct requests: the newest task belongs to Bob, not Alice.
const statusHistory = [
  { role: "ASSISTANT", metadata: { imageAttempt: { status: "generation_failed", authorOpenId: "bob" } } },
  { role: "ASSISTANT", metadata: { imageAttempt: { status: "generated", authorOpenId: "alice" }, replyDelivery: { image: { status: "sent" } } } },
];
const statusRequest = resolveImageRequest({ channel: "group", current: [{ ...current, authorOpenId: "alice", commandText: "图呢", content: "图呢" }], history: [] });
assert.equal(statusRequest.kind, "status");
assert.match(imageStatusReply(statusHistory, { channel: "group", authorOpenId: statusRequest.authorOpenId }), /确认发出/);
assert.match(imageStatusReply(statusHistory, { channel: "group", authorOpenId: "bob" }), /生成失败/);
for (const authorOpenId of ["unrelated", undefined]) {
  assert.match(imageStatusReply(statusHistory, { channel: "group", authorOpenId }), /还没有启动/);
}
assert.match(imageStatusReply([{ role: "ASSISTANT", metadata: { image: { path: "images/legacy.jpg" }, replyDelivery: { image: { status: "sent" } } } }], { channel: "group", authorOpenId: "alice" }), /还没有启动/, "unowned legacy group image is not proof for this request");
assert.match(imageStatusReply([{ role: "ASSISTANT", metadata: { imageOffer: { prompt: "an apple", authorOpenId: "alice" } } }], { channel: "group", authorOpenId: "alice" }), /待确认/);
assert.match(imageStatusReply(statusHistory, { channel: "private", authorOpenId: "alice" }), /生成失败/, "private status keeps its conversation-wide behavior");
assert.equal(isExplicitMediaQuestion("这个什么意思", true), true);
assert.equal(isExplicitMediaQuestion("这表情真雷霆", true), false);
assert.equal(isLatestGeneratedImageQuestion("你刚才画的图什么样"), true);
assert.equal(isLatestGeneratedImageQuestion("你能看自己画的图吗"), false, "capability question does not consume vision");
assert.equal(isLatestGeneratedImageQuestion("你第一次画的图什么样"), false, "older ambiguous assets must not bind to latest");
for (const text of ["看看你刚画的", "你看看你自己画的图", "你看得见自己画的图吗", "看看刚才画的这张图", "你能看到你刚画的图吗"]) {
  assert.equal(isLatestGeneratedImageQuestion(text), true, text);
}
for (const text of ["你会看自己画的图吗", "你可以看自己画的图吗", "看看你以前画的图", "帮我画张图", "你看见别人画的图了吗"]) {
  assert.equal(isLatestGeneratedImageQuestion(text), false, text);
}
assert.equal(isLatestGeneratedPromptQuestion("你画这个的提示词是啥"), true);
assert.equal(isLatestGeneratedImageQuestion("你画这个的提示词是啥"), false, "prompt inspection must not incur a vision request");
assert.equal(isLatestGeneratedPromptQuestion("你第一次画的图提示词是什么"), false);

const combined = mergeSuppressedAtDelivery({ image: { status: "sent", sentAt: "2026-11-22T12:00:00Z", externalMessageId: "-123" } }, "old-at-target", "passive_policy");
assert.equal(combined.at?.status, "suppressed");
assert.equal(combined.image?.status, "sent");
assert.equal(combined.image?.externalMessageId, "-123", "passive @ policy must not erase the image binding");
const budget = createMediaVisionBudget(3);
assert.equal(budget.consume(2), true);
assert.equal(budget.remaining, 1);
assert.equal(budget.consume(2), false);
const scope = { characterId: "fixture-character", bindingId: "fixture-binding", externalConversationId: "c:fixture" };
const prisma = {} as PrismaClient;
const settings = { model: "mock", apiBaseUrl: "https://model.invalid/v1", apiKey: "test" };
const message: ChannelTurnMessage = { externalMessageId: "current", authorOpenId: "user", commandText: "这张图片是什么", content: "这张图片是什么", quotedMessage: {
  messageId: "101", isSelf: false, content: "字面[图片] [图片]", images: [{ url: "https://media.invalid/a?rkey=secret" }],
  imageTextParts: [{ type: "text", text: "字面[图片] " }, { type: "image", imageIndex: 0, mediaKind: "image" }],
} };
const services = {
  prepareAsset: async () => { throw new Error("unverified quote must not look up an asset"); },
  executeAsset: async () => { throw new Error("unverified quote must not inspect an asset"); },
  describe: async () => { throw new Error("unverified quote must not call vision"); },
};
const [quoted] = await attachQuotedImageDescriptions([message], { prisma, scope, settings, budget }, services);
assert.equal(budget.remaining, 1);
assert.equal(quoted?.quotedMessage?.content, "字面[图片] [图片]");
assert(!JSON.stringify(quoted?.quotedMessage).includes("rkey"));

const facts: GeneratedImageFacts = { origin: "self_generated", mode: "text_to_image", requestedDescription: "一只猫", visual: { status: "ok", description: "内部观察结果" } };
const own = { ...message, quotedMessage: { ...message.quotedMessage!, isSelf: true, image: facts } };
const [unverified] = await attachQuotedImageDescriptions([own], { prisma, scope, settings, budget }, services);
assert.equal(unverified?.quotedMessage?.messageId, "101");
assert.doesNotMatch(JSON.stringify(unverified), /内部观察结果/);
const metadata = buildStoredMessageMetadata({ platform: "qq-onebot", storedReason: "recorded", message: { ...own, quotedMessage: { ...own.quotedMessage!, image: facts } } });
const storedQuote = metadata.quotedMessage as Record<string, unknown>;
assert.equal(storedQuote.images, undefined);
assert.equal(storedQuote.imageTextParts, undefined);
assert(!JSON.stringify(storedQuote).includes("rkey"));
assert(!JSON.stringify(storedQuote).includes("media.invalid"));
assert.equal((storedQuote.image as GeneratedImageFacts).requestedDescription, "一只猫");
// Exercise the real prompt builders against the channel's history projection. The
// allowed quote below represents a row that already passed A2 authorization.
const internalCaption = "A2_INTERNAL_HISTORY_CAPTION";
const allowedCaption = "A2_AUTHORIZED_CURRENT_CAPTION";
const publicReply = "A2_PUBLIC_ASSISTANT_TEXT";
const publicBackground = "A2_PUBLIC_BACKGROUND_TEXT";
const originalHistory = [{
  id: "history-image", role: "ASSISTANT", content: publicReply, occurredAt: "2026-01-01T00:00:00Z", hadImage: true,
  generatedImage: { ...facts, visual: { status: "ok", description: internalCaption } },
}] satisfies ConversationReplyInput["recentMessages"];
const attachmentObservation = "B1_INTERNAL_ATTACHMENT_CAPTION";
const literalPictureText = "公开字面 [图片：B1_LITERAL_USER_TEXT]";
const attachment = { id: "history-attachment", role: "USER" as const, occurredAt: "2026-01-01T00:00:00Z",
  content: `${literalPictureText} [图片：${attachmentObservation}]`, externalMessageId: "fixture-attachment" };
const observedPrivateMessage: ChannelTurnMessage = {
  ...message, content: attachment.content,
  observedMedia: [{ source: "image", segmentIndex: 1, imageIndex: 0, subTypeState: "missing", kind: "image", basis: "no_known_signal", vision: { status: "ok" } }],
};
const publicBody = `${literalPictureText} [图片]`;
const [authorizedAttachment] = await describeFixtureAttachments([{
  ...observedPrivateMessage,
  content: `${publicBody} [语音]`,
  images: [{ url: "https://media.invalid/b1" }],
  imageTextParts: [{ type: "text", text: `${literalPictureText} ` }, { type: "image", imageIndex: 0, mediaKind: "image" }, { type: "text", text: " [语音]" }],
}], { modelConfig: {}, apiBaseUrl: settings.apiBaseUrl, apiKey: settings.apiKey, chatModel: settings.model,
  characterId: scope.characterId, bindingId: scope.bindingId }, {
  resolveSettings: () => Promise.resolve(settings), describe: () => Promise.resolve([attachmentObservation]),
});
assert.ok(authorizedAttachment);
assert.equal(authorizedAttachment.content, `${attachment.content} [语音]`, "legally consumed A1 still renders the current description");
assert.equal(authorizedAttachment.observedMedia?.[0]?.vision.status, "ok");
let asrAttempts = 0;
const voiceRow: ChannelTurnMessage = { ...authorizedAttachment, voices: [{ url: "https://media.invalid/voice", file: "fixture" }] };
const mixed = await (async () => {
  const ledger = new ResourceLedger({ limits: { capacity: 64, usageHigh: 64, usageLow: 0,
    cleanupHigh: 64, cleanupLow: 0, batchSize: 64, retryMinMs: 1, retryMaxMs: 2 }, now: () => 0, drivers: onebotCapabilityResourceDrivers });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger, undefined, () => 0);
  const record: OnebotConnectionRecord = {
    id: "fixture-connection", platform: "qq-onebot", accountQq: "99999", ownerQq: "", ownerName: "", snowlumaPassword: "",
    config: { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" }, replyOnlyWhenMentioned: false, groupAnnouncementEnabled: false,
    bindings: [{ id: scope.bindingId, characterId: scope.characterId, routingKey: "*", characterName: "fixture", replyWindowMinutes: 10, replyLimitPerWindow: 0,
      groupChat: GROUP_CHAT_DEFAULTS, groupChatModes: {}, replyOnlyWhenMentioned: false, storeAmbientGroupMessages: false }],
  };
  const store = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
  const previous = store.__yilingPrisma;
  const prisma = {
    platformConnection: { findUnique: async () => ({ id: record.id, platform: record.platform, status: "CONNECTED", platformAccountKey: record.accountQq,
      metadata: {}, characterBindings: record.bindings }) },
    character: { findUnique: async () => ({ modelConfig: { voiceTranscribe: true, allowGroupAsr: true } }) },
    externalIdentity: { findUnique: async () => ({ kind: "HUMAN" }) },
  };
  store.__yilingPrisma = { $transaction: (read: (tx: typeof prisma) => unknown) => read(prisma) };
  const controller = new AbortController();
  let handlers: OnebotHandlers | undefined;
  const supervised = superviseOnebotConnection({ record, signal: controller.signal, log() {}, handleEvent: async () => ({}),
    async connect(_cfg, incoming) { handlers = incoming; return () => {}; } });
  try {
    assert.ok(handlers);
    const ev = resolveOnebotEvent({ post_type: "message", message_type: "group", message_id: voiceRow.externalMessageId,
      user_id: voiceRow.authorOpenId, self_id: record.accountQq, group_id: "10001", message: "fixture" });
    assert.ok(ev);
    void handlers.onMessage(ev);
    const identity = runtime.deriveIdentity(record, ev);
    assert.ok(identity);
    const source = { event: ev, identity };
    const projected = new WeakMap<ChannelTurnMessage, typeof source>([[voiceRow, source]]);
    const lineage = new WeakMap<ChannelTurnMessage, ChannelTurnMessage>([[voiceRow, voiceRow]]);
    const rows = await runPreparedOnebotTurn({ runtime, ttl: { state: "enabled", grantMs: 1000, selfCheckMs: 1000 }, projected, originals: [source] }, [voiceRow],
      { characterId: scope.characterId, bindingId: scope.bindingId, externalConversationId: "g:10001", eventType: "GROUP_MESSAGE" }, async (turn, getIdentity) => {
        assert.ok(turn && getIdentity);
        return attachVoiceTranscripts([voiceRow], {
          modelConfig: { voiceTranscribe: true, asrModel: "whisper-1", asrProvider: "openai" }, chatModel: "mock", apiBaseUrl: settings.apiBaseUrl,
          apiKey: settings.apiKey, voiceApiKey: "", asrApiKey: "mock",
          characterId: scope.characterId, bindingId: scope.bindingId,
        }, async () => { asrAttempts++; return ["B1_PUBLIC_TRANSCRIPT"]; }, { turn, getIdentity }, lineage);
      });
    assert.ok(rows);
    return rows[0];
  } finally {
    controller.abort();
    try { await supervised; } finally { store.__yilingPrisma = previous; }
  }
})();
assert.equal(asrAttempts, 1);
assert.ok(mixed);
assert.equal(mixed.content, `${attachment.content} [语音：B1_PUBLIC_TRANSCRIPT]`);
assert.equal(storedChannelUserContent(mixed), `${publicBody} [语音：B1_PUBLIC_TRANSCRIPT]`);
assert.doesNotMatch(storedChannelUserContent({ ...mixed })!, new RegExp(attachmentObservation), "fallback writer sees only public text after cloning");
for (const scenario of ["success", "read failure", "metadata preparation failure", "write failure", "missing row"] as const) {
  const original = { content: publicBody, metadata: { unrelated: "keep", quotedMessage: { messageId: "101" } } };
  const expectedPublic = `${publicBody} [语音：B1_PUBLIC_TRANSCRIPT]`;
  let stored: { content: string; metadata: unknown } = structuredClone(original);
  const writes: Prisma.MessageUpdateManyArgs[] = [];
  const where = { conversationId: "private-fixture", externalMessageId: message.externalMessageId };
  const store = { message: {
    async findFirst(args: Prisma.MessageFindFirstArgs) {
      assert.deepEqual(args.where, where);
      if (scenario === "read failure") throw new Error("fixture metadata lookup failed");
      if (scenario === "missing row") return null;
      if (scenario === "metadata preparation failure") return { id: "recorded", get metadata() { throw new Error("fixture metadata unavailable"); } };
      return { id: "recorded", metadata: stored.metadata };
    },
    async updateMany(args: Prisma.MessageUpdateManyArgs) {
      writes.push(args);
      if (scenario === "write failure") throw new Error("fixture rejected update");
      stored = { content: args.data.content as string, metadata: args.data.metadata ?? stored.metadata };
      return { count: 1 };
    },
  } } as unknown as PrismaClient;
  await syncRecordedPrivateMessages(store, where.conversationId, "qq-onebot", [{ ...mixed }]);
  assert.equal(writes.length, scenario === "success" || scenario === "write failure" ? 1 : 0, scenario);
  if (writes.length) {
    const [write] = writes;
    assert.deepEqual(write!.where, { ...where, id: "recorded" });
    assert.equal(write!.data.content, expectedPublic, "persistence uses the public body from real A1 handoff");
    const updated = write!.data.metadata as typeof original.metadata & { media: Array<{ vision: { status: string } }>; publicHistoryBodyVersion: number };
    assert.equal(updated.unrelated, "keep");
    assert.deepEqual(updated.quotedMessage, { messageId: "101", content: "字面[图片] [图片]", isSelf: false });
    assert.equal(updated.media[0]?.vision.status, "ok");
    assert.equal(updated.publicHistoryBodyVersion, PUBLIC_HISTORY_BODY_VERSION);
  }
  if (scenario !== "success") assert.deepEqual(stored, original, scenario);
  assert.equal(stored.content, scenario === "success" ? expectedPublic : original.content, scenario);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(attachmentObservation));
}

let unprovedBodyStorageAccesses = 0;
const unknownStoredBody = { message: new Proxy({}, { get: (_target, key) => {
  unprovedBodyStorageAccesses++;
  throw new Error(`unproved enhanced body reached storage (${String(key)})`);
} }) } as unknown as PrismaClient;
await syncRecordedPrivateMessages(unknownStoredBody, "private-fixture", "qq-onebot", [observedPrivateMessage]);
assert.equal(unprovedBodyStorageAccesses, 0);

const plainWrites: Prisma.MessageUpdateManyArgs[] = [];
const plainStore = { message: {
  findFirst: async () => assert.fail("plain text does not need a metadata read"),
  updateMany: async (args: Prisma.MessageUpdateManyArgs) => { plainWrites.push(args); return { count: 1 }; },
} } as unknown as PrismaClient;
await syncRecordedPrivateMessages(plainStore, "private-fixture", "qq-onebot", [{ externalMessageId: "plain", authorOpenId: "user", content: "普通文字" }]);
assert.deepEqual(plainWrites, [{ where: { conversationId: "private-fixture", externalMessageId: "plain" }, data: { content: "普通文字" } }]);

const qqSource = { source: "channel", platform: "qq-onebot" };
const imageMeta = { source: "image", segmentIndex: 1, imageIndex: 0, kind: "image" };
const legacyGroup = { ...qqSource, storedReason: "replied" };
const legacyCases = [
  { id: "confirmed-success-legacy", where: "qq-group", content: attachment.content, metadata: { ...legacyGroup, media: [{ ...imageMeta, vision: { status: "ok" } }] }, expected: "[图片]" },
  { id: "complete-failure-legacy", where: "qq-group", content: publicBody, metadata: { ...legacyGroup, media: [{ ...imageMeta, vision: { status: "failed", reason: "description_unavailable" } }] }, expected: publicBody },
  { id: "missing-media-mark", where: "qq-private", content: attachment.content, metadata: { ...qqSource, storedReason: "recorded" }, expected: "[历史原文不可用]" },
  { id: "unconfirmed-private-write", where: "qq-private", content: attachment.content, metadata: { ...qqSource, storedReason: "recorded", media: [{ ...imageMeta, vision: { status: "skipped", reason: "not_processed" } }] }, expected: "[图片]" },
  { id: "truncated-association", where: "qq-group", content: `${literalPictureText} [图片：${attachmentObservation}`, metadata: { ...legacyGroup, mediaOmitted: 1, media: [{ ...imageMeta, vision: { status: "failed", reason: "description_unavailable" } }] }, expected: "[图片]" },
  { id: "mixed-no-evidence", where: "qq-group", content: `${attachment.content} [语音：公开语音]`, metadata: { ...legacyGroup, media: [{ ...imageMeta, vision: { status: "ok" } }, { ...imageMeta, vision: { status: "ok" } }] }, expected: "[图片]" },
  { id: "trusted-new-body", where: "qq-private", content: publicBody, metadata: { ...qqSource, publicHistoryBodyVersion: PUBLIC_HISTORY_BODY_VERSION }, expected: publicBody },
  { id: "raw-group-context", where: "qq-group", content: literalPictureText, metadata: { ...qqSource, storedReason: "context" }, expected: literalPictureText },
  { id: "web-literal", where: "web", content: literalPictureText, metadata: { source: "yiling-chat-ui" }, expected: literalPictureText },
  { id: "untrusted-channel-marker", where: "qq-group", content: attachment.content, metadata: { publicHistoryBodyVersion: PUBLIC_HISTORY_BODY_VERSION }, expected: "[历史原文不可用]" },
] as const;
const legacyHistory = legacyCases.map(({ id, where, content, metadata: provenance, expected }) => {
  const projected = projectStoredHistoryContent({ ...attachment, content, metadata: provenance }, where);
  assert.equal(projected, expected, id);
  return { ...attachment, id, content: projected };
});
assert.equal(projectStoredHistoryContent({ role: "ASSISTANT", content: `公开角色回答 [图片：${internalCaption}]`, metadata: {
  ...qqSource, currentTurnVisualReply: true, replyDelivery: { text: { sent: 1 } },
} }, "qq-private"), `公开角色回答 [图片：${internalCaption}]`, "transported replies are public even if their literal text is identical");
assert.equal(projectStoredHistoryContent({ role: "ASSISTANT", content: attachmentObservation, metadata: {
  ...qqSource, currentTurnVisualReply: true,
} }, "qq-private"), "[历史原文不可用]", "a stored authorized reply is not necessarily public");
assert.equal(projectStoredHistoryContent({ role: "ASSISTANT", content: attachmentObservation, metadata: {
  ...qqSource, currentTurnVisualReply: true, replySegments: 2, replyDelivery: { text: { sent: 1 } },
} }, "qq-private"), "[历史原文不可用]", "partial publication cannot expose the complete reply");
const history = [...originalHistory, ...legacyHistory];
assert.equal(originalHistory[0]!.generatedImage?.visual.description, internalCaption, "projection must not mutate retained history");
const promptBase: ConversationReplyInput = {
  characterName: "测试角色", characterPrompt: "自然交流", ...settings,
  currentMessage: message.content, recentMessages: history, memories: [], snapshots: [],
};
assert.ok(unverified?.quotedMessage);
const deniedQuote = unverified.quotedMessage;
const groupPrompt: ConversationReplyInput = {
  ...promptBase, groupChat: true,
  transcript: [
    { id: "denied-request", content: message.content, quoted: { id: deniedQuote.messageId, content: deniedQuote.content, image: deniedQuote.image } },
    { id: "allowed-request", content: message.content, quoted: { id: "approved-target", content: "[图片]", image: { ...facts, visual: { status: "ok", description: allowedCaption } } } },
  ],
  groupBackground: [
    { id: "public-background", content: publicBackground },
    { id: "historical-quote", content: "早前谈话", quoted: { id: "historical-target", content: "早前原句", image: { ...facts, visual: { status: "ok", description: internalCaption } } } },
  ],
};
const originalFetch = globalThis.fetch;
const modelBodies: string[] = [];
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), "https://model.invalid/v1/chat/completions");
  assert.equal(init?.method, "POST");
  const body = String(init?.body);
  modelBodies.push(body);
  const { model } = JSON.parse(body);
  return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(model === "mock-context"
    ? { summary: "两条引用各有自己的证据。", evidenceMessageIds: ["denied-request", "allowed-request"], participation: "invited" }
    : { action: "reply", reply: "收到，我按当前的引用内容回答。" }) } }] });
};
try {
  // Direct serializer invocation must still fence historical structures; the callers
  // project stored body text separately because the serializers do not have provenance.
  await generateConversationReply({ ...promptBase, recentMessages: originalHistory, quotedMessage: deniedQuote });
  assert.ok(!modelBodies[0]!.includes(internalCaption));
  await generateConversationReply({ ...promptBase, quotedMessage: deniedQuote });
  await generateConversationReply(groupPrompt);
  await analyzeGroupContext({ ...CONTEXT_ASSISTANT_DEFAULTS, ...settings, model: "mock-context" }, groupPrompt);
  assert.equal(modelBodies.length, 4, "one request per mock invocation");
  for (const [index, body] of modelBodies.slice(1).entries()) {
    assert.ok(body.includes(publicReply), "public assistant history must survive projection");
    assert.ok(!body.includes(internalCaption), "projected model request must not contain the stored caption");
    assert.ok(!body.includes(attachmentObservation));
    assert.ok(!body.includes("内部观察结果"), "an unauthorized quote must not carry its cached visual facts");
    const request = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
    const payload = JSON.parse(request.messages.find(row => row.role === "user")!.content);
    const historyRow = payload.recentMessages.find((row: { content: string }) => row.content === publicReply);
    assert.equal(historyRow.generatedImage.requestedDescription, facts.requestedDescription, "nonvisual generation facts remain visible");
    assert.equal(historyRow.generatedImage.visual, undefined);
    if (index > 0) {
      assert.ok(Array.isArray(payload.transcript), "each group sink must carry the transcript");
      assert.ok(body.includes(publicBackground));
      const denied = payload.transcript.find((row: { id: string }) => row.id === "denied-request");
      const allowed = payload.transcript.find((row: { id: string }) => row.id === "allowed-request");
      assert.equal(denied.quoted.content, deniedQuote.content);
      assert.equal(denied.quoted.image?.visual.description, undefined);
      assert.equal(allowed.quoted.image.visual.description, allowedCaption, "the authorized row stays available in a mixed group turn");
    } else {
      assert.equal(payload.quotedMessage.content, deniedQuote.content);
      assert.equal(payload.quotedMessage.image?.visual.description, undefined);
    }
  }
  // Ordinary requests with no image intent, including web through the shared
  // body projection and common reply sink. This is not a web HTTP-handler fixture.
  for (const surface of ["qq-group", "qq-private", "web"] as const) {
    const groupChat = surface === "qq-group";
    const preservedReply = `已经公开：${internalCaption}`;
    const published = { ...originalHistory[0]!, id: "published-same-text", content: projectStoredHistoryContent({
      role: "ASSISTANT", content: preservedReply, metadata: surface === "web" ? { source: "yiling-chat-ui" } : {
        ...qqSource, currentTurnVisualReply: true, replyDelivery: { text: { sent: 1 } },
      },
    }, surface) };
    const rejected = projectStoredHistoryContent({ role: "ASSISTANT", content: "B1_UNDELIVERED_REPLY_SENTINEL", metadata: {
      ...qqSource, currentTurnVisualReply: true, replyDelivery: { text: { sent: 0 } },
    } }, surface);
    const followupHistory = [...history, published, { ...published, id: "undelivered", content: rejected }];
    if (surface === "qq-private") {
      await generateConversationReply({ ...promptBase, currentMessage: authorizedAttachment.content, recentMessages: [] });
      assert.ok(modelBodies.at(-1)!.includes(attachmentObservation), "authorized current A1 must reach the actual reply request");
    }
    const next = { ...promptBase, currentMessage: "普通的下一轮", ...(groupChat ? {
      groupChat: true, transcript: [{ id: "plain-next", content: "普通的下一轮" }], groupBackground: groupPrompt.groupBackground,
    } : {}), recentMessages: followupHistory };
    const first = modelBodies.length;
    await generateConversationReply(next);
    if (groupChat) await analyzeGroupContext({ ...CONTEXT_ASSISTANT_DEFAULTS, ...settings, model: "mock-context" }, next);
    for (const body of modelBodies.slice(first)) {
      assert.ok(!body.includes(attachmentObservation), surface);
      assert.ok(!body.includes("B1_UNDELIVERED_REPLY_SENTINEL"), surface);
      assert.ok(body.includes("B1_LITERAL_USER_TEXT"), surface);
      const outbound = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
      const payload = JSON.parse(outbound.messages.find(row => row.role === "user")!.content);
      const retained = payload.recentMessages.find((row: { content: string }) => row.content === preservedReply);
      assert.ok(retained, `${surface}: confirmed public reply reaches outbound payload`);
      assert.equal(retained.generatedImage.visual, undefined, surface);
      assert.equal(retained.generatedImage.requestedDescription, facts.requestedDescription, surface);
      const historyImage = payload.recentMessages.find((row: { content: string }) => row.content === publicReply);
      assert.ok(historyImage, `${surface}: normal reply is still present`);
      assert.equal(historyImage.generatedImage.visual, undefined, surface);
      assert.equal(body.split(internalCaption).length - 1, 1, "same string may only occur within the confirmed public reply");
    }
  }
  assert.equal(isLatestGeneratedImageQuestion("描述一下你刚才画的图的提示词"), true, "overlap fixture reaches the visual word matcher");
  assert.equal(isLatestGeneratedPromptQuestion("描述一下你刚才画的图的提示词"), true);
  for (const [mode, commandText] of [["denied", "你刚才画的图什么样"], ["no-receipt", "看看你刚画的"],
    ["prompt-only", "描述一下刚才画图的提示词。"]] as const) {
    const request = { ...message, quotedMessage: undefined, commandText, content: commandText };
    assert.equal(isLatestImageObservationIntent(request), true, `${mode} must protect history even without a result`);
    const a3History = projectQuotedTurnHistory(originalHistory, true);
    assert.equal(a3History[0]!.generatedImage, undefined, "historical assets cannot substitute for the validated A3 target");
    const generatedImageContext = mode === "prompt-only" ? generatedImageWithoutObservation(originalHistory[0]!.generatedImage) : undefined;
    const input: ConversationReplyInput = { ...promptBase, groupChat: true, currentMessage: request.content, recentMessages: a3History,
      transcript: [{ id: "denied-request", content: request.content }], generatedImageContext };
    const first = modelBodies.length;
    await generateConversationReply(input);
    await analyzeGroupContext({ ...CONTEXT_ASSISTANT_DEFAULTS, ...settings, model: "mock-context" }, input, {
      summary: "", evidence: [{ id: "working-public", role: "ASSISTANT", content: publicBackground, occurredAt: "2026-01-01T00:00:00Z" }],
    });
    for (const body of modelBodies.slice(first)) {
      assert.ok(body.includes(publicReply), mode);
      assert.ok(!body.includes(internalCaption), mode);
    }
    if (mode === "prompt-only") {
      assert.ok(modelBodies[first]!.includes("requestedDescription"));
      assert.ok(!modelBodies[first]!.includes('\\"status\\":\\"ok\\"'));
    }
  }
} finally {
  globalThis.fetch = originalFetch;
}
console.log("Image execution integration: B1 stored provenance, ordinary group/private/web-model payloads, and authorized current A1/A2/A3 behavior passed (offline).");
