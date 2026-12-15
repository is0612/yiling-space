// B0 runs only against containers created by this invocation. Never read a project URL.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import {
  consumeContainer, containerKey, dataDir, destroyContainer, docker,
  imageTag, startKey, verifyContainer, waitForPostgres,
} from "./disposable.mjs";
import { testB0 } from "./test-b0.mjs";

for (const key of Object.keys(process.env)) {
  if (/^(?:PG|YILING_B3_2_ISOLATED_)|^(?:DATABASE_URL|DIRECT_URL)$/iu.test(key)) delete process.env[key];
}

export async function runCase({ negative = false, run = negative ? "negative" : "positive", experiment }) {
  const marker = `yiling-b3-2-isolated:${randomBytes(16).toString("hex")}`;
  const label = `yiling.b32.disposable=${marker}`;
  const secrets = [];
  const records = [];
  const password = () => {
    const value = randomBytes(32).toString("hex");
    secrets.push(value);
    return value;
  };
  const bootstrap = password();
  let failure;
  async function step(code, identity, expected, action, state = "00000", label) {
    let actual, error;
    try { actual = await action(); } catch (cause) { error = cause; }
    const local = identity === "docker" || code.endsWith(".end");
    const sqlstate = error instanceof pg.DatabaseError ? error.code : error || local ? "n/a" : "00000";
    const ok = state === "00000" ? !error : error instanceof pg.DatabaseError && sqlstate === state
      && (!label || error.message === label);
    const record = { run, code, identity, expected, state: local ? "n/a" : state, sqlstate,
      actual: ok ? actual ?? (error ? "denied" : "verified") : error ? "failed" : "unexpected success" };
    if (label) {
      record.expectedLabel = label;
      record.label = ["identity_context", "session_not_allowed", "proof_mismatch", "plan_state", "empty_plan",
        "missing_seal", "set_mismatch"]
        .find(value => value === error?.message) ?? "unrecognized";
    }
    if (!ok) record.location = error?.stack?.match(/(?:test-proof-head-helper|proof-probe-source|test-ordinary-chain|ordinary-chain-source|test-ordinary-update-delete|ordinary-update-delete-source)\.mjs:\d+/u)?.[0];
    records.push(record);
    if (!ok) {
      failure ??= record;
      throw error ?? new Error("Unexpected success");
    }
  }

  const owned = () => docker(["container", "ls", "-aq", "--no-trunc", "--filter", `label=${label}`]);
  let id;
  try {
    await step("B00", "docker", "pinned image, tmpfs, loopback", () => {
      id = docker(["run", "--pull", "never", "--rm", "-d", "--label", label, "--tmpfs", dataDir,
        "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD", imageTag,
        "-c", "log_statement=none", "-c", "log_min_error_statement=panic"], undefined, { POSTGRES_PASSWORD: bootstrap });
      assert.match(id, /^[0-9a-f]{64}$/u);
      assert.equal(owned(), id);
      const info = docker(["image", "inspect", "--format", "{{.Id}} {{.Os}}/{{.Architecture}}", imageTag]);
      return { imageTag, info };
    });
    let target, proof;
    await step("B01", "postgres/local", "16.15 / 160015 and isolated lifecycle", async () => {
      const [version, number] = await waitForPostgres(id);
      const systemIdentifier = docker(["exec", "--user", "postgres", id, "psql", "-XAt", "-d", "postgres",
        "-c", "SELECT system_identifier FROM pg_catalog.pg_control_system()"]);
      assert.match(systemIdentifier, /^[1-9]\d+$/u);
      target = { marker, systemIdentifier, host: "127.0.0.1", port: Number(docker(["port", id, "5432/tcp"]).split(":").at(-1)) };
      assert(Number.isInteger(target.port) && target.port > 0 && target.port <= 65535);
      proof = { [containerKey]: id, [startKey]: docker(["inspect", "--format", "{{.State.StartedAt}}", id]) };
      verifyContainer(proof, target);
      assert.equal(consumeContainer(id, systemIdentifier), "owned");
      verifyContainer(proof, target);
      return { version, number, id, systemIdentifier, marker, startedAt: proof[startKey] };
    });
    await testB0({ target, bootstrap, password, step, negative, experiment });
    await step("B90", "docker", "unchanged lifecycle", () => { verifyContainer(proof, target); });
  } finally {
    try {
      if (id) {
        await step("B91", "docker", "no credentials in captured logs", () => {
          assert.equal(owned(), id);
          const logs = spawnSync("docker", ["logs", id], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
          assert.equal(logs.status, 0);
          const output = logs.stdout + logs.stderr + JSON.stringify(records);
          assert(!secrets.some(value => output.includes(value)) && !/SCRAM-SHA-256\$|postgres(?:ql)?:\/\//iu.test(output));
        });
      }
    } finally {
      try {
        await step("B92", "docker", "owned container absent", () => {
          // A launch timeout can lose stdout. Only reclaim the unique random label of this run.
          const remaining = owned();
          if (remaining) {
            assert.match(remaining, /^[0-9a-f]{64}$/u);
            if (id) assert.equal(remaining, id);
            destroyContainer(remaining);
          }
          assert.equal(owned(), "");
          if (id) assert.equal(docker(["container", "ls", "-aq", "--no-trunc", "--filter", `id=${id}`]), "");
        });
      } finally {
        for (const record of records) {
          const line = JSON.stringify(record);
          if (secrets.some(value => line.includes(value))) throw new Error("Unsafe evidence");
          console.log(line);
        }
        if (failure) console.error("First unexpected step:", run, failure.code, failure.identity, failure.sqlstate);
      }
    }
  }
}
