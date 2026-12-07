CREATE TYPE "OnebotEgressStatus" AS ENUM ('PREPARED', 'CLAIMED', 'CANCELLED', 'HANDOFF_POSSIBLE', 'ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN');
CREATE TYPE "OnebotEgressSource" AS ENUM ('PROACTIVE_PRIVATE', 'SOCIAL_PROACTIVE_CONTACT', 'WEB_PROACTIVE_PRIVATE');
CREATE TYPE "OnebotEgressError" AS ENUM ('HANDOFF_LEASE_EXPIRED', 'TRANSPORT_ERROR', 'RESPONSE_UNCONFIRMED');

CREATE TABLE "onebot_egress_requests" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "payloadHash" VARCHAR(64) NOT NULL,
  "content" TEXT NOT NULL,
  "connectionId" UUID NOT NULL,
  "bindingId" UUID,
  "characterId" UUID NOT NULL,
  "recipientPlatform" VARCHAR(32) NOT NULL,
  "recipientId" VARCHAR(64) NOT NULL,
  "targetGroupId" VARCHAR(64),
  "source" "OnebotEgressSource" NOT NULL,
  "status" "OnebotEgressStatus" NOT NULL DEFAULT 'PREPARED',
  "workerId" VARCHAR(128),
  "leaseToken" UUID,
  "leaseExpiresAt" TIMESTAMPTZ(6),
  "handoffMarkedAt" TIMESTAMPTZ(6),
  "gatewayAcknowledgedAt" TIMESTAMPTZ(6),
  "gatewayMessageId" VARCHAR(64),
  "lastError" "OnebotEgressError",
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "onebot_egress_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "onebot_egress_hash_format" CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "onebot_egress_target_shape" CHECK (("targetGroupId" IS NOT NULL) = ("source" = 'SOCIAL_PROACTIVE_CONTACT')),
  CONSTRAINT "onebot_egress_handoff_shape" CHECK (("handoffMarkedAt" IS NOT NULL) = ("status" IN ('HANDOFF_POSSIBLE', 'ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN'))),
  CONSTRAINT "onebot_egress_owner_shape" CHECK (
    (("status" IN ('PREPARED', 'CANCELLED')) AND "workerId" IS NULL AND "leaseToken" IS NULL AND "leaseExpiresAt" IS NULL)
    OR (("status" NOT IN ('PREPARED', 'CANCELLED')) AND "workerId" IS NOT NULL AND "leaseToken" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL)),
  CONSTRAINT "onebot_egress_receipt_shape" CHECK (
    (("gatewayAcknowledgedAt" IS NOT NULL) = ("status" = 'ACKNOWLEDGED_UNVERIFIED'))
    AND ("gatewayMessageId" IS NULL OR "status" = 'ACKNOWLEDGED_UNVERIFIED')
    AND (("lastError" IS NOT NULL) = ("status" = 'UNKNOWN')))
);
CREATE UNIQUE INDEX "onebot_egress_requests_requestId_key" ON "onebot_egress_requests"("requestId");
CREATE UNIQUE INDEX "onebot_egress_requests_leaseToken_key" ON "onebot_egress_requests"("leaseToken");
CREATE INDEX "onebot_egress_requests_status_leaseExpiresAt_idx" ON "onebot_egress_requests"("status", "leaseExpiresAt");

-- Preserve the audit snapshot and prevent a marked request from being reset.
CREATE FUNCTION guard_onebot_egress_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'egress request ID reservation cannot be deleted'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PREPARED' THEN RAISE EXCEPTION 'egress request must start prepared'; END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW."id", NEW."requestId", NEW."payloadHash", NEW."content", NEW."connectionId", NEW."bindingId",
         NEW."characterId", NEW."recipientPlatform", NEW."recipientId", NEW."targetGroupId", NEW."source", NEW."createdAt")
     IS DISTINCT FROM ROW(OLD."id", OLD."requestId", OLD."payloadHash", OLD."content", OLD."connectionId", OLD."bindingId",
         OLD."characterId", OLD."recipientPlatform", OLD."recipientId", OLD."targetGroupId", OLD."source", OLD."createdAt") THEN
    RAISE EXCEPTION 'immutable egress request snapshot';
  END IF;
  IF NOT (
    (OLD."status" = 'PREPARED' AND NEW."status" IN ('CLAIMED', 'CANCELLED')) OR
    (OLD."status" = 'CLAIMED' AND NEW."status" = 'PREPARED' AND OLD."leaseExpiresAt" <= clock_timestamp()) OR
    (OLD."status" = 'CLAIMED' AND NEW."status" = 'CANCELLED') OR
    (OLD."status" = 'CLAIMED' AND NEW."status" = 'HANDOFF_POSSIBLE' AND OLD."leaseExpiresAt" > NEW."handoffMarkedAt") OR
    (OLD."status" = 'HANDOFF_POSSIBLE' AND NEW."status" IN ('ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN'))
  ) THEN RAISE EXCEPTION 'invalid egress request transition'; END IF;
  IF NEW."status" IN ('HANDOFF_POSSIBLE', 'ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN') AND
    ROW(NEW."workerId", NEW."leaseToken", NEW."leaseExpiresAt") IS DISTINCT FROM ROW(OLD."workerId", OLD."leaseToken", OLD."leaseExpiresAt") THEN
    RAISE EXCEPTION 'immutable egress handoff owner';
  END IF;
  IF OLD."handoffMarkedAt" IS NOT NULL AND NEW."handoffMarkedAt" IS DISTINCT FROM OLD."handoffMarkedAt" THEN
    RAISE EXCEPTION 'immutable egress handoff marker';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER onebot_egress_request_guard BEFORE INSERT OR UPDATE OR DELETE ON "onebot_egress_requests"
FOR EACH ROW EXECUTE FUNCTION guard_onebot_egress_request();
