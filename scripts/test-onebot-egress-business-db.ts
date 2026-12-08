import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { mock } from "node:test";
import type { LocalEgressSimulation } from "../server/utils/channel-adapter/onebot/egress-coordinator";
import { prepareEgressRequest } from "../server/utils/channel-adapter/onebot/egress-ledger";
import { getPrisma } from "../server/utils/prisma";
import { clockMinutesCst } from "../server/utils/proactive-settings";
import { egressTestUrl } from "./lib/egress-ledger-test";

const databaseUrl = egressTestUrl();
const db = getPrisma();
const onebotUrl = "http://127.0.0.1:2";
const modelReplies = new Map<string, () => string | Promise<string>>();
const modelCalls: string[] = [];
const modelErrors: unknown[] = [];
const modelServer = createServer((request, response) => {
  void (async () => {
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/v1/chat/completions");
    assert.equal(request.headers.authorization, "Bearer synthetic-key");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const { model } = JSON.parse(Buffer.concat(chunks).toString()) as { model: string };
    modelCalls.push(model);
    const reply = modelReplies.get(model);
    assert(reply, `Unexpected model ${model}`);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: await reply() }, finish_reason: "stop" }] }));
  })().catch(error => {
    modelErrors.push(error);
    response.statusCode = 500;
    response.end();
  });
});
modelServer.listen(0, "127.0.0.1");
await once(modelServer, "listening");
const modelAddress = modelServer.address();
assert(modelAddress && typeof modelAddress === "object");
const modelUrl = `http://127.0.0.1:${modelAddress.port}/v1`;
process.env.LLM_BASE_URL = modelUrl;
process.env.LLM_API_KEY = "synthetic-key";
process.env.ONEBOT_HTTP_URL = onebotUrl;
delete process.env.ONEBOT_TOKEN;
delete process.env.ONEBOT_HTTP_TOKEN;
const { localEgressRequestId } = await import("../server/utils/channel-adapter/onebot/egress-coordinator");
const { runProactiveTick } = await import("../server/utils/proactive");
const { runSocialProactiveContactTick } = await import("../server/utils/social-proactive-contact");

// Keep the social attempt key in one 30-minute window even at a clock boundary.
const wallClock = Date.now();
const tickTime = Math.floor(wallClock / 1_800_000) * 1_800_000 + 900_000;
mock.timers.enable({ apis: ["Date"], now: tickTime });
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const quietMinute = (clockMinutesCst(new Date()) + 600) % 1440;
const quiet = { quietStart: clock(quietMinute), quietEnd: clock((quietMinute + 1) % 1440) };
const gatewayCalls: string[] = [];
const unexpectedRequests: string[] = [];
let gatewayEnabled = false;
const realFetch = globalThis.fetch;
const testFetch = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === `${modelUrl}/chat/completions`) return realFetch(input, { ...init, redirect: "error" });
  if (gatewayEnabled && url.startsWith(`${onebotUrl}/`)) {
    const action = url.slice(onebotUrl.length + 1);
    gatewayCalls.push(action);
    const { group_id, user_id } = JSON.parse(String(init?.body));
    const data = action === "get_group_member_info" ? { group_id, user_id } : { message_id: 1 };
    return Response.json({ status: "ok", retcode: 0, data });
  }
  unexpectedRequests.push(url);
  return new Response(null, { status: 501 });
});

let nextRecipient = 16000;
async function seed(ownerId: string, name: string) {
  const recipient = String(nextRecipient++);
  const groupId = "17000";
  const model = `fixture-${name}`;
  modelReplies.set(model, () => `Synthetic ${name}.`);
  const character = await db.character.create({ data: {
    ownerId, name, basePrompt: "Synthetic persona", modelConfig: { chatModel: model, proactive: { enabled: true, ...quiet } },
  } });
  const characterId = character.id;
  const connection = await db.platformConnection.create({ data: { platform: "qq-onebot", displayName: name, status: "CONNECTED" } });
  const binding = await db.characterChannelBinding.create({ data: {
    connectionId: connection.id, characterId, routingKey: groupId, config: { groupChatMode: "all", ...quiet },
  } });
  const global = await db.memoryScope.create({ data: { characterId, scopeType: "CHARACTER_GLOBAL", scopeKey: `${characterId}:global` } });
  const identity = await db.externalIdentity.create({ data: { platform: "qq-onebot", platformUid: recipient, displayName: name, kind: "HUMAN" } });
  const friend = await db.memoryScope.create({ data: {
    characterId, scopeType: "EXTERNAL_IDENTITY", scopeKey: `${characterId}:friend`, externalIdentityId: identity.id,
    proactiveContactEnabled: true, relationshipStage: "FRIEND", relationshipStatus: "NORMAL",
  } });
  const conversation = (key: string, memoryScopeId: string) => db.conversation.create({ data: {
    characterId, memoryScopeId, channelBindingId: binding.id, externalConversationId: key,
  } });
  const privateConversation = await conversation(`c:${recipient}`, friend.id);
  const group = await conversation(`g:${groupId}`, global.id);
  const earlier = new Date(tickTime - 3_600_000);
  await db.groupMember.create({ data: { conversationId: group.id, characterId, platformUid: recipient, firstSpokeAt: earlier, lastSpokeAt: earlier } });
  const intentInput = { characterId, kind: "SHARE", goal: "Synthetic goal", confidence: 1, urgency: 1, origin: "memory", createdAt: earlier };
  const intent = await db.proactiveIntent.create({ data: { ...intentInput, dedupeKey: "chosen" } });
  await db.proactiveIntent.create({ data: { ...intentInput, confidence: 0, urgency: 0, dedupeKey: "spare" } });
  const requestId = localEgressRequestId("private", intent.id);
  return { ownerId, characterId, connectionId: connection.id, bindingId: binding.id, recipient, groupId, model, name,
    privateConversation, group, friend, intent, requestId };
}

type Fixture = Awaited<ReturnType<typeof seed>>;
type FakeEnvelope = Parameters<LocalEgressSimulation["transport"]["simulate"]>[0];
const fakeCalls: FakeEnvelope[] = [];
function simulationFor(fixture: Fixture, overrides: Partial<LocalEgressSimulation> = {}): LocalEgressSimulation {
  return {
    workerId: "fixture-worker",
    transport: { simulate: async envelope => { fakeCalls.push(envelope); return { status: "ACKNOWLEDGED_UNVERIFIED" }; } },
    verifyGroupMember: async (groupId, recipient) => groupId === fixture.groupId && recipient === fixture.recipient,
    ...overrides,
  };
}

async function privateTick(fixture: Fixture, options = simulationFor(fixture)) {
  const [result] = await runProactiveTick({ characterId: fixture.characterId, simulation: options });
  assert(result);
  return result;
}

async function socialTick(fixture: Fixture, options = simulationFor(fixture)) {
  const [result] = await runSocialProactiveContactTick({ characterId: fixture.characterId, simulation: options });
  assert(result);
  return result;
}

const why = (result: { reason: string; detail?: string }) => result.detail ?? result.reason;
const request = (requestId: string) => db.onebotEgressRequest.findUniqueOrThrow({ where: { requestId } });
async function addRoleplay(fixture: Fixture, group: boolean) {
  const externalConversationId = group ? `g:${fixture.groupId}` : `c:${fixture.recipient}`;
  const session = await db.roleplaySession.create({ data: { ownerId: fixture.ownerId, title: "Synthetic session", personaSnapshot: {} } });
  await db.roleplayRoute.create({ data: { sessionId: session.id, externalConversationId, ownerId: fixture.ownerId,
    userId: fixture.ownerId, characterId: fixture.characterId, bindingId: fixture.bindingId } });
}

try {
  const owner = await db.user.create({ data: { username: randomUUID(), passwordHash: "fixture" } });
  const differentOwner = await db.user.create({ data: { username: randomUUID(), passwordHash: "fixture" } });
  const candidates = [await seed(owner.id, "private-a"), await seed(owner.id, "private-b")];
  // Read the tick's character order without reaching model generation for either fixture.
  const ownerRejected = await runProactiveTick({ simulation: simulationFor(candidates[0]!, { webOwnerId: differentOwner.id }) });
  const [blocked, later] = ownerRejected.flatMap(result => candidates.filter(candidate => candidate.characterId === result.characterId));
  assert(blocked && later);
  await prepareEgressRequest(db, { requestId: blocked.requestId, connectionId: blocked.connectionId, characterId: blocked.characterId,
    bindingId: blocked.bindingId, recipientPlatform: "qq-onebot", recipientId: blocked.recipient,
    source: "WEB_PROACTIVE_PRIVATE", content: "Conflicting stored request" });
  const conflictBefore = await request(blocked.requestId);
  const batch = await runProactiveTick({ simulation: simulationFor(later) });
  const conflictIndex = batch.findIndex(result => result.characterId === blocked.characterId);
  const laterIndex = batch.findIndex(result => result.characterId === later.characterId);
  assert(conflictIndex >= 0 && laterIndex > conflictIndex, "The batch continues to another character after the conflict");
  assert.equal(why(batch[conflictIndex]!), "simulated_egress:REQUEST_CONFLICT");
  assert.equal(why(batch[laterIndex]!), "simulated_egress:ACKNOWLEDGED_UNVERIFIED");
  assert.deepEqual(await request(blocked.requestId), conflictBefore);
  assert.deepEqual(fakeCalls.map(call => call.requestId), [later.requestId]);

  const first = await request(later.requestId);
  assert.equal(first.status, "ACKNOWLEDGED_UNVERIFIED");
  assert.equal(first.source, "PROACTIVE_PRIVATE");
  assert.equal(first.content, `Synthetic ${later.name}.`);
  assert.equal(first.recipientId, later.recipient);
  const callsBeforeRetry = modelCalls.length;
  modelReplies.set(later.model, () => "An alternate body for the same intent.");
  assert.equal(why(await privateTick(later)), "simulated_egress:EXISTING:ACKNOWLEDGED_UNVERIFIED");
  assert.equal(modelCalls.length, callsBeforeRetry);
  assert.deepEqual(await request(later.requestId), first);
  assert.equal(fakeCalls.length, 1);
  assert.equal(why(await socialTick(later)), "simulated_egress:BUSY", "Unverified private receipt retains the shared fence");

  const web = await seed(owner.id, "web");
  const wrongWeb = await privateTick(web, simulationFor(web, { webOwnerId: differentOwner.id }));
  assert.equal(wrongWeb.status, "skipped");
  assert.match(why(wrongWeb), /owner/i);
  assert.equal(await db.onebotEgressRequest.count({ where: { characterId: web.characterId } }), 0);
  assert.equal(fakeCalls.length, 1);
  assert.equal(why(await privateTick(web, simulationFor(web, { webOwnerId: owner.id }))), "simulated_egress:ACKNOWLEDGED_UNVERIFIED");
  assert.equal((await request(web.requestId)).source, "WEB_PROACTIVE_PRIVATE");

  const racing = await seed(owner.id, "race");
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const released = new Promise<void>(resolve => { release = resolve; });
  const outbound = socialTick(racing, simulationFor(racing, { transport: { simulate: async envelope => {
    fakeCalls.push(envelope);
    enter();
    await released;
    throw new Error("Synthetic lost gateway response");
  } } }));
  let raced!: Awaited<typeof outbound>;
  try {
    await Promise.race([entered, outbound.then(result => { throw new Error(`Social transport never entered: ${why(result)}`); })]);
    assert.equal(why(await privateTick(racing)), "simulated_egress:BUSY");
  } finally {
    release();
    raced = await outbound;
  }
  assert.equal(why(raced), "simulated_egress:UNKNOWN");
  const socialEnvelope = fakeCalls.at(-1)!;
  const socialRow = await request(socialEnvelope.requestId);
  assert.equal(socialRow.status, "UNKNOWN");
  assert.equal(socialRow.source, "SOCIAL_PROACTIVE_CONTACT");
  assert.equal(socialRow.recipientId, racing.recipient);
  assert.equal(socialRow.targetGroupId, racing.groupId);
  assert.equal(socialRow.content, "Synthetic race.");
  assert.deepEqual(Object.keys(socialEnvelope).sort(), ["content", "recipientId", "requestId", "source", "targetGroupId"]);
  const fakeCount = fakeCalls.length;
  modelReplies.set(racing.model, () => "An alternate social body.");
  assert.equal(why(await socialTick(racing)), "simulated_egress:EXISTING:UNKNOWN");
  assert.equal(why(await privateTick(racing)), "simulated_egress:BUSY", "UNKNOWN retains the shared fence");
  assert.deepEqual(await request(socialRow.requestId), socialRow);
  assert.equal(fakeCalls.length, fakeCount);

  const ambiguous = await seed(owner.id, "ambiguous");
  const transaction = db.$transaction;
  let lostCommitReplies = 0;
  db.$transaction = (async (...args: unknown[]) => {
    const value = await Reflect.apply(transaction, db, args);
    if (!lostCommitReplies && (await request(ambiguous.requestId)).status === "HANDOFF_POSSIBLE") {
      lostCommitReplies++;
      throw new Error("Synthetic lost local commit response");
    }
    return value;
  }) as typeof transaction;
  try {
    assert.equal(why(await privateTick(ambiguous)), "simulated_egress:COORDINATION_FAILED");
  } finally { db.$transaction = transaction; }
  assert.equal(lostCommitReplies, 1);
  assert.equal((await request(ambiguous.requestId)).status, "HANDOFF_POSSIBLE");
  assert.equal(why(await privateTick(ambiguous)), "simulated_egress:EXISTING:HANDOFF_POSSIBLE");
  assert.equal(fakeCalls.length, fakeCount);

  const revoked = await seed(owner.id, "revoked");
  modelReplies.set(revoked.model, async () => {
    await db.memoryScope.update({ where: { id: revoked.friend.id }, data: { proactiveContactEnabled: false } });
    return "Synthetic revoked text.";
  });
  assert.equal(why(await socialTick(revoked)), "target_not_verified");
  const member = await seed(owner.id, "member");
  let memberChecks = 0;
  assert.equal(why(await socialTick(member, simulationFor(member, { verifyGroupMember: async () => ++memberChecks === 1 }))), "target_not_verified");
  assert.equal(memberChecks, 2);
  const privateRoleplay = await seed(owner.id, "private-roleplay");
  modelReplies.set(privateRoleplay.model, async () => {
    await addRoleplay(privateRoleplay, false);
    return "Synthetic private roleplay text.";
  });
  assert.equal(why(await privateTick(privateRoleplay)), "roleplay_active");
  const groupRoleplay = await seed(owner.id, "group-roleplay");
  modelReplies.set(groupRoleplay.model, async () => {
    await addRoleplay(groupRoleplay, true);
    return "Synthetic group roleplay text.";
  });
  assert.equal(why(await socialTick(groupRoleplay)), "roleplay_active");
  assert.equal(await db.onebotEgressRequest.count({ where: { characterId: { in: [revoked, member, privateRoleplay, groupRoleplay].map(item => item.characterId) } } }), 0);
  assert.equal(fakeCalls.length, fakeCount);

  const competing = await seed(owner.id, "competing-content");
  let enterSecond!: () => void;
  let releaseSecond!: () => void;
  const secondEntered = new Promise<void>(resolve => { enterSecond = resolve; });
  const resumeSecond = new Promise<void>(resolve => { releaseSecond = resolve; });
  let generated = 0;
  modelReplies.set(competing.model, async () => {
    if (++generated === 1) {
      await secondEntered;
      return "First generated body.";
    }
    enterSecond();
    await resumeSecond;
    return "Different generated body.";
  });
  const firstSubmission = privateTick(competing);
  const competingSubmission = privateTick(competing);
  let firstResult: Awaited<typeof firstSubmission>;
  try { firstResult = await Promise.race([firstSubmission, competingSubmission]); }
  finally { enterSecond(); releaseSecond(); }
  const responses = await Promise.all([firstSubmission, competingSubmission]);
  assert.equal(why(firstResult), "simulated_egress:ACKNOWLEDGED_UNVERIFIED");
  assert.equal(generated, 2);
  assert(responses.some(result => why(result) === "simulated_egress:REQUEST_CONFLICT"));
  const competingRow = await request(competing.requestId);
  assert.equal(competingRow.content, "First generated body.");
  assert.equal(fakeCalls.filter(call => call.requestId === competing.requestId).length, 1);
  assert.equal(fakeCalls.length, fakeCount + 1);

  const guard = await seed(owner.id, "guard");
  const staleAttempt = await db.socialProactiveContactAttempt.create({ data: {
    scopeId: guard.friend.id, status: "SENDING", reason: "stale fixture", dedupeKey: "stale", attemptedAt: new Date(tickTime - 3_600_000),
  } });
  const modelCount = modelCalls.length;
  const rejectBoth = async () => {
    await assert.rejects(privateTick(guard), /SIMULATION_DATABASE_NOT_ISOLATED/);
    await assert.rejects(socialTick(guard), /SIMULATION_DATABASE_NOT_ISOLATED/);
  };
  const databaseMarker = process.env.YILING_EGRESS_TEST_DB!;
  delete process.env.YILING_EGRESS_TEST_DB;
  try { await rejectBoth(); }
  finally { process.env.YILING_EGRESS_TEST_DB = databaseMarker; }
  const ordinaryUrl = new URL(databaseUrl);
  ordinaryUrl.pathname = "/ordinary_db_fixture";
  process.env.DATABASE_URL = ordinaryUrl.toString();
  try { await rejectBoth(); }
  finally { process.env.DATABASE_URL = databaseUrl; }

  const otherUrl = new URL(databaseUrl);
  otherUrl.pathname = `/yiling_egress_test_${randomUUID().replaceAll("-", "")}`;
  process.env.DATABASE_URL = otherUrl.toString();
  process.env.YILING_EGRESS_TEST_DB = otherUrl.pathname.slice(1);
  const query = db.$queryRaw;
  let unexpectedSql = 0;
  db.$queryRaw = () => { unexpectedSql++; throw new Error("Queried a mismatched cached client"); };
  try { await rejectBoth(); }
  finally {
    db.$queryRaw = query;
    process.env.DATABASE_URL = databaseUrl;
    process.env.YILING_EGRESS_TEST_DB = databaseMarker;
  }
  assert.equal(unexpectedSql, 0);

  // Keep the authorized URL and client, but return the wrong database identity from the probe.
  const queryOnFixture = query.bind(db) as typeof query;
  db.$queryRaw = () => queryOnFixture`SELECT 'ordinary_db_fixture' AS name`;
  try { await rejectBoth(); }
  finally { db.$queryRaw = query; }

  const globals = globalThis as typeof globalThis & { __yilingPrisma?: typeof db };
  const cached = globals.__yilingPrisma;
  assert.equal(cached, db);
  let unbrandedAccess = 0;
  globals.__yilingPrisma = new Proxy(db, { get() {
    unbrandedAccess++;
    throw new Error("Accessed an unbranded cached Prisma client");
  } });
  try { await rejectBoth(); }
  finally { globals.__yilingPrisma = cached; }
  assert.equal(unbrandedAccess, 0);
  assert.equal((await db.socialProactiveContactAttempt.findUniqueOrThrow({ where: { id: staleAttempt.id } })).status, "SENDING");
  assert.equal(modelCalls.length, modelCount);
  assert.equal(fakeCalls.length, fakeCount + 1);
  assert.equal(await db.onebotEgressRequest.count({ where: { characterId: guard.characterId } }), 0);

  for (const requestId of [later.requestId, web.requestId, socialRow.requestId, ambiguous.requestId, competing.requestId]) {
    assert(await db.onebotEgressRecipientFence.findUnique({ where: { requestId } }), `Fence retained for ${requestId}`);
  }
  assert.equal(await db.proactiveIntent.count({ where: { status: "SENT" } }), 0);
  assert.equal(await db.socialProactiveContactAttempt.count({ where: { status: "SENT" } }), 0);
  assert.equal(await db.message.count({ where: { role: "ASSISTANT" } }), 0);
  assert.deepEqual(gatewayCalls, []);
  assert.deepEqual(unexpectedRequests, []);

  const legacy = await seed(owner.id, "legacy");
  gatewayEnabled = true;
  const [legacyPrivate] = await runProactiveTick({ characterId: legacy.characterId });
  const [legacySocial] = await runSocialProactiveContactTick({ characterId: legacy.characterId });
  assert.equal(legacyPrivate?.status, "sent", `Private dispatch: ${JSON.stringify(legacyPrivate)}`);
  assert.equal(legacySocial?.status, "sent", `Social dispatch: ${JSON.stringify(legacySocial)}`);
  assert.deepEqual(gatewayCalls, ["send_private_msg", "get_group_member_info", "get_group_member_info", "send_group_msg"]);
  assert.equal((await db.proactiveIntent.findUniqueOrThrow({ where: { id: legacy.intent.id } })).status, "SENT");
  assert.equal(await db.socialProactiveContactAttempt.count({ where: { scopeId: legacy.friend.id, status: "SENT" } }), 1);
  for (const conversationId of [legacy.privateConversation.id, legacy.group.id]) {
    assert.equal(await db.message.count({ where: { conversationId, role: "ASSISTANT" } }), 1);
  }
  assert.equal(await db.onebotEgressRequest.count({ where: { characterId: legacy.characterId } }), 0);
  gatewayEnabled = false;

  const mutable = await seed(owner.id, "mutable-options");
  let mutableChecks = 0;
  const mutableOptions: { characterId: string; simulation?: LocalEgressSimulation } = {
    characterId: mutable.characterId,
    simulation: simulationFor(mutable, { verifyGroupMember: async () => { mutableChecks++; return true; } }),
  };
  modelReplies.set(mutable.model, () => {
    mutableOptions.simulation = undefined;
    return "Synthetic options mutation.";
  });
  const [mutableResult] = await runSocialProactiveContactTick(mutableOptions);
  assert.equal(why(mutableResult!), "simulated_egress:ACKNOWLEDGED_UNVERIFIED");
  assert.equal(mutableChecks, 2);

  await db.memoryScope.updateMany({ where: { scopeType: "EXTERNAL_IDENTITY" }, data: { proactiveContactEnabled: false } });
  const socialCandidates = [await seed(owner.id, "member-check-a"), await seed(owner.id, "member-check-b")];
  const verifiedRecipients: string[] = [];
  const results = await runSocialProactiveContactTick({ simulation: simulationFor(socialCandidates[0]!, {
    verifyGroupMember: async (_groupId, recipient) => {
      verifiedRecipients.push(recipient);
      if (verifiedRecipients.length === 2) throw new Error("Synthetic final check rejection");
      return true;
    },
  }) });
  // The business query does not order characters. Reject the final verification of the first eligible fixture.
  const rejected = socialCandidates.find(candidate => candidate.recipient === verifiedRecipients[0]);
  const next = socialCandidates.find(candidate => candidate.recipient !== verifiedRecipients[0]);
  assert(rejected && next);
  const rejectedIndex = results.findIndex(result => result.characterId === rejected.characterId);
  const nextIndex = results.findIndex(result => result.characterId === next.characterId);
  assert(rejectedIndex >= 0 && nextIndex > rejectedIndex, "The tick continues after a rejected member check");
  assert.equal(why(results[rejectedIndex]!), "target_not_verified");
  assert.equal(why(results[nextIndex]!), "simulated_egress:ACKNOWLEDGED_UNVERIFIED");
  assert.deepEqual(verifiedRecipients, [rejected.recipient, rejected.recipient, next.recipient, next.recipient]);
  assert.equal(await db.socialProactiveContactAttempt.count({ where: { scopeId: rejected.friend.id, status: "SKIPPED", reason: "target_not_verified" } }), 1);
  assert.equal(await db.onebotEgressRequest.count({ where: { characterId: rejected.characterId } }), 0);
  assert.deepEqual(unexpectedRequests, []);
  assert.deepEqual(modelErrors, []);
  console.log("Egress business seams: isolated guard, ordinary/Web/social sources, conflict and continuation, immutable re-entry, cross-path fencing, ambiguous commit, authorization rechecks, and legacy dispatch passed.");
} finally {
  testFetch.mock.restore();
  mock.timers.reset();
  const serverClosed = once(modelServer, "close");
  modelServer.close();
  modelServer.closeAllConnections();
  await Promise.all([db.$disconnect(), serverClosed]);
}
