import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { snapshotEgressRequest, type EgressRequestInput } from "../server/utils/channel-adapter/onebot/egress-ledger";

const input: EgressRequestInput = {
  requestId: randomUUID(), connectionId: randomUUID(), characterId: randomUUID(),
  recipientPlatform: "qq-onebot", recipientId: "12345", source: "PROACTIVE_PRIVATE", content: "synthetic text",
};
const original = snapshotEgressRequest(input);
assert.equal(original.payloadHash, snapshotEgressRequest({ ...input, bindingId: null, requestId: randomUUID() }).payloadHash);
assert.equal(original.payloadHash, snapshotEgressRequest({ ...input, connectionId: input.connectionId.toUpperCase() }).payloadHash);
for (const change of [{ content: "synthetic text " }, { characterId: randomUUID() }, { recipientId: "67890" }, { bindingId: randomUUID() }, { source: "WEB_PROACTIVE_PRIVATE" as const }]) {
  assert.notEqual(snapshotEgressRequest({ ...input, ...change }).payloadHash, original.payloadHash);
}
assert.throws(() => snapshotEgressRequest({ ...input, targetGroupId: "12345" }), TypeError);
assert.throws(() => snapshotEgressRequest({ ...input, source: "SOCIAL_PROACTIVE_CONTACT" }), TypeError);
assert.throws(() => snapshotEgressRequest({ ...input, content: "\ud800" }), TypeError);
assert.throws(() => snapshotEgressRequest({ ...input, content: "x".repeat(65_537) }), TypeError);
const social = { ...input, source: "SOCIAL_PROACTIVE_CONTACT" as const, targetGroupId: "23456" };
assert.notEqual(snapshotEgressRequest(social).payloadHash, snapshotEgressRequest({ ...social, targetGroupId: "34567" }).payloadHash);
assert(!Object.hasOwn(snapshotEgressRequest({ ...input, ...{ httpToken: "fixture" } }), "httpToken"));
console.log("OneBot egress immutable snapshot tests passed.");
