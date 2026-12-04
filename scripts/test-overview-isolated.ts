import "dotenv/config";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { isolatedTestFiles } from "./test-isolation-map.mjs";

const source = new URL(process.env.DATABASE_URL ?? "");
assert(["localhost", "127.0.0.1", "[::1]"].includes(source.hostname), "Overview integration requires local PostgreSQL.");
source.pathname = "/postgres";
const name = `yiling_overview_test_${randomUUID().replaceAll("-", "")}`;
assert(/^yiling_overview_test_[a-f0-9]{32}$/u.test(name));
const target = new URL(source);
target.pathname = `/${name}`;
const env = { ...process.env, DATABASE_URL: target.toString(), OVERVIEW_TEST_KEEP: "0" };

function run(entry: string, args: string[]) {
  const result = spawnSync(process.execPath, [entry, ...args], { env, stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Overview isolated check failed: ${args.join(" ")}`);
}

const admin = new Client({ connectionString: source.toString() });
let created = false;
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  run("node_modules/prisma/build/index.js", ["migrate", "deploy"]);
  for (const script of isolatedTestFiles(import.meta.url)) run("node_modules/tsx/dist/cli.mjs", [`scripts/${script}`]);
} finally {
  try {
    if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}
