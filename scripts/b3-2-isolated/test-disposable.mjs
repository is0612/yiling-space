import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readDatabaseIdentity, runIsolated } from "./run.mjs";
import { consumeContainer, verifyContainer, containerKey, dataDir, docker, imageTag, startKey } from "./disposable.mjs";

const runner = fileURLToPath(new URL("./run.mjs", import.meta.url));
const urlKey = "YILING_B3_2_ISOLATED_DATABASE_URL";
const targetKey = "YILING_B3_2_ISOLATED_TARGET";
const suffix = randomBytes(16).toString("hex");
const marker = `yiling-b3-2-isolated:${suffix}`;
const password = randomBytes(24).toString("hex");
const user = "b3_2_fixture";
const database = "yiling_b3_2_fixture";
const volume = `yiling-n5-${suffix}`;
const hostDir = mkdtempSync(join(tmpdir(), "yiling-n5-"));
const containers = new Set();
const boundedEnv = { ...process.env };
for (const key of Object.keys(boundedEnv)) {
  if (/^(?:PG|YILING_B3_2_ISOLATED_)|^(?:DATABASE_URL|DIRECT_URL|NODE_OPTIONS)$/iu.test(key)) delete boundedEnv[key];
}
function start(kind, storage) {
  const name = `${volume}-${kind}`;
  const id = docker(["run", "--rm", "-d", "--name", name, "--label", `yiling.b32.disposable=${marker}`,
    "-p", "127.0.0.1::5432", ...storage, "-e", `POSTGRES_PASSWORD=${password}`, imageTag]);
  containers.add(id);
  console.log(`Created ${kind} instance ${id.slice(0, 12)}`);
  return id;
}
async function destroy(id) {
  const list = () => docker(["container", "ls", "-aq", "--no-trunc", "--filter", `id=${id}`]);
  let stopError;
  if (list()) {
    try { docker(["stop", id]); } catch (error) { stopError = error; }
  }
  // Docker may acknowledge stop before --rm removes the container.
  const deadline = performance.now() + 6_000;
  let remaining = list();
  while (remaining && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 200));
    remaining = list();
  }
  if (remaining && stopError) throw stopError;
  assert.equal(remaining, "", "Disposable container still exists after cleanup");
  containers.delete(id);
  console.log(`Destroyed instance ${id.slice(0, 12)} (container absent)`);
}
async function register(id) {
  for (let attempt = 0;; attempt++) {
    try { docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]); break; }
    catch (error) { if (attempt === 59) throw error; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  const psql = sql => docker(["exec", "-i", "--user", "postgres", id, "psql", "-XAt", "-v", "ON_ERROR_STOP=1"], sql);
  psql(`CREATE ROLE ${user} LOGIN PASSWORD '${password}';\nCREATE DATABASE ${database};\nCOMMENT ON DATABASE ${database} IS '${marker}';\nGRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${user};`);
  // Function ACLs are database-local.
  psql(`\\connect ${database}\nGRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${user};\n`);
  const systemIdentifier = psql("SELECT system_identifier FROM pg_control_system();");
  assert.match(systemIdentifier, /^[1-9][0-9]+$/u);
  assert.match(psql("SHOW server_version_num;"), /^16\d{4}$/u);
  const port = Number(docker(["port", id, "5432/tcp"]).split(":").at(-1));
  const expected = { host: "127.0.0.1", port, database, user, systemIdentifier, marker };
  const url = `postgresql://${user}:${password}@127.0.0.1:${port}/${database}`;
  return { psql, expected, env: { ...boundedEnv, [urlKey]: url, [targetKey]: JSON.stringify(expected), [containerKey]: id,
    [startKey]: docker(["container", "inspect", "--format", "{{.State.StartedAt}}", id]) } };
}
function check(label, env, pattern) {
  const result = spawnSync(process.execPath, [runner, "check"], { env, encoding: "utf8", timeout: 45_000 });
  assert.ifError(result.error);
  assert(!`${result.stdout}${result.stderr}`.includes(password), "Runner output contained a fixture secret");
  if (pattern) { assert.equal(result.status, 1, label); assert.match(result.stderr, pattern, label); }
  else { assert.equal(result.status, 0, `${label}: ${result.stderr}`); assert.match(result.stdout, /identity verified/u); }
  console.log(`${pattern ? "Rejected" : "Accepted"}: ${label}`);
}
const invalid = /container identity or configuration could not be verified/u;
let volumeCreated = false;
try {
  const valid = start("tmpfs", ["--tmpfs", dataDir]);
  const { env, expected, psql } = await register(valid);
  check("instance ID mismatch", { ...env, [containerKey]: "f".repeat(64) }, invalid);
  check("system_identifier mismatch", { ...env, [targetKey]: JSON.stringify({ ...expected, systemIdentifier: "1" }) }, invalid);
  check("non-loopback URL", { ...env, [urlKey]: env[urlKey].replace("127.0.0.1", "192.0.2.1") }, /does not match/u);
  check("only DATABASE_URL", { ...boundedEnv, DATABASE_URL: env[urlKey] }, /ISOLATED_DATABASE_URL is required/u);
  psql(`COMMENT ON DATABASE ${database} IS 'wrong fixture';`);
  check("database marker mismatch", env, /database identity could not be verified/u);
  psql(`COMMENT ON DATABASE ${database} IS '${marker}';`);
  check("database user mismatch", { ...env, [urlKey]: env[urlKey].replace(user, "b3_2_other"),
    [targetKey]: JSON.stringify({ ...expected, user: "b3_2_other" }) }, /database identity could not be verified/u);
  for (const command of ["validate", "generate"]) {
    const result = spawnSync(process.execPath, [runner, command], { env, encoding: "utf8", timeout: 65_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, `Isolated Prisma ${command} failed`);
    assert(!`${result.stdout}${result.stderr}`.includes(password));
    console.log(`Passed: isolated Prisma ${command}`);
  }
  const attempts = await Promise.all([0, 1].map(() => new Promise(resolve => {
    execFile(process.execPath, [runner, "check"], { env, timeout: 45_000 }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  })));
  assert.equal(attempts.filter(result => !result.error && /identity verified/u.test(result.stdout)).length, 1);
  assert.equal(attempts.filter(result => result.error?.code === 1 && /proof already consumed/u.test(result.stderr)).length, 1);
  assert(attempts.every(({ stdout, stderr }) => !`${stdout}${stderr}`.includes(password)));
  console.log("Accepted: PostgreSQL 16 tmpfs, container and SQL identity matched. Rejected: concurrent proof replay.");
  check("proof replay", env, /proof already consumed/u);
 await destroy(valid);
  check("destroyed container proof", env, invalid);

  const ordinary = start("ordinary", []);
  check("ordinary PostgreSQL with matching SQL registration", (await register(ordinary)).env, invalid);
 await destroy(ordinary);
  docker(["volume", "create", volume]);
  volumeCreated = true;
  const persistent = start("volume", ["--mount", `type=volume,source=${volume},target=${dataDir}`]);
  check("named volume", (await register(persistent)).env, invalid);
 await destroy(persistent);
  // The host directory is a new fixture, never an existing data directory.
  const bound = start("bind", ["--tmpfs", dataDir, "--mount", `type=bind,source=${hostDir},target=/fixture-host-data,readonly`]);
  check("host directory bind mount", (await register(bound)).env, invalid);
 await destroy(bound);
  // Drive the real runner with barriers immediately after the named real operations.
  for (const boundary of ["sql", "second-check", "consume"]) {
    const id = start(boundary, ["--tmpfs", dataDir]);
    const fixture = await register(id);
    let verifies = 0;
    const restart = () => {
      docker(["restart", "--time", "0", id]);
      assert.notEqual(docker(["container", "inspect", "--format", "{{.State.StartedAt}}", id]), fixture.env[startKey]);
    };
    await assert.rejects(runIsolated("check", fixture.env, {
      probe: async url => {
        const identity = await readDatabaseIdentity(url);
        if (boundary === "sql") restart();
        return identity;
      },
      verify: (proofEnv, target) => {
        const verified = verifyContainer(proofEnv, target);
        if (++verifies === 2 && boundary === "second-check") restart();
        return verified;
      },
      consume: async (container, systemIdentifier) => {
        const outcome = consumeContainer(container, systemIdentifier);
        if (boundary === "consume") await destroy(id);
        return outcome;
      },
    }), boundary === "second-check" ? /could not be verified|consumption result unknown/u : invalid);
    check(`old lifecycle replay after ${boundary}`, fixture.env, invalid);
    if (containers.has(id)) await destroy(id);
    console.log(`Rejected: real lifecycle change at ${boundary}`);
  }
  console.log("N5 real Docker suite passed: 1 accepted, 18 rejected.");
} finally {
  for (const id of containers) await destroy(id);
  if (volumeCreated) docker(["volume", "rm", volume]);
  rmSync(hostDir, { recursive: true, force: true });
}
