-- Supersedes the original guard without changing the deployed migration checksum.
CREATE OR REPLACE FUNCTION guard_onebot_egress_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  handoff_time timestamptz;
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
    (OLD."status" = 'CLAIMED' AND NEW."status" = 'HANDOFF_POSSIBLE') OR
    (OLD."status" = 'HANDOFF_POSSIBLE' AND NEW."status" IN ('ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN'))
  ) THEN RAISE EXCEPTION 'invalid egress request transition'; END IF;
  IF NEW."status" IN ('HANDOFF_POSSIBLE', 'ACKNOWLEDGED_UNVERIFIED', 'UNKNOWN') AND
    ROW(NEW."workerId", NEW."leaseToken", NEW."leaseExpiresAt") IS DISTINCT FROM ROW(OLD."workerId", OLD."leaseToken", OLD."leaseExpiresAt") THEN
    RAISE EXCEPTION 'immutable egress handoff owner';
  END IF;
  IF OLD."handoffMarkedAt" IS NOT NULL AND NEW."handoffMarkedAt" IS DISTINCT FROM OLD."handoffMarkedAt" THEN
    RAISE EXCEPTION 'immutable egress handoff marker';
  END IF;
  IF NEW."status" = 'HANDOFF_POSSIBLE' THEN
    handoff_time := clock_timestamp();
    IF OLD."leaseExpiresAt" IS NULL OR OLD."leaseExpiresAt" <= handoff_time THEN
      RAISE EXCEPTION USING ERRCODE = 'YL001', MESSAGE = 'egress handoff lease expired';
    END IF;
    NEW."handoffMarkedAt" := handoff_time;
    NEW."updatedAt" := handoff_time;
  END IF;
  RETURN NEW;
END;
$$;
