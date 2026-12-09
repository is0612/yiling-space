import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runIsolated } from "./run.mjs";

const urlKey = "YILING_B3_2_ISOLATED_DATABASE_URL";
const targetKey = "YILING_B3_2_ISOLATED_TARGET";
const expected = {
  host: "127.0.0.1",
  port: 1,
  database: "yiling_b3_2_fixture",
  user: "b3_2_fixture",
  systemIdentifier: "1234567890123456789",
  marker: "yiling-b3-2-isolated:0123456789abcdef0123456789abcdef",
};
const url = "postgresql://b3_2_fixture:synthetic-password@127.0.0.1:1/yiling_b3_2_fixture";
const productionOnly = {
  DATABASE_URL: "postgresql://synthetic:fixture@127.0.0.1:1/ordinary_fixture",
  DIRECT_URL: url,
  [targetKey]: JSON.stringify(expected),
};
const env = { ...productionOnly, [urlKey]: url };
const runner = fileURLToPath(new URL("./run.mjs", import.meta.url));
const noCalls = {
  verify: () => "synthetic-container",
  consume: () => assert.fail("Invalid configuration consumed a proof"),
  probe: () => assert.fail("Invalid configuration reached the identity probe"),
  spawn: () => assert.fail("Invalid configuration reached Prisma"),
};

await assert.rejects(runIsolated("check", productionOnly, noCalls), /ISOLATED_DATABASE_URL is required/u);
await assert.rejects(runIsolated("validate", productionOnly, noCalls), /ISOLATED_DATABASE_URL is required/u);
await assert.rejects(runIsolated("generate", { [urlKey]: url }, noCalls), /ISOLATED_TARGET is required/u);
for (const suffix of ["", "?options=unsafe", "#fragment"]) {
  const candidate = suffix ? url + suffix : productionOnly.DATABASE_URL;
  await assert.rejects(runIsolated("check", { ...env, [urlKey]: candidate }, noCalls), /does not match/u);
}
for (const candidate of [url.replace("127.0.0.1", "localhost"), url.replace(":1/", ":2/")]) {
  await assert.rejects(runIsolated("check", { ...env, [urlKey]: candidate }, noCalls), /does not match/u);
}
await assert.rejects(runIsolated("check", { ...env, [targetKey]: "{}" }, noCalls), /Invalid .* allowlist/u);
await assert.rejects(runIsolated("deploy", env, noCalls), /accepts only/u);

for (const key of ["database", "user", "systemIdentifier", "marker"]) {
  await assert.rejects(runIsolated("check", env, { ...noCalls, probe: async () => ({ ...expected, serverVersion: "160016", [key]: "wrong" }) }), /identity could not be verified/u);
}
await assert.rejects(runIsolated("check", env, {
  ...noCalls,
  probe: async () => { throw new Error(url); },
}), { message: "B3-2 isolated database identity could not be verified" });
let probes = 0;
await runIsolated("check", env, {
  ...noCalls,
  consume: id => { assert.equal(id, "synthetic-container"); return "owned"; },
  probe: async actualUrl => { assert.equal(actualUrl, url); probes++; return { ...expected, serverVersion: "160016" }; },
});
assert.equal(probes, 2);

const prisma = fileURLToPath(new URL("../../node_modules/prisma/build/index.js", import.meta.url));
const config = fileURLToPath(new URL("../../prisma/b3-2-isolated/prisma.config.ts", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
for (const command of ["validate", "generate"]) {
  let calls = 0;
  await runIsolated(command, env, {
    ...noCalls,
    spawn: (file, args, options) => {
      assert.equal(file, process.execPath);
      assert.deepEqual(args, [prisma, command, "--config", config]);
      assert.equal(options.cwd, root);
      assert.equal(options.env[urlKey], url);
      calls++;
      return { status: 0 };
    },
  });
  assert.equal(calls, 1);
}

const missing = spawnSync(process.execPath, [runner, "check"], { env: productionOnly, encoding: "utf8" });
assert.ifError(missing.error);
assert.equal(missing.status, 1);
assert.match(missing.stderr, /ISOLATED_DATABASE_URL is required/u);
assert.equal(missing.stdout, "");

const missingInConfig = spawnSync(process.execPath, [prisma, "validate", "--config", config], {
  cwd: root, env: productionOnly, encoding: "utf8",
});
assert.ifError(missingInConfig.error);
assert.equal(missingInConfig.status, 1);
assert.match(missingInConfig.stderr, /ISOLATED_DATABASE_URL is required/u);

const extra = spawnSync(process.execPath, [runner, "check", "--schema", "prisma/schema.prisma"], { env, encoding: "utf8" });
assert.ifError(extra.error);
assert.equal(extra.status, 1);
assert.match(extra.stderr, /does not accept additional arguments/u);

const wrongMigrationConfig = spawnSync(process.execPath, [runner, "migrate", "--config", "prisma.config.ts"], { env, encoding: "utf8" });
assert.ifError(wrongMigrationConfig.error);
assert.equal(wrongMigrationConfig.status, 1);
assert.match(wrongMigrationConfig.stderr, /requires explicit --config/u);

console.log("B3-2 isolated runner behavior passed (synthetic target and read-only probe stub).");
