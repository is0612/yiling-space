import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { resolveTurnTrigger, type TurnTriggerMessage } from "../server/utils/channel-adapter/turn-trigger";
import { indexVoiceRequests } from "../server/utils/channel-adapter/voice-request-index";

const member = { authorKey: "qq-member", kind: "UNKNOWN", speaker: { isOwner: false }, direct: false } as const;
const owner = { authorKey: "qq-owner", kind: "HUMAN", speaker: { isOwner: true }, direct: false } as const;
const other = { ...member, authorKey: "qq-other", kind: "HUMAN" } as const;
const msg = (who: typeof member | typeof owner | typeof other, sourceMessageId: string, extra: Partial<TurnTriggerMessage> = {}): TurnTriggerMessage =>
  ({ ...who, sourceMessageId, content: "聊聊刚才的事", ...extra });
const result = (sourceMessageId: string, who: typeof member | typeof owner, layer: "direct" | "quote" = "direct") =>
  ({ kind: "user", sourceMessageId, authorKey: who.authorKey, isOwner: who.speaker.isOwner, layer });
const group = (...messages: TurnTriggerMessage[]) => resolveTurnTrigger(messages, "group");
const none = { kind: "none" };
const ambiguous = { kind: "ambiguous" };
const mention = { direct: true };
const quote = { quotedToSelf: true };

assert.deepEqual(group(msg(member, "s1-request", { ...mention, content: "画一只猫" }), msg(owner, "s1-tail", { content: "哈哈哈" })), result("s1-request", member), "S1");
assert.deepEqual(group(msg(member, "s2-mention", { ...mention, commandText: "" }), msg(owner, "s2-tail")), result("s2-mention", member), "S2: bare @ is still direct");
assert.deepEqual(group(msg(owner, "s3-owner", mention), msg(other, "s3-other", mention)), ambiguous, "S3");
assert.deepEqual(group(msg(owner, "s4-head"), msg(member, "s4-middle"), msg(owner, "s4-mention", mention), msg(owner, "s4-tail")), result("s4-mention", owner), "S4");
assert.deepEqual(group(msg(member, "s5-quote", { ...quote, content: "再画一张" }), msg(owner, "s5-tail")), result("s5-quote", member, "quote"), "S5");
assert.deepEqual(group(msg(member, "s6-poke", { ...mention, commandText: "", content: "（戳了戳你）" }), msg(owner, "s6-at", mention)), ambiguous, "S6");
const namedOnly = { ...msg(owner, "s7-tail"), addressedToSelf: true, namedAddressed: true };
assert.deepEqual(group(msg(member, "s7-chat"), namedOnly), none, "S7: neither all/continuation nor names supply a trigger");
const imageOnly = [
  { ...msg(member, "s8-member", { content: "[图片]", commandText: "" }), images: [{ url: "https://example.com/a.png" }] },
  { ...msg(owner, "s8-owner", { content: "[图片]", commandText: "" }), images: [{ url: "https://example.com/b.png" }] },
];
assert.deepEqual(group(...imageOnly), none, "S8: images alone supply no round trigger");

assert.deepEqual(group(msg(owner, "last-at-first", mention), msg(owner, "last-at-second", mention), msg(owner, "last-at-plain")), result("last-at-second", owner));
assert.deepEqual(group(msg(member, "last-quote-first", quote), msg(member, "last-quote-second", quote)), result("last-quote-second", member, "quote"));
assert.deepEqual(group(msg(member, "quote-one", quote), msg(owner, "quote-two", quote)), ambiguous);
assert.deepEqual(group(msg(owner, "same-key-owner", mention), msg(owner, "same-key-not-owner", { ...mention, speaker: { isOwner: false } })), ambiguous);
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "higher-direct", mention)), result("higher-direct", member));
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "higher-direct-one", mention), msg(other, "higher-direct-two", mention)), ambiguous);
assert.deepEqual(group(msg(owner, "no-direct-fact", { direct: undefined, ...quote })), none);
assert.deepEqual(group(
  msg(owner, "ai", { ...mention, kind: "AI" }), msg(owner, "read-only", { ...mention, readOnly: true }),
  msg(owner, "confirmation", { ...mention, commandText: "可以" }), msg(owner, "status", { ...mention, commandText: "图呢？" }),
  msg(member, "remaining-quote", quote),
), result("remaining-quote", member, "quote"));
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "no-actor", { ...mention, authorKey: "" })), ambiguous);
assert.deepEqual(group(msg(owner, "no-owner-fact", { ...mention, speaker: undefined })), ambiguous);
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "", mention)), none, "missing source cannot promote a lower layer");
assert.deepEqual(group(msg(owner, "earlier-good-source", mention), msg(owner, " ", mention)), none, "missing source cannot substitute a different message");
assert.deepEqual(group(), none);
assert.deepEqual(resolveTurnTrigger([msg(member, "private-message")], "private"), result("private-message", member));
const web = { authorKey: "web-authenticated-user", sourceMessageId: "web-message-id", speaker: { isOwner: true }, content: "网页消息" };
assert.deepEqual(resolveTurnTrigger([web], "web"), { kind: "user", sourceMessageId: "web-message-id", authorKey: "web-authenticated-user", isOwner: true, layer: "direct" });
assert.deepEqual(resolveTurnTrigger([web, web], "web"), ambiguous);
assert.deepEqual(resolveTurnTrigger([{ ...web, kind: "AI" }], "web"), none);
assert.deepEqual(resolveTurnTrigger([msg(member, "private-readonly", { readOnly: true })], "private"), none);
console.log("K2: S1–S8, layer priority, same-author ordering, private/web and incomplete provenance passed.");

const requests = indexVoiceRequests([
  { externalMessageId: "voice-one", authorOpenId: "qq-member", content: "发条语音", kind: "UNKNOWN", speaker: { isOwner: false } },
  { externalMessageId: "nonmatch", authorOpenId: "qq-owner", content: "不要发语音" },
  { externalMessageId: "voice-two", authorOpenId: "qq-owner", content: "文字", promptContent: "来条语音", kind: "HUMAN", speaker: { isOwner: true } },
  { externalMessageId: "voice-three", authorOpenId: "qq-ai", content: "发条语音", kind: "AI" },
  { externalMessageId: "missing-author", authorOpenId: "", content: "发条语音" },
  { externalMessageId: "", authorOpenId: "qq-member", content: "发条语音" },
]);
assert.deepEqual(requests, [
  { sourceMessageId: "voice-one", authorKey: "qq-member", kind: "UNKNOWN", isOwner: false },
  { sourceMessageId: "voice-two", authorKey: "qq-owner", kind: "HUMAN", isOwner: true },
  { sourceMessageId: "voice-three", authorKey: "qq-ai", kind: "AI" },
]);
console.log("K4: all traceable matches keep their own message, author, and existing classification; no authorization filtering.");

// K6 wiring: verify provenance is taken from each outer message, never from the turn trigger.
const pipeline = readFileSync(new URL("../server/utils/channel-adapter/pipeline.ts", import.meta.url), "utf8");
const candidateMapping = pipeline.match(/const collectCandidates = (messages\.flatMap\([\s\S]*?\n    \));/u)?.[1];
assert.ok(candidateMapping, "read the production candidate mapping");
const candidates = runInNewContext(candidateMapping, {
  messages: imageOnly.map(message => ({
    externalMessageId: message.sourceMessageId, authorOpenId: message.authorKey, ...message,
  })),
});
assert.deepEqual(JSON.parse(JSON.stringify(candidates)), [
  { url: "https://example.com/a.png", sourceMessageId: "s8-member", authorKey: "qq-member" },
  { url: "https://example.com/b.png", sourceMessageId: "s8-owner", authorKey: "qq-owner" },
]);
console.log("K6: the production image mapping preserves each image's own source and the candidate order.");
