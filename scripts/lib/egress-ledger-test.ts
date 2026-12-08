import { egressTestDatabaseUrl } from "../../server/utils/egress-test-database";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import type { EgressRequestInput } from "../../server/utils/channel-adapter/onebot/egress-ledger";

export function egressTestUrl() {
  return egressTestDatabaseUrl().href;
}

export function egressTestClient() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: egressTestUrl() }) });
}

export function egressFixture(): EgressRequestInput {
  return { requestId: randomUUID(), connectionId: randomUUID(), characterId: randomUUID(), recipientPlatform: "qq-onebot", recipientId: "12345", content: "synthetic message", source: "PROACTIVE_PRIVATE" };
}
