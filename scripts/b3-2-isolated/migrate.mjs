import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { foundationMigration, isolationPaths, migrationRole } from "./paths.mjs";

export const identityQuery = `
  SELECT db.datname::text AS database, session_user::text AS "user",
    control.system_identifier::text AS "systemIdentifier",
    pg_catalog.current_setting('server_version_num') AS "serverVersion",
    pg_catalog.shobj_description(db.oid, 'pg_database') AS marker
  FROM pg_catalog.pg_database AS db
  CROSS JOIN pg_catalog.pg_control_system() AS control
  WHERE db.datname = pg_catalog.current_database()`;

export function assertIdentity(actual, expected) {
  if (!actual || !/^16\d{4}$/u.test(actual.serverVersion) || ["database", "user", "systemIdentifier", "marker"].some(key => actual[key] !== expected[key])) {
    throw new Error("B3-2 isolated database identity could not be verified");
  }
}

// The checked session is the write session. Never launch another client with write credentials.
export async function applyFoundation(url, expected, checkLifecycle, consume) {
  if (expected.user !== migrationRole) throw new Error("B3-2 migration requires the dedicated migration login");
  const sql = await readFile(join(isolationPaths.migrations, foundationMigration, "migration.sql"), "utf8");
  if (sql.split(/\r?\n/u, 1)[0] !== "-- B3-2-ISOLATED-MIGRATION") throw new Error("Missing isolated migration marker");
  const checksum = createHash("sha256").update(sql).digest("hex");
  const client = new pg.Client({ connectionString: url, ssl: false, connectionTimeoutMillis: 5000,
    statement_timeout: 20_000, query_timeout: 25_000, options: "-c search_path=pg_catalog" });
  let connectionLost = false;
  client.on("error", () => { connectionLost = true; });
  let phase = "verification";
  let connected = false;
  let step = "target";
  try {
    await client.connect();
    connected = true;
    await client.query("BEGIN");
    assertIdentity((await client.query(identityQuery)).rows[0], expected);
    checkLifecycle();
    await consume();
    checkLifecycle();
    assertIdentity((await client.query(identityQuery)).rows[0], expected);
    const { rows: [role] } = await client.query(`SELECT r.rolsuper AS superuser, r.rolcreaterole AS role_admin,
      r.rolcreatedb AS database_admin, r.rolreplication AS replication, r.rolbypassrls AS bypass,
      pg_catalog.pg_has_role(session_user, 'b3_2_table_owner', 'MEMBER') AS table_member
      FROM pg_catalog.pg_roles r WHERE r.rolname = session_user`);
    if (!role?.table_member || role.superuser || role.role_admin || role.database_admin || role.replication || role.bypass) throw new Error("Invalid isolated migration role");
    phase = "migration";
    step = "empty database check";
    // pg_depend records the namespace dependency of public objects, including
    // routines, operators, types and other objects outside pg_class.
    const { rows: [{ empty }] } = await client.query(`SELECT
      NOT EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
        AND nspname !~ '^pg_(toast|temp_[0-9]+|toast_temp_[0-9]+)$')
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend WHERE refclassid = 'pg_catalog.pg_namespace'::pg_catalog.regclass
        AND refobjid = 'public'::pg_catalog.regnamespace)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql') AS empty`);
    if (!empty) throw new Error("Isolated database is not empty");
    step = "history";
    await client.query("CREATE SCHEMA b32_migration_history");
    await client.query("CREATE TABLE b32_migration_history.applied (name text PRIMARY KEY, checksum text NOT NULL)");
    step = "foundation DDL";
    await client.query(sql);
    step = "history registration";
    await client.query("RESET ROLE");
    await client.query("INSERT INTO b32_migration_history.applied VALUES ($1, $2)", [foundationMigration, checksum]);
    checkLifecycle();
    phase = "commit";
    const commit = await client.query("COMMIT");
    if (commit.command !== "COMMIT") throw new Error("Incomplete isolated commit");
    assertIdentity((await client.query(identityQuery)).rows[0], expected);
    checkLifecycle();
    if (connectionLost) throw new Error("Isolated session disconnected");
  } catch (error) {
    if (phase === "commit") throw new Error("B3-2 migration result unknown. Discard the isolated instance. Do not retry.");
    const rolledBack = connected && await client.query("ROLLBACK").then(() => true, () => false);
    if (!rolledBack && phase === "migration") throw new Error("B3-2 migration result unknown. Discard the isolated instance. Do not retry.");
    const code = /^[0-9A-Z]{5}$/u.test(error?.code ?? "") ? ` (${error.code}${/^\d+$/u.test(error.position ?? "") ? `, SQL position ${error.position}` : ""})` : "";
    const permission = /^permission denied for (?:schema|relation|table|database) [a-z_][a-z_0-9]*$/u.test(error?.message ?? "") ? ` ${error.message}` : "";
    throw new Error(`B3-2 ${phase} failed${code} at ${step}.${permission} Discard the isolated instance. Do not retry.`);
  } finally { await client.end().catch(() => undefined); }
}
