BEGIN;

LOCK TABLE "memory_scopes" IN ACCESS EXCLUSIVE MODE;

-- Preserve the effective policy of existing friends. Explicit choices stay as they are.
UPDATE "memory_scopes" AS scope
SET "friendChatPolicy" = 'BLOCK'
FROM "external_identities" AS identity
WHERE scope."scopeType" = 'EXTERNAL_IDENTITY'
  AND scope."externalIdentityId" = identity."id"
  AND identity."kind" = 'AI'
  AND scope."friendChatPolicy" = 'DEFAULT';

UPDATE "memory_scopes"
SET "friendChatPolicy" = 'ALLOW'
WHERE "friendChatPolicy" = 'DEFAULT';

ALTER TABLE "memory_scopes" ALTER COLUMN "friendChatPolicy" DROP DEFAULT;
CREATE TYPE "FriendChatPolicy_new" AS ENUM ('ALLOW', 'BLOCK');
ALTER TABLE "memory_scopes"
  ALTER COLUMN "friendChatPolicy" TYPE "FriendChatPolicy_new"
  USING ("friendChatPolicy"::text::"FriendChatPolicy_new");
DROP TYPE "FriendChatPolicy";
ALTER TYPE "FriendChatPolicy_new" RENAME TO "FriendChatPolicy";
ALTER TABLE "memory_scopes" ALTER COLUMN "friendChatPolicy" SET DEFAULT 'ALLOW';

COMMIT;
