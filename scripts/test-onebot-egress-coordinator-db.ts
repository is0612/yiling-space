import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createLocalEgressCoordinator, simulateLocalEgress } from "../server/utils/channel-adapter/onebot/egress-coordinator";
import type { EgressRequestInput } from "../server/utils/channel-adapter/onebot/egress-ledger";
import { egressFixture, egressTestClient } from "./lib/egress-ledger-test";

const db = egressTestClient();
const coordinator = createLocalEgressCoordinator(db);
const childMode = process.argv[2];
if (childMode === "claim" || childMode === "crash-before" || childMode === "crash-after" || childMode === "reconcile") {
  try {
    const input = JSON.parse(process.argv[3]!) as EgressRequestInput;
    if (childMode === "reconcile") {
      console.log((await coordinator.reconcile(input.requestId))?.status);
    } else {
      const worker = createLocalEgressCoordinator(db, childMode === "claim" ? 30_000 : 1000);
      const result = await worker.claim(input, `child:${process.pid}`);
      if (childMode !== "claim") {
        assert(result.status === "CLAIMED");
        if (childMode === "crash-after") assert(await worker.mark(result.claim));
        process.exit(23);
      }
      console.log(result.status);
    }
  } finally { await db.$disconnect(); }
} else {
  const second = egressTestClient();
  const competitor = createLocalEgressCoordinator(second);
  try {
    const owner = await db.user.create({ data: { username: randomUUID(), passwordHash: "fixture" } });
    const character = await db.character.create({ data: { ownerId: owner.id, name: "Egress fixture", basePrompt: "fixture" } });
    const connection = await db.platformConnection.create({ data: { platform: "qq-onebot", displayName: "Egress fixture", status: "CONNECTED" } });
    const binding = await db.characterChannelBinding.create({ data: { connectionId: connection.id, characterId: character.id } });
    const fixture = (recipientId = "12345") => ({ ...egressFixture(), connectionId: connection.id, characterId: character.id, bindingId: binding.id, recipientId });
    const social = (recipientId?: string): EgressRequestInput => ({ ...fixture(recipientId), source: "SOCIAL_PROACTIVE_CONTACT", targetGroupId: "23456" });
    function child(input: EgressRequestInput, mode = "claim", exitCode = 0) {
      return new Promise<string>((resolve, reject) => {
        const proc = spawn(process.execPath, ["--import", "tsx", "scripts/test-onebot-egress-coordinator-db.ts", mode, JSON.stringify(input)], { stdio: ["ignore", "pipe", "inherit"] });
        let output = "";
        proc.stdout.on("data", chunk => { output += chunk; });
        proc.once("error", reject);
        proc.once("close", code => code === exitCode ? resolve(output.trim()) : reject(new Error(`Worker exit ${code}`)));
      });
    }
    assert.deepEqual((await Promise.all([child(fixture()), child(social())])).sort(), ["BUSY", "CLAIMED"]);
    const privateRequest = fixture("12346");
    const held = await coordinator.claim(privateRequest, "worker");
    assert(held.status === "CLAIMED");
    assert.equal((await competitor.claim(privateRequest, "duplicate")).status, "EXISTING");
    await assert.rejects(competitor.claim({ ...privateRequest, content: "other" }, "duplicate"), /different snapshot/);
    assert.equal((await competitor.claim(social("12346"), "other")).status, "BUSY");
    await db.characterChannelBinding.update({ where: { id: binding.id }, data: { config: { fixture: true } } });
    assert.equal(await coordinator.mark(held.claim), null);
    assert.equal((await coordinator.reconcile(privateRequest.requestId))?.status, "CANCELLED");
    const newOwner = await db.user.create({ data: { username: randomUUID(), passwordHash: "fixture" } });
    const ownershipCases = [
      () => db.character.update({ where: { id: character.id }, data: { ownerId: newOwner.id } }),
      () => db.platformConnection.update({ where: { id: connection.id }, data: { platformAccountKey: "fixture-change" } }),
    ];
    for (const [index, change] of ownershipCases.entries()) {
      const attempt = await coordinator.claim(fixture(`1240${index}`), "worker");
      assert(attempt.status === "CLAIMED");
      await change();
      assert.equal(await coordinator.mark(attempt.claim), null);
      assert.equal((await coordinator.reconcile(attempt.claim.requestId))?.status, "CANCELLED");
    }
    const otherConnection = await db.platformConnection.create({ data: { platform: "qq-onebot", displayName: "Other fixture", status: "CONNECTED" } });
    const otherBinding = await db.characterChannelBinding.create({ data: { connectionId: otherConnection.id, characterId: character.id } });
    assert.equal((await competitor.claim({ ...fixture(), connectionId: otherConnection.id, bindingId: otherBinding.id }, "other")).status, "CLAIMED");

    const web = { ...fixture("12403"), source: "WEB_PROACTIVE_PRIVATE" as const };
    assert.equal((await coordinator.claim(web, "web", owner.id)).status, "OWNERSHIP_CHANGED");
    const webAllowed = { ...web, requestId: randomUUID() };
    assert.equal(await simulateLocalEgress(coordinator, { simulate: async () => ({ status: "ACKNOWLEDGED_UNVERIFIED" }) }, webAllowed, "web", newOwner.id), "ACKNOWLEDGED_UNVERIFIED");
    assert.equal((await competitor.claim(social("12403"), "blocked-by-unverified")).status, "BUSY");

    const uncertainCommit = fixture("12404");
    let submissions = 0;
    const fake = { simulate: async () => { submissions++; return { status: "ACKNOWLEDGED_UNVERIFIED" as const }; } };
    await assert.rejects(simulateLocalEgress({ ...coordinator, mark: async claim => {
      assert(await coordinator.mark(claim));
      throw new Error("local commit reply lost");
    } }, fake, uncertainCommit, "worker"), /local commit reply lost/);
    assert.equal(await simulateLocalEgress(competitor, fake, uncertainCommit, "replacement"), "EXISTING");
    assert.equal(submissions, 0);
    assert.equal((await competitor.reconcile(uncertainCommit.requestId))?.status, "HANDOFF_POSSIBLE");

    const cancellable = fixture("12405");
    const [claimed, cancelled] = await Promise.all([coordinator.claim(cancellable, "worker"), competitor.cancel(cancellable.requestId)]);
    if (claimed.status === "CLAIMED" && cancelled) assert.equal(await coordinator.mark(claimed.claim), null);
    assert(cancelled || await competitor.cancel(cancellable.requestId));
    assert.equal((await coordinator.reconcile(cancellable.requestId))?.status, "CANCELLED");

    const shortLease = createLocalEgressCoordinator(db, 1000);
    const expired = fixture("12406");
    const interrupted = await shortLease.claim(expired, "interrupted");
    assert(interrupted.status === "CLAIMED");
    await delay(1100);
    assert.equal((await competitor.reconcile(expired.requestId))?.status, "PREPARED");
    const recovered = await competitor.claim(expired, "replacement");
    assert(recovered.status === "CLAIMED");
    assert.notEqual(interrupted.claim.leaseToken, recovered.claim.leaseToken);
    assert.equal(await coordinator.mark(interrupted.claim), null);
    assert.equal(await coordinator.record(interrupted.claim, { status: "UNKNOWN", error: "TRANSPORT_ERROR" }), false);
    assert(await competitor.cancel(expired.requestId));

    const postMark = fixture("12407");
    const interruptedAfterMark = await shortLease.claim(postMark, "crashed");
    assert(interruptedAfterMark.status === "CLAIMED");
    assert(await shortLease.mark(interruptedAfterMark.claim));
    await delay(1100);
    assert.equal((await competitor.reconcile(postMark.requestId))?.status, "UNKNOWN");
    assert.equal(await coordinator.record(interruptedAfterMark.claim, { status: "ACKNOWLEDGED_UNVERIFIED" }), false);
    assert.equal((await competitor.claim(social("12407"), "blocked-after-crash")).status, "BUSY");

    const lostBeforeMark = fixture("12408");
    const lostAfterMark = fixture("12409");
    await Promise.all([child(lostBeforeMark, "crash-before", 23), child(lostAfterMark, "crash-after", 23)]);
    await delay(1100);
    assert.deepEqual(await Promise.all([child(lostBeforeMark, "reconcile"), child(lostAfterMark, "reconcile")]), ["PREPARED", "UNKNOWN"]);
    assert.equal(await child(lostAfterMark, "reconcile"), "UNKNOWN");

    const claimVsFreeze = fixture("12410");
    const operationId = randomUUID();
    const [freezeRace] = await Promise.all([
      competitor.claim({ ...claimVsFreeze, connectionId: otherConnection.id, bindingId: otherBinding.id }, "racing"),
      coordinator.freeze(operationId, "connection", otherConnection.id),
    ]);
    if (freezeRace.status === "CLAIMED") assert.equal(await competitor.mark(freezeRace.claim), null);
    else assert.equal(freezeRace.status, "FROZEN");

    const late = fixture("12347");
    let entered!: () => void, respond!: () => void;
    const pending = new Promise<void>(resolve => { entered = resolve; });
    const wake = new Promise<void>(resolve => { respond = resolve; });
    let calls = 0;
    const delivered = simulateLocalEgress(coordinator, { simulate: async () => {
      calls++; entered(); await wake; throw new Error("mock response lost");
    } }, late, "simulator");
    await Promise.race([pending, delivered.then(() => { throw new Error("FakeTransport was never entered"); })]);
    try {
      assert.equal((await competitor.claim(social("12347"), "other")).status, "BUSY");
      const independent = fixture("12348");
      assert.equal((await competitor.claim(independent, "other")).status, "CLAIMED");
      const old = fixture("12349");
      const oldClaim = await coordinator.claim(old, "old");
      assert(oldClaim.status === "CLAIMED");
      const operation = randomUUID();
      const freeze = await competitor.freeze(operation, "character", character.id);
      assert.deepEqual(await coordinator.freeze(operation, "character", character.id), freeze);
      assert.equal((await coordinator.claim(fixture("12350"), "blocked")).status, "FROZEN");
      assert.equal(await coordinator.mark(oldClaim.claim), null);
      assert.equal((await competitor.reconcile(old.requestId))?.status, "CANCELLED");
    } finally { respond(); await delivered; }
    assert.equal(await delivered, "UNKNOWN");
    assert.equal(calls, 1);
    const frozenEvidence = await competitor.readFreeze((await db.onebotEgressFreeze.findUniqueOrThrow({ where: {
      scope_scopeId: { scope: "character", scopeId: character.id },
    } })).operationId);
    assert(frozenEvidence?.requests.some(row => row.requestId === late.requestId && row.status === "UNKNOWN" && row.handoffMarkedAt));
    assert.equal((await competitor.reconcile(late.requestId))?.status, "UNKNOWN");
    await assert.rejects(db.onebotEgressRecipientFence.delete({ where: { requestId: late.requestId } }), /cannot be changed or released/);
    console.log("Egress coordinator: cross-process cross-path fence, separate recipients, duplicate/conflict, ownership, freeze, lost response and retained UNKNOWN passed.");
  } finally { await Promise.all([db.$disconnect(), second.$disconnect()]); }
}
