CREATE TABLE "onebot_egress_gate" (
  "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1)
);
INSERT INTO "onebot_egress_gate" ("id") VALUES (1);
CREATE FUNCTION protect_onebot_egress_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'fixed onebot egress gate cannot be removed or changed';
END;
$$;
CREATE TRIGGER onebot_egress_gate_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON "onebot_egress_gate"
FOR EACH STATEMENT EXECUTE FUNCTION protect_onebot_egress_gate();

CREATE TABLE "onebot_egress_freezes" (
  "operationId" UUID NOT NULL PRIMARY KEY,
  "scope" VARCHAR(16) NOT NULL CHECK ("scope" IN ('connection', 'binding', 'character')),
  "scopeId" UUID NOT NULL,
  "frozenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "onebot_egress_freezes_scope_scopeId_key" ON "onebot_egress_freezes"("scope", "scopeId");
CREATE TRIGGER onebot_egress_freeze_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON "onebot_egress_freezes"
FOR EACH STATEMENT EXECUTE FUNCTION protect_onebot_egress_gate();

CREATE TABLE "onebot_egress_recipient_fences" (
  "connectionId" UUID NOT NULL,
  "recipientPlatform" VARCHAR(32) NOT NULL,
  "recipientId" VARCHAR(64) NOT NULL CHECK ("recipientId" ~ '^[1-9][0-9]{0,19}$'),
  "requestId" UUID NOT NULL,
  "leaseToken" UUID NOT NULL,
  "ownershipRevision" VARCHAR(128) NOT NULL,
  "leaseExpiresAt" TIMESTAMPTZ(6) NOT NULL,
  PRIMARY KEY ("connectionId", "recipientPlatform", "recipientId")
);
CREATE UNIQUE INDEX "onebot_egress_recipient_fences_requestId_key" ON "onebot_egress_recipient_fences"("requestId");
CREATE UNIQUE INDEX "onebot_egress_recipient_fences_leaseToken_key" ON "onebot_egress_recipient_fences"("leaseToken");

-- Keep possible handoffs reserved even if an ordinary SQL delete is attempted.
CREATE FUNCTION guard_onebot_egress_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'DELETE' OR NOT EXISTS (
    SELECT 1 FROM "onebot_egress_requests" r WHERE r."requestId" = OLD."requestId"
      AND r."status" IN ('CANCELLED', 'PREPARED') AND r."handoffMarkedAt" IS NULL
  ) THEN RAISE EXCEPTION 'onebot egress fence cannot be changed or released'; END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER onebot_egress_fence_guard BEFORE UPDATE OR DELETE ON "onebot_egress_recipient_fences"
FOR EACH ROW EXECUTE FUNCTION guard_onebot_egress_fence();
