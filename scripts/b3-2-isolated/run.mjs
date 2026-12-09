import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { verifyContainer, consumeContainer, destroyContainer } from "./disposable.mjs";
import { applyMigrations, assertIdentity, identityQuery } from "./migrate.mjs";
import { isolationPaths } from "./paths.mjs";
import { readIsolatedTarget } from "./target.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const prismaCli = fileURLToPath(new URL("../../node_modules/prisma/build/index.js", import.meta.url));
const prismaConfig = isolationPaths.config;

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
    const { rows: [identity] } = await client.query(identityQuery);
    return identity;
  } finally {
    await client.end();
  }
}

export async function runIsolated(command, env, { probe = readDatabaseIdentity, spawn = spawnSync, verify = verifyContainer, consume = consumeContainer, discover, destroy = destroyContainer } = {}) {
  if (!["check", "validate", "generate", "migrate"].includes(command)) {
    throw new Error("B3-2 accepts only check, validate, generate or isolated migrate");
  }
  const { url, expected } = readIsolatedTarget(env);

  // These Prisma commands only validate local files or generate a client.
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
    assertIdentity(actual, expected);
  }
  function checkLifecycle() {
    if (verify(proofEnv, expected) !== containerId) throw new Error("B3-2 disposable instance changed during verification");
  }
  if (command === "migrate") {
    let consumed = false;
    try {
      await applyMigrations(url, expected, checkLifecycle, async () => {
        await consume(containerId, expected.systemIdentifier);
        consumed = true;
      }, discover);
    } catch (error) {
      // A losing concurrent caller has not consumed the proof and must not kill the winner.
      if (consumed) {
        try { destroy(containerId); } catch { throw new Error(`${error.message} Automatic destruction could not be verified.`); }
      }
      throw error;
    }
    return;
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
    if (command === "migrate" && (extra.length !== 2 || extra[0] !== "--config" || pathToFileURL(extra[1]).href !== pathToFileURL(prismaConfig).href)) {
      throw new Error("B3-2 migrate requires explicit --config prisma/b3-2-isolated/prisma.config.ts");
    }
    if (command !== "migrate" && extra.length) throw new Error("B3-2 runner does not accept additional arguments");
    await runIsolated(command, process.env);
    if (command === "migrate") console.log("B3-2 isolated migrations committed");
    if (command === "check") console.log("B3-2 isolated database identity verified");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
