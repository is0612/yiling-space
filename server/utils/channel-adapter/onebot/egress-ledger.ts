import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../../../src/generated/prisma/client";
import type { OnebotEgressSource } from "../../../../src/generated/prisma/enums";

export type EgressRequestInput = {
  requestId: string;
  connectionId: string;
  bindingId?: string | null;
  characterId: string;
  recipientPlatform: "qq-onebot";
  recipientId: string;
  targetGroupId?: string | null;
  source: OnebotEgressSource;
  content: string;
};

export type EgressClaim = { requestId: string; workerId: string; leaseToken: string };
export type EgressOutcome =
  | { status: "ACKNOWLEDGED_UNVERIFIED"; gatewayMessageId?: string }
  | { status: "UNKNOWN"; error: "TRANSPORT_ERROR" | "RESPONSE_UNCONFIRMED" };

const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;
const qqIdPattern = /^[1-9]\d{0,19}$/u;

function uuid(value: string): string {
  if (!uuidPattern.test(value)) throw new TypeError("Invalid egress UUID");
  return value.toLowerCase();
}

export function snapshotEgressRequest(input: EgressRequestInput) {
  const { source, recipientPlatform, recipientId, content } = input;
  const targetGroupId = input.targetGroupId ?? null;
  if (recipientPlatform !== "qq-onebot" || !qqIdPattern.test(recipientId) ||
    !["PROACTIVE_PRIVATE", "SOCIAL_PROACTIVE_CONTACT", "WEB_PROACTIVE_PRIVATE"].includes(source) ||
    (source === "SOCIAL_PROACTIVE_CONTACT" ? !targetGroupId || !qqIdPattern.test(targetGroupId) : targetGroupId !== null) ||
    typeof content !== "string" || !content.trim() || !content.isWellFormed() || content.includes("\0") || Buffer.byteLength(content) > 65_536) {
    throw new TypeError("Invalid egress request snapshot");
  }
  const connectionId = uuid(input.connectionId);
  const bindingId = input.bindingId == null ? null : uuid(input.bindingId);
  const characterId = uuid(input.characterId);
  const payloadHash = createHash("sha256").update(JSON.stringify([
    1, connectionId, bindingId, characterId, recipientPlatform, recipientId, targetGroupId, source, content,
  ])).digest("hex");
  return { requestId: uuid(input.requestId), connectionId, bindingId, characterId, recipientPlatform, recipientId, targetGroupId, source, content, payloadHash };
}

export class EgressRequestConflict extends Error {
  constructor() { super("Egress request ID already belongs to a different snapshot"); this.name = "EgressRequestConflict"; }
}

type LedgerDb = PrismaClient | Prisma.TransactionClient;

function ledgerTransaction<T>(db: LedgerDb, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  return "$transaction" in db ? db.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }) : run(db);
}

export async function prepareEgressRequest(db: LedgerDb, input: EgressRequestInput) {
  const snapshot = snapshotEgressRequest(input);
  // ON CONFLICT DO NOTHING, then a fresh READ COMMITTED statement sees the winner.
  return ledgerTransaction(db, async tx => {
    await tx.onebotEgressRequest.createMany({ data: snapshot, skipDuplicates: true });
    const existing = await tx.onebotEgressRequest.findUniqueOrThrow({ where: { requestId: snapshot.requestId } });
    if (existing.payloadHash !== snapshot.payloadHash) throw new EgressRequestConflict();
    return existing;
  });
}

function updateLocked(db: LedgerDb, requestId: string, update: (tx: Prisma.TransactionClient) => Promise<number>) {
  return ledgerTransaction(db, async tx => {
    // Acquire the row before evaluating the database wall clock in the update.
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "onebot_egress_requests" WHERE "requestId" = ${uuid(requestId)}::uuid FOR UPDATE`;
    return rows.length === 1 && await update(tx) === 1;
  });
}

export async function claimEgressRequest(db: LedgerDb, requestId: string, workerId: string, leaseMs: number): Promise<EgressClaim | null> {
  if (!/^[\w.:-]{1,128}$/u.test(workerId) || !Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 300_000) throw new TypeError("Invalid egress lease");
  const leaseToken = randomUUID();
  const claimed = await updateLocked(db, requestId, tx => tx.$executeRaw`
    WITH timing AS (SELECT clock_timestamp() AS now)
    UPDATE "onebot_egress_requests" SET "status" = 'CLAIMED', "workerId" = ${workerId}, "leaseToken" = ${leaseToken}::uuid,
      "leaseExpiresAt" = timing.now + ${leaseMs}::int * interval '1 millisecond', "updatedAt" = timing.now
    FROM timing WHERE "requestId" = ${requestId}::uuid AND "status" = 'PREPARED' AND "handoffMarkedAt" IS NULL`);
  return claimed ? { requestId, workerId, leaseToken } : null;
}

export function reclaimExpiredEgressRequest(db: LedgerDb, requestId: string) {
  return updateLocked(db, requestId, tx => tx.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'PREPARED', "workerId" = NULL, "leaseToken" = NULL,
      "leaseExpiresAt" = NULL, "updatedAt" = clock_timestamp()
    WHERE "requestId" = ${requestId}::uuid AND "status" = 'CLAIMED' AND "handoffMarkedAt" IS NULL
      AND "leaseExpiresAt" <= clock_timestamp()`);
}

export function cancelEgressRequest(db: LedgerDb, requestId: string) {
  return updateLocked(db, requestId, tx => tx.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'CANCELLED', "workerId" = NULL, "leaseToken" = NULL,
      "leaseExpiresAt" = NULL, "updatedAt" = clock_timestamp()
    WHERE "requestId" = ${requestId}::uuid AND "status" IN ('PREPARED', 'CLAIMED') AND "handoffMarkedAt" IS NULL`);
}

/** A successful return records a local marker only. No transport is called here. */
export async function markEgressHandoffPossible(db: LedgerDb, claim: EgressClaim) {
  try {
    return await updateLocked(db, claim.requestId, tx => tx.$executeRaw`
      UPDATE "onebot_egress_requests" SET "status" = 'HANDOFF_POSSIBLE'
      WHERE "requestId" = ${claim.requestId}::uuid AND "status" = 'CLAIMED' AND "handoffMarkedAt" IS NULL
        AND "workerId" = ${claim.workerId} AND "leaseToken" = ${claim.leaseToken}::uuid`);
  } catch (error) {
    // The trigger owns both the lease decision and the timestamp.
    if ("$transaction" in db && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010") {
      const adapterError = error.meta?.driverAdapterError as { cause?: { originalCode?: string } } | undefined;
      if (error.meta?.code === "YL001" || adapterError?.cause?.originalCode === "YL001") return false;
    }
    throw error;
  }
}

export function recordEgressOutcome(db: LedgerDb, claim: EgressClaim, outcome: EgressOutcome) {
  const acknowledged = outcome.status === "ACKNOWLEDGED_UNVERIFIED";
  const messageId = acknowledged ? outcome.gatewayMessageId ?? null : null;
  if (messageId !== null && !/^-?\d{1,20}$/u.test(messageId)) throw new TypeError("Invalid gateway message ID");
  if (!acknowledged && (outcome.status !== "UNKNOWN" || !["TRANSPORT_ERROR", "RESPONSE_UNCONFIRMED"].includes(outcome.error))) throw new TypeError("Invalid egress outcome");
  return updateLocked(db, claim.requestId, tx => tx.$executeRaw`
    WITH timing AS (SELECT clock_timestamp() AS now)
    UPDATE "onebot_egress_requests" SET "status" = ${outcome.status}::"OnebotEgressStatus",
      "gatewayAcknowledgedAt" = CASE WHEN ${acknowledged} THEN timing.now ELSE NULL END,
      "gatewayMessageId" = ${messageId}, "lastError" = ${acknowledged ? null : outcome.error}::"OnebotEgressError", "updatedAt" = timing.now
    FROM timing WHERE "requestId" = ${claim.requestId}::uuid AND "status" = 'HANDOFF_POSSIBLE'
      AND "workerId" = ${claim.workerId} AND "leaseToken" = ${claim.leaseToken}::uuid AND "leaseExpiresAt" > timing.now`);
}

/** A lost handoff owner can only leave an unresolved record. */
export function markExpiredEgressHandoffUnknown(db: LedgerDb, requestId: string) {
  return updateLocked(db, requestId, tx => tx.$executeRaw`
    UPDATE "onebot_egress_requests" SET "status" = 'UNKNOWN', "lastError" = 'HANDOFF_LEASE_EXPIRED', "updatedAt" = clock_timestamp()
    WHERE "requestId" = ${requestId}::uuid AND "status" = 'HANDOFF_POSSIBLE' AND "leaseExpiresAt" <= clock_timestamp()`);
}
