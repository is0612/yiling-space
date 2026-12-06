import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readOnebotLatestImageText, resolveOnebotEvent, resolveOnebotPrivateQuote, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";
import { readOnebotReplyToId } from "../server/utils/channel-adapter/onebot/types";

let calls = 0;
let payload: unknown;
let failure = false;
const server = createServer(async (req, res) => {
  calls++;
  assert.equal(req.url, "/get_msg");
  let body = "";
  for await (const part of req) body += part;
  assert.equal(JSON.parse(body).message_id, "-123");
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(failure ? { retcode: 1404 } : { retcode: 0, data: payload }));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const config = { wsUrl: "", httpUrl: `http://127.0.0.1:${address.port}` };
const event: OnebotResolvedEvent = {
  messageType: "private", data: { message: [{ type: "reply", data: { id: -123 } }, { type: "text", data: { text: "这一句不对" } }] },
  messageId: "1", userId: "111", selfId: "222", groupId: "", tempGroupId: "", conversationKey: "c:111", displayName: "", content: "这一句不对", images: [], voices: [], senderRole: "member",
};
const unresolved = { messageId: "-123" };
const own = { message_id: -123, message_type: "private", sender: { user_id: 222 }, user_id: 222, target_id: 111, message: [{ type: "text", data: { text: "第一条原文" } }] };
try {
  assert.equal(readOnebotReplyToId({ message: "[CQ:reply,id=-123]正文" }), "-123");
  assert.equal(readOnebotReplyToId(event.data), "-123");
  assert.equal(await resolveOnebotPrivateQuote(config, { ...event, messageType: "group" }), undefined);
  assert.equal(await resolveOnebotPrivateQuote(config, { ...event, data: { message: "无引用" } }), undefined);
  assert.equal(calls, 0, "无引用或群聊不能回查");
  payload = own;
  assert.deepEqual(await resolveOnebotPrivateQuote(config, event), { messageId: "-123", content: "第一条原文", isSelf: true });
  payload = { ...own, message: "第二条原文" };
  assert.equal((await resolveOnebotPrivateQuote(config, event))?.content, "第二条原文", "按 get_msg 单条原文，不拼整轮回复");
  payload = { ...own, target_id: undefined, user_id: 111 };
  assert.equal((await resolveOnebotPrivateQuote(config, event))?.isSelf, true);
  payload = { ...own, sender: { user_id: 111 }, user_id: 111, target_id: 222 };
  assert.equal((await resolveOnebotPrivateQuote(config, event))?.isSelf, false);
  for (const bad of [
    { ...own, target_id: 333 },
    { ...own, target_id: undefined },
    { ...own, user_id: 333 },
    { ...own, sender: { user_id: 333 } },
    { ...own, message_type: "group" },
    { ...own, message_id: -456 },
    { ...own, sender: { user_id: 111 }, user_id: 111, target_id: 333 },
    { message_type: "private", message: "缺身份" },
    null,
  ]) {
    payload = bad;
    assert.deepEqual(await resolveOnebotPrivateQuote(config, event), unresolved, "无法证明同私聊不能带原文");
  }
  payload = { ...own, message: "长".repeat(2200) };
  const long = (await resolveOnebotPrivateQuote(config, event))?.content;
  assert.ok(long && long.length <= 2000 && long.endsWith("[引用原文已截断]"));
  failure = true;
  assert.deepEqual(await resolveOnebotPrivateQuote(config, event), unresolved);
  failure = false;
  payload = own;
  assert.deepEqual(await resolveOnebotPrivateQuote(config, { ...event, selfId: "" }), unresolved);
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
assert.deepEqual(await resolveOnebotPrivateQuote(config, event), unresolved, "网络失败保留引用 id");
const a3Text = "你刚才画的图什么样";
const a3Segment = { type: "text", data: { text: a3Text } };
const a3Envelope = { post_type: "message", message_type: "group", message_id: -101, user_id: 111, self_id: 222, group_id: 333 };
const a3Resolve = (message: unknown, raw_message?: unknown) => {
  const resolved = resolveOnebotEvent({ ...a3Envelope, message, raw_message });
  assert.ok(resolved);
  return resolved;
};
for (const expected of [
  { message: a3Text, mentions: [] },
  { message: `[CQ:at,qq=222]${a3Text}`, mentions: ["222"] },
  { message: [{ type: "at", data: { qq: 222 } }, a3Segment], mentions: ["222"] },
]) {
  const resolved = a3Resolve(expected.message);
  assert.equal(readOnebotLatestImageText(resolved)?.commandText, a3Text);
  assert.deepEqual(readOnebotLatestImageText(resolved)?.mentionIds, expected.mentions);
  assert.equal(readOnebotLatestImageText({ ...resolved }), undefined);
}
for (const rejected of [
  `[CQ:reply,id=-123]${a3Text}`, `[CQ:at,qq=222 ${a3Text}`, `[CQ:unknown]${a3Text}`,
  [{ type: "reply", data: {} }, a3Segment], [{ type: "record", data: {} }, a3Segment],
  [{ type: "file", data: {} }, a3Segment], [{ type: "at", data: { qq: "not-an-account" } }, a3Segment],
  [{ type: "text", data: { text: `[CQ:image]${a3Text}` } }],
]) assert.equal(readOnebotLatestImageText(a3Resolve(rejected)), undefined);
assert.equal(readOnebotLatestImageText(a3Resolve(undefined, a3Text)), undefined, "raw-only event is not a trusted text envelope");
assert.equal(readOnebotLatestImageText(a3Resolve([a3Segment], `[CQ:image]${a3Text}`)), undefined);
const ambiguousPrivate = resolveOnebotEvent({ ...a3Envelope, message_type: "private", group_id: undefined, sub_type: "group", message: a3Text });
assert.ok(ambiguousPrivate);
assert.equal(readOnebotLatestImageText(ambiguousPrivate), undefined, "private event advertised as temporary without its group is not regular");
const mutableText = { type: "text", data: { text: a3Text } };
const originalTextEvent = a3Resolve([mutableText]);
mutableText.data.text = "你刚才画的图有什么";
assert.equal(readOnebotLatestImageText(originalTextEvent), undefined, "changed protocol text must not retain evidence");
const originalAttachment = [{ type: "image", data: {} }, a3Segment];
const originalAttachmentEvent = a3Resolve(originalAttachment);
originalAttachment.shift();
assert.equal(readOnebotLatestImageText(originalAttachmentEvent), undefined, "stripping an attachment must not create evidence");
console.log("OneBot 私聊入站引用与 A3 协议证据：全部通过（本地 mock HTTP，无真实 QQ 请求）");
