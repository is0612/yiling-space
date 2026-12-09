import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { containerKey, startKey, docker, imageTag, dataDir } from "./disposable.mjs";
import { testFoundationConstraints } from "./foundation-constraints-test.mjs";
import { testPostgresBehavior } from "./postgres-behavior-test.mjs";
import { testMigrationCases } from "./migration-cases.mjs";
import { runIsolated } from "./run.mjs";
import { isolationPaths, migrationRole } from "./paths.mjs";

const token = randomBytes(16).toString("hex");
const marker = `yiling-b3-2-isolated:${token}`;
const database = "yiling_b3_2_foundation";
const loginRoles = ["b3_2_web", "b3_2_worker", "b3_2_adapter", "b3_2_verifier", "b3_2_fake_gateway"];
const passwords = new Map([migrationRole, ...loginRoles].map(role => [role, randomBytes(24).toString("hex")]));
const runner = fileURLToPath(new URL("./run.mjs", import.meta.url));
const migrationArgs = ["migrate", "--config", isolationPaths.config];
const prisma = fileURLToPath(new URL("../../node_modules/prisma/build/index.js", import.meta.url));
const env = { ...process.env };
for (const key of Object.keys(env)) if (/^(?:PG|YILING_B3_2_ISOLATED_)|^(?:DATABASE_URL|DIRECT_URL|NODE_OPTIONS)$/iu.test(key)) delete env[key];

async function withContainer(test) {
  const id = docker(["run", "--rm", "-d", "--name", `yiling-b32-foundation-${randomBytes(8).toString("hex")}`,
    "--label", `yiling.b32.disposable=${marker}`, "--tmpfs", dataDir, "-p", "127.0.0.1::5432",
    "-e", `POSTGRES_PASSWORD=${randomBytes(24).toString("hex")}`, imageTag]);
  try {
    for (let attempt = 0;; attempt++) {
      try { docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]); break; }
      catch (error) { if (attempt === 59) throw error; await new Promise(resolve => setTimeout(resolve, 500)); }
    }
    const psql = (db, sql) => docker(["exec", "-i", "--user", "postgres", id, "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-d", db], sql);
    psql("postgres", `CREATE ROLE b3_2_table_owner NOLOGIN NOINHERIT;
      CREATE ROLE b3_2_writer NOLOGIN NOINHERIT;
      ${[...passwords].map(([role, password]) => `CREATE ROLE ${role} LOGIN NOINHERIT PASSWORD '${password}';`).join("\n")}
      GRANT b3_2_table_owner TO ${migrationRole};
      CREATE DATABASE ${database} OWNER ${migrationRole};
      COMMENT ON DATABASE ${database} IS '${marker}';
      REVOKE ALL ON DATABASE ${database} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${database} TO ${loginRoles.join(", ")};`);
    psql(database, `ALTER DEFAULT PRIVILEGES FOR ROLE b3_2_table_owner GRANT SELECT ON TABLES TO ${migrationRole};
      REVOKE ALL ON SCHEMA public FROM PUBLIC;
      ALTER SCHEMA public OWNER TO b3_2_table_owner;
      GRANT USAGE, CREATE ON SCHEMA public TO ${migrationRole};
      GRANT USAGE ON SCHEMA public TO ${loginRoles.join(", ")};
      ALTER DEFAULT PRIVILEGES FOR ROLE b3_2_table_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
      ALTER DEFAULT PRIVILEGES FOR ROLE b3_2_writer REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${migrationRole};`);
    const systemIdentifier = psql(database, "SELECT system_identifier FROM pg_catalog.pg_control_system();");
    const port = Number(docker(["port", id, "5432/tcp"]).split(":").at(-1));
    const makeUrl = role => `postgresql://${role}:${passwords.get(role)}@127.0.0.1:${port}/${database}`;
    const expected = { host: "127.0.0.1", port, database, user: migrationRole, systemIdentifier, marker };
    await test({ id, expected, makeUrl, seed: sql => psql(database, sql), proof: { ...env, [containerKey]: id,
      [startKey]: docker(["container", "inspect", "--format", "{{.State.StartedAt}}", id]),
      YILING_B3_2_ISOLATED_TARGET: JSON.stringify(expected), YILING_B3_2_ISOLATED_DATABASE_URL: makeUrl(migrationRole) } });
  } finally {
    const list = () => docker(["container", "ls", "-aq", "--no-trunc", "--filter", `id=${id}`]);
    if (list()) { try { docker(["stop", id]); } catch (error) { if (list()) throw error; } }
    for (let attempt = 0; attempt < 30 && list(); attempt++) await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(list(), "");
    console.log(`Destroyed isolated foundation instance ${id.slice(0, 12)}`);
  }
}

for (const [label, sql] of [
  ["unexpected schema", "CREATE SCHEMA contamination"],
  ["shadow function", "CREATE FUNCTION public.length(text) RETURNS integer LANGUAGE sql AS 'SELECT 0'"],
  ["preinstalled type and operator", "CREATE TYPE public.contamination AS ENUM ('x'); CREATE OPERATOR public.=== (LEFTARG = int, RIGHTARG = int, FUNCTION = pg_catalog.int4eq)"],
]) {
  await withContainer(async ({ id, seed, proof }) => {
    seed(sql);
    const result = spawnSync(process.execPath, [runner, ...migrationArgs], { env: proof, encoding: "utf8", timeout: 90_000 });
    assert.equal(result.status, 1, label);
    assert.match(result.stderr, /empty database check/u);
    assert.equal(result.stdout, "");
    assert.equal(docker(["container", "ls", "-aq", "--filter", `id=${id}`]), "", "Failed migration must destroy the instance");
    console.log(`Rejected preexisting object: ${label}`);
  });
}

await withContainer(async fixture => {
  const { proof, expected, makeUrl } = fixture;
  const invoke = (command, childEnv = proof) => spawnSync(process.execPath, [runner, ...(command === "migrate" ? migrationArgs : [command])], { env: childEnv, encoding: "utf8", timeout: 90_000 });
  for (const [label, invalid] of [
    ["container", { ...proof, [containerKey]: "f".repeat(64) }],
    ["system identifier", { ...proof, YILING_B3_2_ISOLATED_TARGET: JSON.stringify({ ...expected, systemIdentifier: "1" }) }],
    ["database", { ...proof, YILING_B3_2_ISOLATED_DATABASE_URL: proof.YILING_B3_2_ISOLATED_DATABASE_URL.replace(database, `${database}_wrong`), YILING_B3_2_ISOLATED_TARGET: JSON.stringify({ ...expected, database: `${database}_wrong` }) }],
  ]) {
    const failed = invoke("migrate", invalid);
    assert.equal(failed.status, 1, label);
    assert.equal(failed.stdout, "");
  }
  const applied = invoke("migrate");
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /migrations committed/u);
  const repeated = invoke("migrate");
  assert.equal(repeated.status, 1);
  assert.match(repeated.stderr, /already consumed by another caller/u);
  for (const command of ["validate", "generate"]) assert.equal(invoke(command).status, 0, command);
  const diff = spawnSync(process.execPath, [prisma, "migrate", "diff", "--from-config-datasource", "--to-schema", isolationPaths.schema,
    "--exit-code", "--config", isolationPaths.config], { env: proof, encoding: "utf8", timeout: 60_000 });
  assert.equal(diff.status, 0, `Isolated Prisma schema differs from applied database: ${diff.stdout}`);
  console.log("Prisma isolated datasource diff passed");
  const migrator = new pg.Client({ connectionString: makeUrl(migrationRole) });
  await migrator.connect();
  try {
    assert.equal((await migrator.query("SELECT count(*)::int AS n FROM b32_migration_history.applied")).rows[0].n, 1);
    await migrator.query("SET ROLE b3_2_table_owner");
    const { rows: owners } = await migrator.query("SELECT DISTINCT tableowner FROM pg_tables WHERE schemaname = 'public'");
    assert.deepEqual(owners, [{ tableowner: "b3_2_table_owner" }]);
    const { rows: restricted } = await migrator.query("SELECT rolname, rolcanlogin, rolsuper FROM pg_roles WHERE rolname IN ('b3_2_writer', 'b3_2_table_owner') ORDER BY rolname");
    assert.deepEqual(restricted, ["b3_2_table_owner", "b3_2_writer"].map(rolname => ({ rolname, rolcanlogin: false, rolsuper: false })));
    await assert.rejects(migrator.query("DELETE FROM public.egress_fixed_gate"), /immutable isolation evidence/u);
    await assert.rejects(migrator.query("TRUNCATE public.egress_management_evidence, public.egress_evidence_verifications"), /immutable isolation evidence/u);
    await testFoundationConstraints(migrator);
  } finally { await migrator.end(); }
  for (const role of loginRoles) {
    const client = new pg.Client({ connectionString: makeUrl(role) });
    await client.connect();
    try {
      const { rows: [info] } = await client.query(`SELECT current_user AS name, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls, rolinherit,
        pg_has_role(current_user, 'b3_2_writer', 'MEMBER') AS writer,
        pg_has_role(current_user, 'b3_2_table_owner', 'MEMBER') AS owner_member,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user) AS owns_tables,
        pg_has_role(current_user, 'b3_2_migrator', 'MEMBER') AS migrator
        FROM pg_roles WHERE rolname = current_user`);
      assert.equal(info.name, role);
      assert(Object.entries(info).every(([key, value]) => key === "name" || value === false));
      for (const sql of ["SET ROLE b3_2_writer", "SET ROLE b3_2_table_owner", "SET ROLE b3_2_migrator",
        "CREATE TABLE public.permission_probe (id int)", "CREATE TEMP TABLE permission_probe (id int)",
        "INSERT INTO public.egress_management_operations DEFAULT VALUES", "UPDATE public.egress_natural_keys SET version = 1",
        "SELECT * FROM public.egress_private_transaction_proofs", "TRUNCATE public.egress_management_evidence",
        "SELECT public.b32_reject_mutation()"])
        await assert.rejects(client.query(sql), { code: "42501" }, `${role}: ${sql}`);
      console.log(`Permission matrix passed: ${role}`);
    } finally { await client.end(); }
  }
  await testPostgresBehavior(fixture);
});

await testMigrationCases(withContainer);

for (const scenario of ["before exec", "after publication", "damaged marker", "unreadable marker", "destruction failure"]) {
  await withContainer(async ({ id, proof }) => {
    const { consumeContainer, destroyContainer } = await import("./disposable.mjs");
    const exists = () => Boolean(docker(["container", "ls", "-aq", "--filter", `id=${id}`]));
    let claims = 0;
    let reads = 0;
    let destroys = 0;
    const run = runIsolated("migrate", proof, {
      consume: (container, identifier) => consumeContainer(container, identifier, args => {
        if (args[7] === "claim") {
          claims++;
          if (["before exec", "destruction failure"].includes(scenario)) throw new Error("Synthetic launch failure");
          docker(args);
          if (scenario === "damaged marker") docker(["exec", "--user", "postgres", id, "sh", "-ec", 'printf damaged > "$1"', "damage", args[10]]);
          throw new Error("Synthetic timeout after successful Docker exec");
        }
        reads++;
        if (scenario === "unreadable marker") throw new Error("Synthetic marker read failure");
        return docker(args);
      }),
      destroy: container => {
        destroys++;
        if (scenario === "destruction failure") throw new Error("Synthetic Docker removal failure");
        destroyContainer(container);
      },
    });
    if (scenario === "after publication") {
      await run;
      assert(exists());
      await assert.rejects(runIsolated("migrate", proof, { destroy: () => assert.fail("Losing caller attempted destruction") }), /already consumed by another caller/u);
      assert(exists());
      assert.equal(destroys, 0);
    } else {
      await assert.rejects(run, scenario === "destruction failure" ? /consumption result unknown.*destruction could not be verified/u : /consumption result unknown/u);
      assert.equal(destroys, 1);
      assert.equal(exists(), scenario === "destruction failure");
    }
    assert.equal(claims, 1);
    assert.equal(reads, 1);
    console.log(`Consumption fault verified: ${scenario}`);
  });
}

await withContainer(async ({ id, proof }) => {
  // Terminate the real container after proof consumption, before DDL.
  const { consumeContainer } = await import("./disposable.mjs");
  await assert.rejects(runIsolated("migrate", proof, { consume: (container, identifier) => {
    const outcome = consumeContainer(container, identifier);
    docker(["stop", id]);
    return outcome;
  } }), /verification failed/u);
  const replay = spawnSync(process.execPath, [runner, ...migrationArgs], { env: proof, encoding: "utf8" });
  assert.equal(replay.status, 1);
  assert.equal(replay.stdout, "");
});
await withContainer(async ({ id, proof }) => {
  const { verifyContainer } = await import("./disposable.mjs");
  let verifications = 0;
  await assert.rejects(runIsolated("migrate", proof, { verify: (proofEnv, expected) => {
    // The fifth lifecycle check happens after COMMIT, before the runner reports success.
    if (++verifications === 5) throw new Error("Synthetic post-commit lifecycle check failure");
    return verifyContainer(proofEnv, expected);
  } }), /migration result unknown/u);
  assert.equal(verifications, 5);
  assert.equal(docker(["container", "ls", "-aq", "--filter", `id=${id}`]), "", "Unknown result must destroy the instance");
  const replay = spawnSync(process.execPath, [runner, ...migrationArgs], { env: proof, encoding: "utf8" });
  assert.equal(replay.status, 1);
  assert.equal(replay.stdout, "");
});
console.log("B3-2 foundation: empty database, single execution, isolated identities, permissions, interruption and unknown commit verified.");
