import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "../../../../src/generated/prisma/client";
import { egressTestDatabaseUrl } from "../../egress-test-database";
import { getPrisma, usesPrismaUrl } from "../../prisma";
import { parseBindingRoutingKeys } from "./configure";
import { cancelEgressRequest, claimEgressRequest, EgressRequestConflict, markEgressHandoffPossible, markExpiredEgressHandoffUnknown, prepareEgressRequest, reclaimExpiredEgressRequest, recordEgressOutcome, snapshotEgressRequest, type EgressClaim, type EgressOutcome, type EgressRequestInput } from "./egress-ledger";

type Tx = Prisma.TransactionClient;
type Snapshot = ReturnType<typeof snapshotEgressRequest>;
type Scope = "connection" | "binding" | "character";
type ClaimResult = { status: "CLAIMED"; claim: EgressClaim } | { status: "BUSY" | "FROZEN" | "OWNERSHIP_CHANGED" | "EXISTING" };
const leaseMs = 30_000;

// Deterministic UUIDv8 from a domain-separated business attempt, independent of routing.
export function localEgressRequestId(domain: "private" | "social", ...attempt: string[]) {
  const hex = createHash("sha256").update(JSON.stringify(["onebot-local-egress", 1, domain, ...attempt])).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function underGate<T>(db: PrismaClient, run: (tx: Tx) => Promise<T>) {
  return db.$transaction(async tx => {
    const gate = await tx.$queryRaw<{ id: number }[]>`SELECT "id" FROM "onebot_egress_gate" WHERE "id" = 1 FOR UPDATE`;
    if (gate.length !== 1) throw new Error("Missing fixed OneBot egress gate");
    return run(tx);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

function keyOf(row: { connectionId: string; recipientPlatform: string; recipientId: string }) {
  return { connectionId: row.connectionId, recipientPlatform: row.recipientPlatform, recipientId: row.recipientId };
}

function freezeScopes(row: Pick<Snapshot, "connectionId" | "bindingId" | "characterId">) {
  return [{ scope: "connection", scopeId: row.connectionId }, { scope: "character", scopeId: row.characterId },
    ...(row.bindingId ? [{ scope: "binding", scopeId: row.bindingId }] : [])];
}

async function frozen(tx: Tx, row: Pick<Snapshot, "connectionId" | "bindingId" | "characterId">) {
  return Boolean(await tx.onebotEgressFreeze.findFirst({ where: { OR: freezeScopes(row) }, select: { operationId: true } }));
}

async function lockFence(tx: Tx, key: ReturnType<typeof keyOf>) {
  await tx.$queryRaw`SELECT "requestId" FROM "onebot_egress_recipient_fences" WHERE "connectionId" = ${key.connectionId}::uuid
    AND "recipientPlatform" = ${key.recipientPlatform} AND "recipientId" = ${key.recipientId} FOR UPDATE`;
  return tx.onebotEgressRecipientFence.findUnique({ where: { connectionId_recipientPlatform_recipientId: key } });
}

async function lockRequest(tx: Tx, requestId: string) {
  await tx.$queryRaw`SELECT "id" FROM "onebot_egress_requests" WHERE "requestId" = ${requestId}::uuid FOR UPDATE`;
  return tx.onebotEgressRequest.findUnique({ where: { requestId } });
}

type OwnershipInput = Pick<Snapshot, "bindingId" | "characterId" | "connectionId" | "targetGroupId">;

async function ownership(tx: Tx, row: OwnershipInput, expectedOwnerId?: string) {
  if (!row.bindingId) return null;
  // Fixed business lock order: character, binding, connection. Compare revisions
  // without returning credentials to the caller or storing them in the ledger.
  const [character] = await tx.$queryRaw<{ ownerId: string; revision: string }[]>`
    SELECT "ownerId", md5(jsonb_build_array("ownerId", "status", "modelConfig")::text) AS revision
    FROM "characters" WHERE "id" = ${row.characterId}::uuid AND "status" = 'ACTIVE' FOR SHARE`;
  if (!character || (expectedOwnerId && expectedOwnerId !== character.ownerId)) return null;
  const [binding] = await tx.$queryRaw<{ revision: string; routingKey: string | null }[]>`
    SELECT "routingKey", md5(jsonb_build_array("routingKey", "config")::text) AS revision
    FROM "character_channel_bindings" WHERE "id" = ${row.bindingId}::uuid AND "status" = 'ACTIVE'
      AND "characterId" = ${row.characterId}::uuid AND "connectionId" = ${row.connectionId}::uuid FOR SHARE`;
  if (!binding) return null;
  const groups = parseBindingRoutingKeys(binding.routingKey);
  if (row.targetGroupId && groups.length && !groups.includes("*") && !groups.includes(row.targetGroupId)) return null;
  const [connection] = await tx.$queryRaw<{ revision: string }[]>`
    SELECT md5(jsonb_build_array("platformAccountKey", "status", "metadata", "credentialsCiphertext", "credentialKeyId")::text) AS revision
    FROM "platform_connections" WHERE "id" = ${row.connectionId}::uuid AND "platform" = 'qq-onebot' AND "status" = 'CONNECTED' FOR SHARE`;
  return connection ? `${character.revision}:${binding.revision}:${connection.revision}` : null;
}

async function releaseUnmarked(tx: Tx, requestId: string, leaseToken: string) {
  await tx.onebotEgressRecipientFence.deleteMany({ where: { requestId, leaseToken } });
}

export function createLocalEgressCoordinator(db: PrismaClient, claimLeaseMs = leaseMs) {
  return {
    claim(input: EgressRequestInput, workerId: string, expectedOwnerId?: string, options?: { newOnly: true }): Promise<ClaimResult> {
      const snapshot = snapshotEgressRequest(input);
      if (snapshot.source === "WEB_PROACTIVE_PRIVATE" && !expectedOwnerId) return Promise.resolve({ status: "OWNERSHIP_CHANGED" });
      return underGate(db, async tx => {
        const existing = await tx.onebotEgressRequest.findUnique({ where: { requestId: snapshot.requestId } });
        if (existing && existing.payloadHash !== snapshot.payloadHash) throw new EgressRequestConflict();
        if (existing && options?.newOnly) return { status: "EXISTING" };
        if (await frozen(tx, snapshot)) return { status: "FROZEN" };
        const fence = await lockFence(tx, keyOf(snapshot));
        if (fence) return { status: fence.requestId === snapshot.requestId ? "EXISTING" : "BUSY" };
        if (existing && existing.status !== "PREPARED") return { status: "EXISTING" };
        const row = await prepareEgressRequest(tx, snapshot);
        const revision = await ownership(tx, snapshot, expectedOwnerId);
        if (!revision) {
          await cancelEgressRequest(tx, row.requestId);
          return { status: "OWNERSHIP_CHANGED" };
        }
        const claim = await claimEgressRequest(tx, row.requestId, workerId, claimLeaseMs);
        if (!claim) return { status: "EXISTING" };
        const current = await tx.onebotEgressRequest.findUniqueOrThrow({ where: { requestId: row.requestId } });
        await tx.onebotEgressRecipientFence.create({ data: { ...keyOf(row), requestId: row.requestId,
          leaseToken: claim.leaseToken, ownershipRevision: revision, leaseExpiresAt: current.leaseExpiresAt! } });
        return { status: "CLAIMED", claim };
      });
    },

    mark(claim: EgressClaim) {
      return underGate(db, async tx => {
        const snapshot = await tx.onebotEgressRequest.findUnique({ where: { requestId: claim.requestId } });
        if (!snapshot) return null;
        const scopeBusy = await frozen(tx, snapshot);
        if (scopeBusy) return null;
        const fence = await lockFence(tx, keyOf(snapshot));
        if (fence?.requestId !== claim.requestId || fence.leaseToken !== claim.leaseToken) return null;
        const row = await lockRequest(tx, claim.requestId);
        if (row?.status !== "CLAIMED" || row.workerId !== claim.workerId || row.leaseToken !== claim.leaseToken) return null;
        if (await ownership(tx, row) !== fence.ownershipRevision) {
          if (await cancelEgressRequest(tx, row.requestId)) await releaseUnmarked(tx, row.requestId, fence.leaseToken);
          return null;
        }
        const [lease] = await tx.$queryRaw<{ live: boolean }[]>`
          SELECT "leaseExpiresAt" > clock_timestamp() AS live FROM "onebot_egress_requests" WHERE "id" = ${row.id}::uuid`;
        if (!lease?.live || !await markEgressHandoffPossible(tx, claim)) return null;
        return { requestId: row.requestId, source: row.source, recipientId: row.recipientId, targetGroupId: row.targetGroupId, content: row.content };
      });
    },

    record(claim: EgressClaim, outcome: EgressOutcome) {
      return underGate(db, async tx => {
        const row = await tx.onebotEgressRequest.findUnique({ where: { requestId: claim.requestId } });
        if (!row) return false;
        const fence = await lockFence(tx, keyOf(row));
        if (fence?.requestId !== claim.requestId || fence.leaseToken !== claim.leaseToken) return false;
        // Both marked outcomes retain the fence: a protocol receipt is unverified.
        return recordEgressOutcome(tx, claim, outcome);
      });
    },

    cancel(requestId: string) {
      return underGate(db, async tx => {
        const row = await tx.onebotEgressRequest.findUnique({ where: { requestId } });
        if (!row) return false;
        const fence = await lockFence(tx, keyOf(row));
        const cancelled = await cancelEgressRequest(tx, requestId);
        if (cancelled && fence?.requestId === requestId) await releaseUnmarked(tx, requestId, fence.leaseToken);
        return cancelled;
      });
    },

    freeze(operationId: string, scope: Scope, scopeId: string) {
      return underGate(db, async tx => {
        const prior = await tx.onebotEgressFreeze.findUnique({ where: { operationId } });
        if (prior) {
          if (prior.scope !== scope || prior.scopeId !== scopeId) throw new Error("Conflicting local egress freeze operation");
          return prior;
        }
        const competing = await tx.onebotEgressFreeze.findUnique({ where: { scope_scopeId: { scope, scopeId } } });
        if (competing) throw new Error("Local egress scope is already frozen");
        return tx.onebotEgressFreeze.create({ data: { operationId, scope, scopeId } });
      });
    },

    async readFreeze(operationId: string) {
      const freeze = await db.onebotEgressFreeze.findUnique({ where: { operationId } });
      if (!freeze) return null;
      const where = freeze.scope === "connection" ? { connectionId: freeze.scopeId }
        : freeze.scope === "binding" ? { bindingId: freeze.scopeId } : { characterId: freeze.scopeId };
      const requests = await db.onebotEgressRequest.findMany({ where, orderBy: { requestId: "asc" },
        select: { requestId: true, status: true, handoffMarkedAt: true } });
      return { freeze, requests };
    },

    reconcile(requestId: string) {
      return underGate(db, async tx => {
        const row = await tx.onebotEgressRequest.findUnique({ where: { requestId } });
        if (!row) return null;
        const scopeBusy = await frozen(tx, row);
        const fence = await lockFence(tx, keyOf(row));
        if (fence?.requestId === requestId) {
          if (row.status === "HANDOFF_POSSIBLE") await markExpiredEgressHandoffUnknown(tx, requestId);
          if (row.status === "PREPARED" || row.status === "CLAIMED") {
            const cleared = scopeBusy ? await cancelEgressRequest(tx, requestId) : await reclaimExpiredEgressRequest(tx, requestId);
            if (cleared) await releaseUnmarked(tx, requestId, fence.leaseToken);
          }
        }
        return tx.onebotEgressRequest.findUniqueOrThrow({ where: { requestId }, select: { status: true, handoffMarkedAt: true } });
      });
    },
  };
}

export type LocalEgressCoordinator = ReturnType<typeof createLocalEgressCoordinator>;
type FakeEnvelope = NonNullable<Awaited<ReturnType<LocalEgressCoordinator["mark"]>>>;
export type FakeTransport = { simulate: (envelope: Readonly<FakeEnvelope>) => Promise<EgressOutcome> };

export type LocalEgressSimulation = { transport: FakeTransport; workerId: string; webOwnerId?: string; verifyGroupMember?: (groupId: string, recipientId: string) => Promise<boolean> };

type BusinessRequest = Omit<EgressRequestInput, "content">;

export async function beginBusinessEgressSimulation(simulation: LocalEgressSimulation) {
  const url = egressTestDatabaseUrl();
  const db = getPrisma();
  // Refuse a cached client from a different URL before executing any SQL on it.
  if (!usesPrismaUrl(db, url)) throw new Error("SIMULATION_DATABASE_NOT_ISOLATED");
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`.catch(() => []);
  if (rows[0]?.name !== url.pathname.slice(1)) throw new Error("SIMULATION_DATABASE_NOT_ISOLATED");

  const coordinator = createLocalEgressCoordinator(db);
  async function existing(request: BusinessRequest) {
    const row = await db.onebotEgressRequest.findUnique({ where: { requestId: request.requestId } });
    if (!row) return null;
    if (row.connectionId !== request.connectionId || row.bindingId !== (request.bindingId ?? null)
      || row.characterId !== request.characterId || row.recipientPlatform !== request.recipientPlatform
      || row.recipientId !== request.recipientId || row.targetGroupId !== (request.targetGroupId ?? null)
      || row.source !== request.source) throw new EgressRequestConflict();
    // Recovery can settle expired leases. This business key never calls transport again.
    const current = await coordinator.reconcile(request.requestId);
    return `EXISTING:${current?.status ?? row.status}`;
  }
  function failure(error: unknown) {
    return error instanceof EgressRequestConflict ? "REQUEST_CONFLICT" : "COORDINATION_FAILED";
  }
  return {
    inspect: (request: BusinessRequest) => existing(request).catch(failure),
    async submit(request: BusinessRequest, content: string) {
      try {
        const result = await simulateLocalEgress(coordinator, simulation.transport, { ...request, content },
          simulation.workerId, request.source === "WEB_PROACTIVE_PRIVATE" ? simulation.webOwnerId : undefined, { newOnly: true });
        return result === "EXISTING" ? await existing(request) ?? "UNRESOLVED" : result;
      } catch (error) {
        return failure(error);
      }
    },
  };
}

export type BusinessEgressSimulation = Awaited<ReturnType<typeof beginBusinessEgressSimulation>>;

/** No endpoint, credentials, or real sender enter this adapter. */
export async function simulateLocalEgress(coordinator: LocalEgressCoordinator, transport: FakeTransport, input: EgressRequestInput, workerId: string, expectedOwnerId?: string, options?: { newOnly: true }) {
  const result = await coordinator.claim(input, workerId, expectedOwnerId, options);
  if (result.status !== "CLAIMED") return result.status;
  // A thrown or ambiguous commit never invokes the transport. Recovery reads the ledger only.
  const envelope = await coordinator.mark(result.claim);
  if (!envelope) return "NOT_MARKED";
  let outcome: EgressOutcome;
  try { outcome = await transport.simulate(envelope); }
  catch { outcome = { status: "UNKNOWN", error: "TRANSPORT_ERROR" }; }
  return await coordinator.record(result.claim, outcome) ? outcome.status : "UNRESOLVED";
}
