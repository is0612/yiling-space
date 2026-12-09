import pg from "pg";
import { discoverMigrations } from "./migration-source.mjs";
import { migrationRole } from "./paths.mjs";

class HistoryError extends Error {}

export function pendingMigrations(migrations, history) {
  if (!history.length || history.length > migrations.length) throw new HistoryError("Missing or unknown isolated migration history");
  for (const [index, row] of history.entries()) {
    if (row.name !== migrations[index].name) throw new HistoryError("Missing, duplicate or out-of-order isolated migration history");
    if (row.checksum !== migrations[index].checksum) throw new HistoryError("Isolated migration checksum mismatch");
  }
  return migrations.slice(history.length);
}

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
export async function applyMigrations(url, expected, checkLifecycle, consume, discover = discoverMigrations) {
  if (expected.user !== migrationRole) throw new Error("B3-2 migration requires the dedicated migration login");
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
    step = "migration source";
    const migrations = await discover();
    step = "history lookup";
    const { rows: [{ present }] } = await client.query("SELECT to_regnamespace('b32_migration_history') IS NOT NULL AS present");
    let pending = migrations;
    let hasPosition = !present;
    if (present) {
      await client.query("LOCK TABLE b32_migration_history.applied IN ACCESS EXCLUSIVE MODE");
      const { rows: [{ ordered }] } = await client.query(`SELECT EXISTS (
        SELECT FROM pg_catalog.pg_attribute WHERE attrelid = 'b32_migration_history.applied'::regclass
        AND attname = 'position' AND NOT attisdropped) AS ordered`);
      const { rows } = await client.query(`SELECT name, checksum FROM b32_migration_history.applied${ordered ? ' ORDER BY position' : ''}`);
      if (!ordered && rows.length !== 1) throw new Error("Invalid legacy isolated migration history");
      pending = pendingMigrations(migrations, rows);
      if (!ordered && pending.length) {
        await client.query("ALTER TABLE b32_migration_history.applied ADD COLUMN position integer NOT NULL DEFAULT 1 UNIQUE CHECK (position > 0)");
        await client.query("ALTER TABLE b32_migration_history.applied ALTER COLUMN position DROP DEFAULT");
      }
      hasPosition = ordered || pending.length > 0;
      if (ordered) {
        const { rows: [{ contiguous }] } = await client.query(`SELECT NOT EXISTS (
          SELECT FROM (SELECT position, row_number() OVER (ORDER BY position) AS n
            FROM b32_migration_history.applied) h WHERE position IS DISTINCT FROM n) AS contiguous`);
        if (!contiguous) throw new Error("Invalid isolated migration history positions");
      }
    } else {
      step = "empty database check";
      // pg_depend includes namespace objects outside pg_class.
      const { rows: [{ empty }] } = await client.query(`SELECT
        NOT EXISTS (SELECT FROM pg_catalog.pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
          AND nspname !~ '^pg_(toast|temp_[0-9]+|toast_temp_[0-9]+)$')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend WHERE refclassid = 'pg_catalog.pg_namespace'::pg_catalog.regclass
          AND refobjid = 'public'::pg_catalog.regnamespace)
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql') AS empty`);
      if (!empty) throw new Error("Isolated database is not empty");
      step = "history creation";
      await client.query("CREATE SCHEMA b32_migration_history");
      await client.query("CREATE TABLE b32_migration_history.applied (name text PRIMARY KEY, checksum text NOT NULL, position integer NOT NULL UNIQUE CHECK (position > 0))");
    }
    let position = migrations.length - pending.length;
    for (const { name, sql, checksum } of pending) {
      step = `DDL for ${name}`;
      // SPI rejects transaction commands, so a migration cannot commit or roll back the runner's batch.
      let tag = "$b32_migration$";
      while (sql.includes(tag)) tag = tag.replace(/\$$/u, "_x$");
      const body = `BEGIN EXECUTE ${tag}${sql}${tag}; END;`;
      let wrapper = "$b32_runner$";
      while (body.includes(wrapper)) wrapper = wrapper.replace(/\$$/u, "_x$");
      await client.query(`DO ${wrapper}${body}${wrapper} LANGUAGE plpgsql`);
      step = `history registration for ${name}`;
      await client.query("RESET ROLE; SET LOCAL search_path = pg_catalog");
      await client.query("INSERT INTO b32_migration_history.applied (name, checksum, position) VALUES ($1, $2, $3)", [name, checksum, ++position]);
    }
    const { rows: finalHistory } = await client.query(`SELECT name, checksum FROM b32_migration_history.applied${hasPosition ? ' ORDER BY position' : ''}`);
    if (pendingMigrations(migrations, finalHistory).length) throw new Error("Incomplete isolated migration history");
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
    const diagnostic = error instanceof HistoryError ? ` ${error.message}.` : permission;
    throw new Error(`B3-2 ${phase} failed${code} at ${step}.${diagnostic} Discard the isolated instance. Do not retry.`);
  } finally { await client.end().catch(() => undefined); }
}
