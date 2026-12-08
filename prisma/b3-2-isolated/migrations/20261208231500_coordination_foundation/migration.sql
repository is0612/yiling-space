-- B3-2-ISOLATED-MIGRATION
SET LOCAL ROLE b3_2_table_owner;
SET LOCAL search_path = pg_catalog, public;

-- CreateEnum
CREATE TYPE public."ManagementState" AS ENUM ('FROZEN', 'RECONCILING', 'BLOCKED', 'READY_FOR_COMMIT', 'COMMITTED', 'ABANDONED');

-- CreateEnum
CREATE TYPE public."EpochState" AS ENUM ('RESERVED', 'OPEN', 'FROZEN', 'CLOSED');

-- CreateEnum
CREATE TYPE public."EvidenceDecision" AS ENUM ('VERIFIED', 'REJECTED', 'CONFLICT');

-- CreateTable
CREATE TABLE public."egress_fixed_gate" (
    "id" INTEGER NOT NULL,

    CONSTRAINT "egress_fixed_gate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE public."egress_management_operations" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "scope" JSONB NOT NULL,
    "kind" TEXT NOT NULL,
    "normalization" INTEGER NOT NULL,
    "parameterHash" CHAR(64) NOT NULL,
    "original" JSONB NOT NULL,
    "versionVector" JSONB NOT NULL,
    "destination" JSONB NOT NULL,
    "targetEvidenceId" UUID,
    "status" public."ManagementState" NOT NULL,
    "reason" TEXT,
    "result" JSONB,
    "evidenceProgress" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_management_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE public."egress_management_scopes" (
    "operationId" UUID NOT NULL,
    "side" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "naturalKey" TEXT NOT NULL,
    "version" BIGINT NOT NULL,
    "originalId" UUID,
    "occupies" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "egress_management_scopes_pkey" PRIMARY KEY ("operationId","side","kind","naturalKey")
);

-- CreateTable
CREATE TABLE public."egress_accounts" (
    "id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "actualUid" TEXT NOT NULL,
    "bindingVersion" BIGINT NOT NULL,
    "maxEpoch" BIGINT NOT NULL,

    CONSTRAINT "egress_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE public."egress_account_epochs" (
    "accountId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "state" public."EpochState" NOT NULL,
    "lastAcceptedSeq" BIGINT NOT NULL DEFAULT 0,
    "finalH" BIGINT,
    "frozenAt" TIMESTAMPTZ(6),
    "freezeOperationId" UUID,
    "sessionId" TEXT NOT NULL,
    "gatewayId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "credentialVersion" BIGINT NOT NULL,
    "databaseGeneration" UUID NOT NULL,

    CONSTRAINT "egress_account_epochs_pkey" PRIMARY KEY ("accountId","epoch")
);

-- CreateTable
CREATE TABLE public."egress_management_epochs" (
    "operationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "finalH" BIGINT NOT NULL,
    "frozenAt" TIMESTAMPTZ(6) NOT NULL,
    "freezeSource" TEXT NOT NULL,
    "evidenceThrough" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "egress_management_epochs_pkey" PRIMARY KEY ("operationId","accountId","epoch")
);

-- CreateTable
CREATE TABLE public."egress_natural_keys" (
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" BIGINT NOT NULL,
    "currentId" UUID,

    CONSTRAINT "egress_natural_keys_pkey" PRIMARY KEY ("kind","key")
);

-- CreateTable
CREATE TABLE public."egress_natural_key_tombstones" (
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" BIGINT NOT NULL,
    "historicalId" UUID NOT NULL,

    CONSTRAINT "egress_natural_key_tombstones_pkey" PRIMARY KEY ("kind","key","version")
);

-- CreateTable
CREATE TABLE public."egress_permits" (
    "requestId" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "original" JSONB NOT NULL,
    "target" JSONB NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "egress_permits_pkey" PRIMARY KEY ("requestId")
);

-- CreateTable
CREATE TABLE public."egress_acceptances" (
    "requestId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "acceptSeq" BIGINT NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "forwardToken" UUID,
    "forwardInstance" TEXT,
    "issuanceId" UUID,

    CONSTRAINT "egress_acceptances_pkey" PRIMARY KEY ("requestId")
);

-- CreateTable
CREATE TABLE public."egress_recipient_fences" (
    "platform" TEXT NOT NULL,
    "actualSenderUid" TEXT NOT NULL,
    "recipientUid" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "token" UUID NOT NULL,

    CONSTRAINT "egress_recipient_fences_pkey" PRIMARY KEY ("platform","actualSenderUid","recipientUid")
);

-- CreateTable
CREATE TABLE public."egress_management_audit" (
    "operationId" UUID NOT NULL,
    "auditId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "result" JSONB NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_management_audit_pkey" PRIMARY KEY ("operationId")
);

-- CreateTable
CREATE TABLE public."egress_management_evidence" (
    "id" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "evidenceKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "accountId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "requestId" UUID,
    "digest" CHAR(64) NOT NULL,
    "material" BYTEA NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_management_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE public."egress_evidence_verifications" (
    "id" UUID NOT NULL,
    "evidenceId" UUID NOT NULL,
    "verifier" TEXT NOT NULL,
    "version" BIGINT NOT NULL,
    "decision" public."EvidenceDecision" NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_evidence_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE public."egress_transcription_settlements" (
    "attemptId" UUID NOT NULL,
    "original" JSONB NOT NULL,
    "disposition" TEXT NOT NULL,
    "messageId" UUID,
    "settledAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_transcription_settlements_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE public."egress_pending_inbound" (
    "platform" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "sourceInstance" TEXT NOT NULL,
    "originalRoute" JSONB NOT NULL,
    "happenedAt" TIMESTAMPTZ(6) NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "keyId" TEXT NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "complete" BOOLEAN NOT NULL,
    "state" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "egress_pending_inbound_pkey" PRIMARY KEY ("platform","eventId")
);

-- CreateTable
CREATE TABLE public."egress_private_transaction_proofs" (
    "id" UUID NOT NULL,
    "backendPid" INTEGER NOT NULL,
    "transactionId" xid8 NOT NULL,
    "operationId" UUID NOT NULL,
    "phase" TEXT NOT NULL,
    "writeSet" JSONB NOT NULL,

    CONSTRAINT "egress_private_transaction_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "egress_accounts_platform_actualUid_key" ON public."egress_accounts"("platform", "actualUid");

-- CreateIndex
CREATE UNIQUE INDEX "egress_permits_attemptId_key" ON public."egress_permits"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "egress_permits_requestId_accountId_epoch_key" ON public."egress_permits"("requestId", "accountId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "egress_acceptances_forwardToken_key" ON public."egress_acceptances"("forwardToken");

-- CreateIndex
CREATE UNIQUE INDEX "egress_acceptances_issuanceId_key" ON public."egress_acceptances"("issuanceId");

-- CreateIndex
CREATE UNIQUE INDEX "egress_acceptances_requestId_accountId_epoch_key" ON public."egress_acceptances"("requestId", "accountId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "egress_acceptances_accountId_epoch_acceptSeq_key" ON public."egress_acceptances"("accountId", "epoch", "acceptSeq");

-- CreateIndex
CREATE UNIQUE INDEX "egress_recipient_fences_requestId_key" ON public."egress_recipient_fences"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "egress_recipient_fences_token_key" ON public."egress_recipient_fences"("token");

-- CreateIndex
CREATE UNIQUE INDEX "egress_management_audit_auditId_key" ON public."egress_management_audit"("auditId");

-- CreateIndex
CREATE UNIQUE INDEX "egress_management_evidence_evidenceKey_key" ON public."egress_management_evidence"("evidenceKey");

-- CreateIndex
CREATE UNIQUE INDEX "egress_evidence_verifications_evidenceId_verifier_version_key" ON public."egress_evidence_verifications"("evidenceId", "verifier", "version");

-- CreateIndex
CREATE UNIQUE INDEX "egress_transcription_settlements_messageId_key" ON public."egress_transcription_settlements"("messageId");

-- AddForeignKey
ALTER TABLE public."egress_management_scopes" ADD CONSTRAINT "egress_management_scopes_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES public."egress_management_operations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_account_epochs" ADD CONSTRAINT "egress_account_epochs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES public."egress_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_management_epochs" ADD CONSTRAINT "egress_management_epochs_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES public."egress_management_operations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_management_epochs" ADD CONSTRAINT "egress_management_epochs_accountId_epoch_fkey" FOREIGN KEY ("accountId", "epoch") REFERENCES public."egress_account_epochs"("accountId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_natural_key_tombstones" ADD CONSTRAINT "egress_natural_key_tombstones_kind_key_fkey" FOREIGN KEY ("kind", "key") REFERENCES public."egress_natural_keys"("kind", "key") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_permits" ADD CONSTRAINT "egress_permits_accountId_epoch_fkey" FOREIGN KEY ("accountId", "epoch") REFERENCES public."egress_account_epochs"("accountId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_acceptances" ADD CONSTRAINT "egress_acceptances_requestId_accountId_epoch_fkey" FOREIGN KEY ("requestId", "accountId", "epoch") REFERENCES public."egress_permits"("requestId", "accountId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_recipient_fences" ADD CONSTRAINT "egress_recipient_fences_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES public."egress_permits"("requestId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_management_audit" ADD CONSTRAINT "egress_management_audit_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES public."egress_management_operations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_management_evidence" ADD CONSTRAINT "egress_management_evidence_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES public."egress_management_operations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE public."egress_evidence_verifications" ADD CONSTRAINT "egress_evidence_verifications_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES public."egress_management_evidence"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE public.egress_fixed_gate ADD CHECK (id = 1);
INSERT INTO public.egress_fixed_gate VALUES (1);
CREATE UNIQUE INDEX egress_management_scopes_occupied ON public.egress_management_scopes (kind, "naturalKey") WHERE occupies;
ALTER TABLE public.egress_accounts ADD CHECK ("bindingVersion" > 0 AND "maxEpoch" >= 0);
ALTER TABLE public.egress_account_epochs ADD CHECK (epoch > 0 AND "lastAcceptedSeq" >= 0 AND "credentialVersion" > 0 AND ((state IN ('RESERVED','OPEN') AND "finalH" IS NULL AND "frozenAt" IS NULL AND "freezeOperationId" IS NULL) OR (state IN ('FROZEN','CLOSED') AND "finalH" IS NOT NULL AND "finalH" = "lastAcceptedSeq" AND "frozenAt" IS NOT NULL AND "freezeOperationId" IS NOT NULL)));
ALTER TABLE public.egress_management_epochs ADD CHECK ("finalH" >= 0 AND "evidenceThrough" BETWEEN 0 AND "finalH");
ALTER TABLE public.egress_acceptances ADD CHECK ("acceptSeq" > 0 AND (("forwardToken" IS NULL) = ("forwardInstance" IS NULL)) AND ("issuanceId" IS NULL OR "forwardToken" IS NOT NULL));
ALTER TABLE public.egress_natural_keys ADD CHECK (version > 0);
ALTER TABLE public.egress_natural_key_tombstones ADD CHECK (version > 0);
ALTER TABLE public.egress_management_operations ADD CHECK (normalization > 0 AND "parameterHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE public.egress_permits ADD CHECK ("payloadHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE public.egress_management_evidence ADD CHECK (digest ~ '^[0-9a-f]{64}$');
ALTER TABLE public.egress_evidence_verifications ADD CHECK (version > 0 AND digest ~ '^[0-9a-f]{64}$');
ALTER TABLE public.egress_pending_inbound ADD CHECK (digest ~ '^[0-9a-f]{64}$');
ALTER TABLE public.egress_pending_inbound ADD CHECK (pg_catalog.octet_length(ciphertext) > 0 AND pg_catalog.length("keyId") > 0);

CREATE FUNCTION public.b32_reject_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'immutable isolation evidence';
END;
$$;
REVOKE ALL ON FUNCTION public.b32_reject_mutation() FROM PUBLIC;
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['egress_fixed_gate','egress_management_evidence','egress_evidence_verifications','egress_management_audit','egress_natural_key_tombstones','egress_transcription_settlements','egress_pending_inbound','egress_private_transaction_proofs'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE OR TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.b32_reject_mutation()', name);
  END LOOP;
END;
$$;
-- Public table defaults grant no privileges; bootstrap revokes schema access.
CREATE FUNCTION public.b32_guard_foundation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'coordination history cannot be removed'; END IF;
  IF TG_TABLE_NAME = 'egress_permits' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'status') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'status') THEN RAISE EXCEPTION 'immutable permit binding'; END IF;
  ELSIF TG_TABLE_NAME = 'egress_acceptances' THEN
    IF (pg_catalog.to_jsonb(OLD) - ARRAY['forwardToken','forwardInstance','issuanceId']) IS DISTINCT FROM
      (pg_catalog.to_jsonb(NEW) - ARRAY['forwardToken','forwardInstance','issuanceId']) OR
      (OLD."forwardToken" IS NOT NULL AND (NEW."forwardToken", NEW."forwardInstance") IS DISTINCT FROM (OLD."forwardToken", OLD."forwardInstance")) OR
      (OLD."issuanceId" IS NOT NULL AND NEW."issuanceId" IS DISTINCT FROM OLD."issuanceId") THEN RAISE EXCEPTION 'immutable acceptance binding'; END IF;
  ELSIF TG_TABLE_NAME = 'egress_accounts' THEN
    IF (NEW.id, NEW.platform, NEW."actualUid") IS DISTINCT FROM (OLD.id, OLD.platform, OLD."actualUid") OR
      NEW."maxEpoch" < OLD."maxEpoch" OR NEW."bindingVersion" < OLD."bindingVersion" THEN RAISE EXCEPTION 'immutable account identity'; END IF;
  ELSIF TG_TABLE_NAME = 'egress_natural_keys' THEN
    IF (NEW.kind, NEW.key) IS DISTINCT FROM (OLD.kind, OLD.key) OR NEW.version <= OLD.version THEN RAISE EXCEPTION 'nonmonotonic natural key'; END IF;
  ELSIF TG_TABLE_NAME = 'egress_management_operations' THEN
    IF OLD.status IN ('COMMITTED', 'ABANDONED') OR
      (pg_catalog.to_jsonb(OLD) - ARRAY['status','reason','result','evidenceProgress','updatedAt']) IS DISTINCT FROM
      (pg_catalog.to_jsonb(NEW) - ARRAY['status','reason','result','evidenceProgress','updatedAt']) THEN
      RAISE EXCEPTION 'immutable management operation';
    END IF;
  ELSIF TG_TABLE_NAME = 'egress_account_epochs' THEN
    IF (pg_catalog.to_jsonb(OLD) - ARRAY['state','lastAcceptedSeq','finalH','frozenAt','freezeOperationId']) IS DISTINCT FROM
       (pg_catalog.to_jsonb(NEW) - ARRAY['state','lastAcceptedSeq','finalH','frozenAt','freezeOperationId']) OR
       NEW."lastAcceptedSeq" < OLD."lastAcceptedSeq" OR
       (OLD."finalH" IS NOT NULL AND (NEW.state NOT IN ('FROZEN','CLOSED') OR
         (NEW."finalH", NEW."frozenAt", NEW."freezeOperationId") IS DISTINCT FROM (OLD."finalH", OLD."frozenAt", OLD."freezeOperationId"))) OR
       (OLD.state = 'CLOSED' AND NEW.state <> 'CLOSED') THEN RAISE EXCEPTION 'immutable epoch history'; END IF;
  ELSIF TG_TABLE_NAME = 'egress_management_scopes' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'occupies') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'occupies') OR (NOT OLD.occupies AND NEW.occupies) THEN
      RAISE EXCEPTION 'immutable scope snapshot';
    END IF;
  ELSIF TG_TABLE_NAME = 'egress_management_epochs' THEN
    IF (pg_catalog.to_jsonb(OLD) - 'evidenceThrough') IS DISTINCT FROM (pg_catalog.to_jsonb(NEW) - 'evidenceThrough') THEN
      RAISE EXCEPTION 'immutable epoch freeze snapshot';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['egress_management_operations','egress_account_epochs','egress_management_scopes','egress_management_epochs','egress_permits','egress_acceptances','egress_accounts','egress_natural_keys'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER foundation_history BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.b32_guard_foundation()', name);
    EXECUTE pg_catalog.format('CREATE TRIGGER foundation_no_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.b32_reject_mutation()', name);
  END LOOP;
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
