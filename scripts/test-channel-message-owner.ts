import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOwnerActor } from "../server/utils/channel-adapter/onebot/identity";
import { buildStoredMessageMetadata, resolveOwnerPrivateScopeRepair } from "../server/utils/channel-adapter/pipeline";
import { readSourceMessageIsOwner } from "../server/utils/conversation-message";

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

// K1: direct has no consumer yet. Assert the wiring without exposing it in prompts or storage.
const serve = readFileSync(new URL("../server/utils/channel-adapter/onebot/serve.ts", import.meta.url), "utf8");
const pipeline = readFileSync(new URL("../server/utils/channel-adapter/pipeline.ts", import.meta.url), "utf8");
assert.match(serve, /const direct = isGroupMessage && \(event\.poke !== undefined \|\| isSelfMentioned\(/u);
assert.match(serve, /handleChannelBatch\(\{[\s\S]*?messages: items\.map\([\s\S]*?direct: item\.direct,\s*addressedToSelf: item\.direct \|\| [^\n]+\.namedAddressed/u);
assert.match(serve, /return handleChannelMessage\(\{[\s\S]*?direct: true,\s*addressedToSelf: true/u);
assert.match(pipeline, /function handleChannelBatch\([\s\S]*?runChannelTurn\(\{[\s\S]*?messages: input\.messages/u);
assert.match(pipeline, /function handleChannelMessage\([\s\S]*?runChannelTurn\(\{[\s\S]*?input\.direct !== undefined \? \{ direct: input\.direct \}/u);

console.log("渠道主人与消息寻址测试通过：253、255（落库边界）、258、K1，以及原有主人私聊范围回归。");
