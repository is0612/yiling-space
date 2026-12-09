import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverMigrations } from "./migration-source.mjs";
import { pendingMigrations } from "./migrate.mjs";
import { foundationMigration } from "./paths.mjs";
import { destroyContainer } from "./disposable.mjs";
import { runIsolated } from "./run.mjs";

const next = "20261209000000_test_order";
const third = "20261209000001_test_tail";
const fixture = (name, body) => {
  const sql = `-- B3-2-ISOLATED-MIGRATION\n${body}`;
  return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
};

export async function testMigrationCases(withContainer) {
  const original = await discoverMigrations();
  const plan = [original[0], fixture(next, "ALTER TABLE public.b32_order ADD COLUMN second integer;"),
    fixture(third, "ALTER TABLE public.b32_order ADD COLUMN third integer;")];
  assert.deepEqual(pendingMigrations(plan, plan.slice(0, 1)), plan.slice(1));
  for (const history of [[], [plan[1]], [plan[0], plan[0]], [plan[0], plan[2]], [...plan, plan[0]]]) {
    assert.throws(() => pendingMigrations(plan, history), /isolated migration history/u);
  }
  assert.throws(() => pendingMigrations(plan, [{ ...plan[0], checksum: "wrong" }]), /checksum mismatch/u);
  const workspace = await mkdtemp(join(tmpdir(), "yiling-b32-migration-test-"));
  try {
    for (const migration of [...plan].reverse()) {
      await mkdir(join(workspace, migration.name));
      await writeFile(join(workspace, migration.name, "migration.sql"), migration.sql);
    }
    assert.deepEqual(await discoverMigrations(workspace), plan);
    await mkdir(join(workspace, "20261209000001_duplicate"));
    await writeFile(join(workspace, "20261209000001_duplicate", "migration.sql"), plan[2].sql);
    await assert.rejects(discoverMigrations(workspace), /duplicate timestamp/u);
  } finally { await rm(workspace, { recursive: true, force: true }); }

  const [, second, tail] = plan;
  const init = fixture(foundationMigration, "CREATE TABLE public.b32_order (first integer);");
  const pending = [init, second, tail];
  await withContainer(async ({ proof, seed }) => {
    await runIsolated("migrate", proof, { discover: async () => pending });
    assert.equal(seed("SELECT name || ':' || checksum FROM b32_migration_history.applied ORDER BY position"),
      pending.map(row => `${row.name}:${row.checksum}`).join("\n"));
    assert.equal(seed("SELECT first, second, third FROM public.b32_order LIMIT 0"), "");
    console.log("Migration sequence and all three ledger checksums verified");
  });
  await withContainer(async ({ proof, seed }) => {
    // Phase-one ledger shape, with the original foundation digest. The pending
    // changes are independent of foundation DDL; rerunning the first entry would fail.
    seed(`CREATE SCHEMA b32_migration_history AUTHORIZATION b3_2_migrator;
      SET ROLE b3_2_migrator;
      CREATE TABLE b32_migration_history.applied (name text PRIMARY KEY, checksum text NOT NULL);
      INSERT INTO b32_migration_history.applied VALUES ('${plan[0].name}', '${plan[0].checksum}');
      CREATE TABLE public.b32_order (first integer);
      SET ROLE b3_2_table_owner;
      CREATE TABLE public.egress_fixed_gate (sentinel integer);`);
    await runIsolated("migrate", proof, { discover: async () => plan });
    assert.equal(seed("SELECT name || ':' || checksum FROM b32_migration_history.applied ORDER BY position"),
      plan.map(row => `${row.name}:${row.checksum}`).join("\n"));
    assert.equal(seed("SELECT sentinel FROM public.egress_fixed_gate LIMIT 0"), "");
    console.log(`Legacy foundation ledger retained: ${plan[0].checksum}`);
  });
  for (const [label, rows] of [
    ["checksum drift", [{ ...init, checksum: "0".repeat(64), position: 1 }]],
    ["missing prefix entry", [{ ...init, position: 1 }, { ...tail, position: 2 }]],
    ["out-of-order positions", [{ ...second, position: 1 }, { ...init, position: 2 }]],
    ["duplicate history entry", [{ ...init, position: 1 }, { ...init, position: 2 }]],
  ]) {
    await withContainer(async ({ proof, seed }) => {
      seed(`CREATE SCHEMA b32_migration_history AUTHORIZATION b3_2_migrator;
        SET ROLE b3_2_migrator;
        CREATE TABLE b32_migration_history.applied (name text NOT NULL, checksum text NOT NULL, position integer NOT NULL);
        INSERT INTO b32_migration_history.applied VALUES ${rows.map(({ name, checksum, position }) => `('${name}', '${checksum}', ${position})`).join(",")};`);
      await assert.rejects(runIsolated("migrate", proof, { discover: async () => pending }), error => {
        assert.match(error.message, /migration failed at history lookup/u);
        assert.doesNotMatch(error.message, /Automatic destruction could not be verified/u);
        console.log(`${label}: ${error.message}`);
        return true;
      });
      assert.throws(() => seed("SELECT 1"));
      await assert.rejects(runIsolated("migrate", proof), /could not be verified/u);
    });
  }
  for (const [label, body, code] of [["DDL error", "SELECT 1 / 0;", "22012"], ["transaction control", "COMMIT;", "0A000"]]) {
    await withContainer(async ({ id, proof, seed }) => {
      await assert.rejects(runIsolated("migrate", proof, {
        discover: async () => [init, fixture(next, body), tail],
        destroy: verified => {
          assert.equal(verified, id);
          assert.equal(seed("SELECT to_regnamespace('b32_migration_history') IS NULL AND to_regclass('public.b32_order') IS NULL"), "t");
          destroyContainer(verified);
        },
      }), error => {
        assert.match(error.message, new RegExp(`migration failed \\(${code}`));
        assert.doesNotMatch(error.message, /Automatic destruction could not be verified/u);
        console.log(`${label}: ${error.message}`);
        return true;
      });
    });
  }
}
