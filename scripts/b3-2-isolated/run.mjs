import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { verifyContainer, consumeContainer } from "./disposable.mjs";
import { readIsolatedTarget } from "./target.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const prismaCli = fileURLToPath(new URL("../../node_modules/prisma/build/index.js", import.meta.url));
const prismaConfig = fileURLToPath(new URL("../../prisma/b3-2-isolated/prisma.config.ts", import.meta.url));

export async function readDatabaseIdentity(connectionString) {
  const client = new pg.Client({
    connectionString,
    ssl: false,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    options: "-c default_transaction_read_only=on -c search_path=pg_catalog",
  });
  try {
    await client.connect();
    const { rows: [identity] } = await client.query(`
      SELECT db.datname::text AS database, session_user::text AS "user",
        control.system_identifier::text AS "systemIdentifier",
        pg_catalog.current_setting('server_version_num') AS "serverVersion",
        pg_catalog.shobj_description(db.oid, 'pg_database') AS marker
      FROM pg_catalog.pg_database AS db
      CROSS JOIN pg_catalog.pg_control_system() AS control
      WHERE db.datname = pg_catalog.current_database()
    `);
    return identity;
  } finally {
    await client.end();
  }
}

export async function runIsolated(command, env, { probe = readDatabaseIdentity, spawn = spawnSync, verify = verifyContainer, consume = consumeContainer } = {}) {
  if (!["check", "validate", "generate"].includes(command)) {
    throw new Error("B3-2 Step 0 accepts only check, validate or generate");
  }
  const { url, expected } = readIsolatedTarget(env);

  // These Prisma commands only validate local files or generate a client. Step 0
  // deliberately exposes no commands that apply migrations or write to a database.
  if (command === "validate" || command === "generate") {
    const result = spawn(process.execPath, [prismaCli, command, "--config", prismaConfig], { cwd: root, env, stdio: "pipe", timeout: 60_000 });
    if (result.error || result.status !== 0) throw new Error(`B3-2 isolated Prisma ${command} failed`);
    return;
  }

  // Capture the original lifecycle once, before any asynchronous probe.
  const proofEnv = Object.freeze({ ...env });
  const containerId = verify(proofEnv, expected);
  async function checkSqlIdentity() {
    const actual = await probe(url).catch(() => undefined);
    if (!actual || !/^16\d{4}$/u.test(actual.serverVersion) || ["database", "user", "systemIdentifier", "marker"].some(key => actual[key] !== expected[key])) {
      throw new Error("B3-2 isolated database identity could not be verified");
    }
  }
  function checkLifecycle() {
    if (verify(proofEnv, expected) !== containerId) throw new Error("B3-2 disposable instance changed during verification");
  }
  await checkSqlIdentity();
  checkLifecycle();
  await consume(containerId, expected.systemIdentifier);
  checkLifecycle();
  await checkSqlIdentity();
  checkLifecycle();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command = "check", ...extra] = process.argv.slice(2);
  try {
    if (extra.length) throw new Error("B3-2 Step 0 does not accept additional arguments");
    await runIsolated(command, process.env);
    if (command === "check") console.log("B3-2 isolated database identity verified");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
