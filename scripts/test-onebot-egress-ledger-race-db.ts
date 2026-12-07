import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { cancelEgressRequest, claimEgressRequest, EgressRequestConflict, markEgressHandoffPossible, markExpiredEgressHandoffUnknown, prepareEgressRequest, reclaimExpiredEgressRequest, type EgressClaim } from "../server/utils/channel-adapter/onebot/egress-ledger";
import { egressFixture, egressTestClient } from "./lib/egress-ledger-test";

async function child(mode: "claim" | "crash", id: string) {
  const db = egressTestClient();
  await db.$connect();
  const proceed = once(process, "message");
  process.send!("ready");
  await proceed;
  const claim = await claimEgressRequest(db, id, `process:${process.pid}`, mode === "crash" ? 1000 : 30_000);
  if (mode === "crash") {
    assert(claim);
    assert(await markEgressHandoffPossible(db, claim));
    // Exit without disconnect or recording any outcome.
    process.exit(23);
  }
  await db.$disconnect();
  process.send!(claim, () => process.disconnect());
}

async function runChildren(mode: "claim" | "crash", id: string, count: number) {
  const children = Array.from({ length: count }, () => fork(fileURLToPath(import.meta.url), [mode, id], {
    execArgv: ["--import", "tsx"], stdio: ["ignore", "inherit", "inherit", "ipc"],
  }));
  try {
    const exited = children.map(proc => once(proc, "exit"));
    const ready = children.map((proc, i) => Promise.race([once(proc, "message"), exited[i]!.then(() => { throw new Error("Worker exited before ready"); })]));
    for (const [message] of await Promise.all(ready)) assert.equal(message, "ready");
    const results = mode === "claim" ? children.map((proc, i) => Promise.race([
      once(proc, "message").then(([claim]) => claim as EgressClaim | null),
      exited[i]!.then(() => { throw new Error("Worker exited before claim response"); }),
    ])) : [];
    for (const proc of children) proc.send("go");
    const claims = await Promise.all(results);
    for (const [code, signal] of await Promise.all(exited)) {
      assert.equal(signal, null);
      assert.equal(code, mode === "crash" ? 23 : 0);
    }
    return claims;
  } finally {
    for (const proc of children) if (proc.exitCode === null && proc.signalCode === null) proc.kill();
  }
}

async function runRaces() {
  const a = egressTestClient(), b = egressTestClient();
  try {
    const request = egressFixture();
    const [left, right] = await Promise.all([prepareEgressRequest(a, request), prepareEgressRequest(b, request)]);
    assert.equal(left.id, right.id);
    assert.equal(await a.onebotEgressRequest.count({ where: { requestId: request.requestId } }), 1);
    const conflict = egressFixture();
    const results = await Promise.allSettled([prepareEgressRequest(a, conflict), prepareEgressRequest(b, { ...conflict, content: "other" })]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert(results.some(result => result.status === "rejected" && result.reason instanceof EgressRequestConflict));
    const claims = await Promise.all([claimEgressRequest(a, request.requestId, "a", 30_000), claimEgressRequest(b, request.requestId, "b", 30_000)]);
    assert.equal(claims.filter(Boolean).length, 1);
    const processRequest = await prepareEgressRequest(a, egressFixture());
    assert.equal((await runChildren("claim", processRequest.requestId, 3)).filter(Boolean).length, 1);

    const cancelRace = await prepareEgressRequest(a, egressFixture());
    const [, cancelled] = await Promise.all([claimEgressRequest(a, cancelRace.requestId, "a", 30_000), cancelEgressRequest(b, cancelRace.requestId)]);
    assert(cancelled);
    assert.equal((await a.onebotEgressRequest.findUniqueOrThrow({ where: { id: cancelRace.id } })).status, "CANCELLED");

    const race = await prepareEgressRequest(a, egressFixture());
    const claim = await claimEgressRequest(a, race.requestId, "a", 30_000);
    assert(claim);
    const [marked, revoked, duplicate] = await Promise.all([
      a.$executeRaw`UPDATE "onebot_egress_requests" SET "status" = 'HANDOFF_POSSIBLE'
        WHERE "requestId" = ${race.requestId}::uuid AND "status" = 'CLAIMED'
          AND "workerId" = ${claim.workerId} AND "leaseToken" = ${claim.leaseToken}::uuid`,
      b.$executeRaw`UPDATE "onebot_egress_requests" SET "status" = 'CANCELLED', "workerId" = NULL,
        "leaseToken" = NULL, "leaseExpiresAt" = NULL
        WHERE "requestId" = ${race.requestId}::uuid AND "status" = 'CLAIMED'`,
      claimEgressRequest(b, race.requestId, "b", 30_000),
    ]);
    assert.equal(marked + revoked, 1);
    const winner = await a.onebotEgressRequest.findUniqueOrThrow({ where: { id: race.id } });
    assert.equal(winner.status, marked === 1 ? "HANDOFF_POSSIBLE" : "CANCELLED");
    assert.equal(duplicate, null);

    const expired = await prepareEgressRequest(a, egressFixture());
    const old = await claimEgressRequest(a, expired.requestId, "same", 400);
    assert(old);
    let waiting!: Promise<boolean>;
    await a.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "onebot_egress_requests" WHERE "id" = ${expired.id}::uuid FOR UPDATE`;
      waiting = markEgressHandoffPossible(b, old);
      await delay(550);
    });
    assert.equal(await waiting, false);
    assert(await reclaimExpiredEgressRequest(b, expired.requestId));
    const renewed = await claimEgressRequest(b, expired.requestId, "same", 30_000);
    assert(renewed);
    assert.notEqual(renewed.leaseToken, old.leaseToken);
    assert.equal(await markEgressHandoffPossible(a, old), false);
    assert(await markEgressHandoffPossible(b, renewed));

    const crash = await prepareEgressRequest(a, egressFixture());
    await runChildren("crash", crash.requestId, 1);
    const markedRow = await a.onebotEgressRequest.findUniqueOrThrow({ where: { id: crash.id } });
    assert.equal(markedRow.status, "HANDOFF_POSSIBLE");
    assert(markedRow.handoffMarkedAt);
    assert.equal(await reclaimExpiredEgressRequest(b, crash.requestId), false);
    const deadline = Date.now() + 5000;
    while (!await markExpiredEgressHandoffUnknown(b, crash.requestId)) {
      assert(Date.now() < deadline, "Expired crashed handoff must become UNKNOWN");
      await delay(50);
    }
    assert.equal(await claimEgressRequest(a, crash.requestId, "recovery", 30_000), null);
    assert.equal(await markExpiredEgressHandoffUnknown(a, crash.requestId), false);

    const disconnected = await prepareEgressRequest(a, egressFixture());
    let pid!: number;
    let terminated!: Promise<boolean>;
    await assert.rejects(a.$transaction(async tx => {
      [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx.onebotEgressRequest.update({ where: { id: disconnected.id }, data: { status: "CANCELLED" } });
      terminated = b.$queryRaw<{ killed: boolean }[]>`SELECT pg_terminate_backend(${pid}::int) AS killed`.then(rows => rows[0]!.killed);
      assert(await terminated);
      await tx.$queryRaw`SELECT 1`;
    }));
    assert(terminated && await terminated);
    assert.equal((await prepareEgressRequest(a, { ...disconnected, recipientPlatform: "qq-onebot" })).status, "PREPARED");
    assert(await claimEgressRequest(a, disconnected.requestId, "reconnected", 30_000));
    console.log("Egress races: separate clients and processes, stale lease, handoff crash and database disconnect passed.");
  } finally { await Promise.all([a.$disconnect(), b.$disconnect()]); }
}

const [mode, requestId] = process.argv.slice(2);
if ((mode === "claim" || mode === "crash") && requestId) await child(mode, requestId);
else await runRaces();
