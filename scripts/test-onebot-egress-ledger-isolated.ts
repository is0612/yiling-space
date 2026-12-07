import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { isolatedTestFiles } from "./test-isolation-map.mjs";

const source = new URL(process.env.YILING_EGRESS_TEST_ADMIN_URL ?? (process.env.CI === "true" ? process.env.DATABASE_URL : undefined) ?? "");
assert(["localhost", "127.0.0.1", "[::1]"].includes(source.hostname), "Use a dedicated local PostgreSQL test instance");
source.pathname = "/postgres";
source.search = "";
const name = `yiling_egress_test_${randomUUID().replaceAll("-", "")}`;
const target = new URL(source);
target.pathname = `/${name}`;
const admin = new Client({ connectionString: source.toString(), connectionTimeoutMillis: 5000 });
await admin.connect();
let created = false;
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  const env = { ...process.env, DATABASE_URL: target.toString(), DIRECT_URL: target.toString(), YILING_EGRESS_TEST_DB: name };
  for (const command of [
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    ...isolatedTestFiles(import.meta.url).map(file => ["--import", "tsx", `scripts/${file}`]),
  ]) {
    const result = spawnSync(process.execPath, command, { env, stdio: "inherit", timeout: 90_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `Egress isolated check failed: ${command.join(" ")}`);
  }
} finally {
  try {
    if (created) {
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      assert.equal((await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount, 0);
      console.log("Egress isolated database cleanup verified.");
    }
  } finally { await admin.end(); }
}
