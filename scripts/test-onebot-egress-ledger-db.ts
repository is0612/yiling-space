import assert from "node:assert/strict";
import { cancelEgressRequest, claimEgressRequest, EgressRequestConflict, markEgressHandoffPossible, markExpiredEgressHandoffUnknown, prepareEgressRequest, reclaimExpiredEgressRequest, recordEgressOutcome } from "../server/utils/channel-adapter/onebot/egress-ledger";
import { egressFixture, egressTestClient } from "./lib/egress-ledger-test";

const db = egressTestClient();
try {
  const request = egressFixture();
  const id = request.requestId;
  const original = await prepareEgressRequest(db, request);
  assert.equal(original.status, "PREPARED");
  assert.equal(original.content, request.content);
  assert.equal((await prepareEgressRequest(db, request)).id, original.id);
  await assert.rejects(prepareEgressRequest(db, { ...request, recipientId: "67890" }), EgressRequestConflict);
  await assert.rejects(db.onebotEgressRequest.create({ data: { ...request, payloadHash: original.payloadHash } }), /Unique constraint/i);
  await assert.rejects(db.onebotEgressRequest.update({ where: { requestId: id }, data: { content: "mutated" } }), /immutable egress request snapshot/i);
  const claim = await claimEgressRequest(db, id, "owner", 30_000);
  assert(claim);
  assert.equal((await prepareEgressRequest(db, request)).leaseToken, claim.leaseToken);
  assert.equal(await claimEgressRequest(db, id, "owner", 30_000), null);
  assert.equal(await reclaimExpiredEgressRequest(db, id), false);
  assert.equal(await markEgressHandoffPossible(db, { ...claim, workerId: "other" }), false);
  assert.equal(await recordEgressOutcome(db, claim, { status: "UNKNOWN", error: "TRANSPORT_ERROR" }), false);
  const expired = await prepareEgressRequest(db, egressFixture());
  // Install an already-expired claim using the database clock, without a wall-clock sleep.
  assert.equal(await db.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'CLAIMED', "workerId" = ${claim.workerId},
      "leaseToken" = gen_random_uuid(), "leaseExpiresAt" = clock_timestamp() - interval '1 second'
    WHERE "requestId" = ${expired.requestId}::uuid`, 1);
  const expiredClaim = await db.onebotEgressRequest.findUniqueOrThrow({ where: { id: expired.id } });
  assert(expiredClaim.leaseToken);
  assert.equal(await markEgressHandoffPossible(db, { ...claim, requestId: expired.requestId, leaseToken: expiredClaim.leaseToken }), false);
  await assert.rejects(db.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'HANDOFF_POSSIBLE', "handoffMarkedAt" = "leaseExpiresAt" - interval '1 second'
    WHERE "requestId" = ${expired.requestId}::uuid`, /egress handoff lease expired/i);
  assert.equal((await db.onebotEgressRequest.findUniqueOrThrow({ where: { id: expired.id } })).handoffMarkedAt, null);
  await assert.rejects(db.onebotEgressRequest.update({ where: { id: expired.id }, data: {
    status: "HANDOFF_POSSIBLE", handoffMarkedAt: new Date(0),
  } }), /egress handoff lease expired/i);

  const direct = await prepareEgressRequest(db, egressFixture());
  assert(await claimEgressRequest(db, direct.requestId, "sql-owner", 30_000));
  const [stamp] = await db.$queryRaw<{ trusted: boolean }[]>`
    UPDATE "onebot_egress_requests" SET "status" = 'HANDOFF_POSSIBLE', "handoffMarkedAt" = TIMESTAMPTZ 'epoch'
    WHERE "requestId" = ${direct.requestId}::uuid
    RETURNING "handoffMarkedAt" >= statement_timestamp() AND "handoffMarkedAt" < "leaseExpiresAt" AS trusted`;
  assert.equal(stamp?.trusted, true, "The trigger must replace the caller timestamp with database time");
  await assert.rejects(db.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'PREPARED', "handoffMarkedAt" = NULL,
      "workerId" = NULL, "leaseToken" = NULL, "leaseExpiresAt" = NULL
    WHERE "requestId" = ${direct.requestId}::uuid`, /invalid egress request transition/i);

  assert.equal(await markEgressHandoffPossible(db, claim), true);
  assert.equal(await markEgressHandoffPossible(db, claim), false);
  assert.equal(await cancelEgressRequest(db, id), false);
  assert.equal(await reclaimExpiredEgressRequest(db, id), false);
  await assert.rejects(db.onebotEgressRequest.update({ where: { requestId: id }, data: { status: "PREPARED", handoffMarkedAt: null, workerId: null, leaseToken: null, leaseExpiresAt: null } }), /invalid egress request transition/i);
  assert.equal(await recordEgressOutcome(db, claim, { status: "ACKNOWLEDGED_UNVERIFIED", gatewayMessageId: "-123" }), true);
  assert.equal(await recordEgressOutcome(db, claim, { status: "ACKNOWLEDGED_UNVERIFIED", gatewayMessageId: "-123" }), false);
  const acknowledged = await prepareEgressRequest(db, request);
  assert.equal(acknowledged.status, "ACKNOWLEDGED_UNVERIFIED");
  assert.equal(acknowledged.gatewayMessageId, "-123");
  assert(acknowledged.gatewayAcknowledgedAt);
  assert(acknowledged.handoffMarkedAt);
  await assert.rejects(db.onebotEgressRequest.delete({ where: { requestId: id } }), /reservation cannot be deleted/i);
  // Roll back even if a trigger regresses and lets TRUNCATE through.
  await assert.rejects(db.$transaction(async tx => {
    await tx.$executeRaw`TRUNCATE TABLE "onebot_egress_requests"`;
    assert.fail("TRUNCATE unexpectedly removed request reservations");
  }), /reservations cannot be truncated/i);
  await assert.rejects(db.$transaction(async tx => {
    await tx.$executeRaw`TRUNCATE TABLE "onebot_egress_recipient_fences"`;
    assert.fail("TRUNCATE unexpectedly removed recipient fences");
  }), /reservations cannot be truncated/i);
  assert.equal((await prepareEgressRequest(db, request)).id, original.id);
  const cancelled = await prepareEgressRequest(db, egressFixture());
  assert.equal(await cancelEgressRequest(db, cancelled.requestId), true);
  assert.equal(await cancelEgressRequest(db, cancelled.requestId), false);
  assert.equal(await claimEgressRequest(db, cancelled.requestId, "owner", 30_000), null);
  const uncertain = await prepareEgressRequest(db, egressFixture());
  const uncertainClaim = await claimEgressRequest(db, uncertain.requestId, "owner", 30_000);
  assert(uncertainClaim);
  assert(await markEgressHandoffPossible(db, uncertainClaim));
  assert(await recordEgressOutcome(db, uncertainClaim, { status: "UNKNOWN", error: "TRANSPORT_ERROR" }));
  assert.equal(await markExpiredEgressHandoffUnknown(db, uncertain.requestId), false);
  assert.equal(await claimEgressRequest(db, uncertain.requestId, "owner", 30_000), null);
  assert.equal(await cancelEgressRequest(db, uncertain.requestId), false);
  assert.equal(await recordEgressOutcome(db, uncertainClaim, { status: "ACKNOWLEDGED_UNVERIFIED" }), false);
  console.log("Egress DB: uniqueness, immutable snapshot, fencing and terminal transition guards passed.");
} finally { await db.$disconnect(); }
