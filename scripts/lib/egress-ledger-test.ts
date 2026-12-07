import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import type { EgressRequestInput } from "../../server/utils/channel-adapter/onebot/egress-ledger";

export function egressTestUrl() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /^\/yiling_egress_test_[a-f0-9]{32}$/u, "Use the egress isolated test runner");
  assert.equal(process.env.YILING_EGRESS_TEST_DB, url.pathname.slice(1));
  return url.toString();
}

export function egressTestClient() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: egressTestUrl() }) });
}

export function egressFixture(): EgressRequestInput {
  return { requestId: randomUUID(), connectionId: randomUUID(), characterId: randomUUID(), recipientPlatform: "qq-onebot", recipientId: "12345", content: "synthetic message", source: "PROACTIVE_PRIVATE" };
}
