import { AsyncLocalStorage } from "node:async_hooks";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { superviseMemoryWorker } from "./memory-worker-supervisor.mjs";

// Translate only the supervisor's listen and owner probe inside a fixture namespace.
// The first owner binds port 0 itself; no probe socket is closed before the real owner binds.
// Contenders and takeover still bind the same endpoint and use the real wire signature.
const lockScope = new AsyncLocalStorage();
const createServer = net.createServer;
const connect = net.connect;
net.connect = (options, ...args) => {
  const fixture = lockScope.getStore();
  return connect(fixture ? { ...options, port: fixture.port } : options, ...args);
};
net.createServer = (...args) => {
  const server = createServer(...args);
  const fixture = lockScope.getStore();
  if (!fixture) return server;
  const listen = server.listen;
  server.listen = (port, host, listening) => {
    assert.ok(Number.isInteger(port));
    assert.equal(host, "127.0.0.1");
    return listen.call(server, fixture.port ?? 0, host, () => {
      fixture.port ??= server.address().port;
      listening();
    });
  };
  return server;
};
const start = (fixture, options) => lockScope.run(fixture, () => superviseMemoryWorker(options));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (condition) => {
  const deadline = Date.now() + 5_000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, "timed out waiting for fake Worker");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const optionsFor = root => ({
  root, env: { ...process.env, YILING_WORKER_DISABLED: "0" },
  args: ["-e", "setInterval(()=>{},1000)"], retryMs: 30, maxRetryMs: 100, stopMs: 500,
});
async function assertReleased(port) {
  const probe = createServer();
  probe.listen(port, "127.0.0.1");
  await once(probe, "listening");
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
}

if (process.argv[2] === "--fake-owner") {
  let pid;
  const owner = await start({}, { ...optionsFor(process.argv[3]), log: row => { if (row.event === "worker-started") pid = row.pid; } });
  process.send({ pid, port: owner.lockPort() });
} else {
  try { await testSupervisor(); } finally { net.createServer = createServer; net.connect = connect; }
}

async function testSupervisor() {
  const root = await mkdtemp(path.join(os.tmpdir(), "yiling-worker-test-"));
  const instances = [];
  const logs = [];
  const options = { ...optionsFor(root), log: entry => logs.push(entry) };
  const manage = async (fixture, overrides) => {
    const instance = await start(fixture, { ...options, ...overrides });
    instances.push(instance);
    return instance;
  };
  try {
    const mainLock = {};
    const first = await manage(mainLock);
    assert.equal(first.owned(), true);
    assert.equal(first.lockPort(), mainLock.port);
    const firstPid = logs.find(row => row.event === "worker-started").pid;
    await waitFor(() => alive(firstPid));
    const second = await manage(mainLock);
    assert.equal(second.owned(), false);
    assert.equal(logs.filter(row => row.event === "worker-started").length, 1, "second launcher must reuse owner");
    const halfOpen = net.connect({ host: "127.0.0.1", port: mainLock.port, allowHalfOpen: true });
    try {
      halfOpen.setTimeout(5_000, () => halfOpen.destroy(new Error("lock signature timed out")));
      await once(halfOpen, "data");
      const stoppingFirst = first.stop();
      assert.equal(first.stop(), stoppingFirst, "concurrent stop calls must share one cleanup operation");
      await stoppingFirst;
    } finally { halfOpen.destroy(); }
    await waitFor(() => second.owned());
    assert.equal(second.lockPort(), mainLock.port, "standby must take over the same endpoint");
    await waitFor(() => !alive(firstPid));
    const secondPid = logs.filter(row => row.event === "worker-started").at(-1).pid;
    process.kill(secondPid, "SIGKILL");
    await waitFor(() => logs.filter(row => row.event === "worker-started").length >= 3);
    const restartedPid = logs.filter(row => row.event === "worker-started").at(-1).pid;
    assert.ok(alive(restartedPid), "crashed fake Worker should restart");
    await second.stop();
    await waitFor(() => !alive(restartedPid));
    await assertReleased(mainLock.port);

    const lockA = {}, lockB = {};
    const databaseA = await manage(lockA, { identityKey: "synthetic-instance-a" });
    const databaseB = await manage(lockB, { identityKey: "synthetic-instance-b" });
    const duplicateA = await manage(lockA, { identityKey: "synthetic-instance-a" });
    assert.equal(databaseA.owned(), true);
    assert.equal(databaseB.owned(), true, "different databases in the same checkout need independent Workers");
    assert.notEqual(lockA.port, lockB.port);
    assert.equal(duplicateA.owned(), false, "the same database namespace must still deduplicate");
    await assert.rejects(manage(lockA, { identityKey: "synthetic-instance-b" }), /EADDRINUSE/u,
      "an unrelated identity on the same endpoint must still fail closed");
    await duplicateA.stop(); await databaseA.stop(); await databaseB.stop();
    await assertReleased(lockA.port);
    await assertReleased(lockB.port);

    const disabled = await manage({}, { env: { YILING_WORKER_DISABLED: "1" } });
    assert.equal(disabled.disabled, true); assert.equal(disabled.owned(), false);
    await disabled.stop();
    const failures = [];
    const failedLock = {};
    const failed = await manage(failedLock, { command: path.join(root, "missing-node"), log: row => failures.push(row) });
    await waitFor(() => failures.filter(row => row.event === "worker-restarting").length >= 2);
    await failed.stop();
    await assertReleased(failedLock.port);

    const owner = spawn(process.execPath, [fileURLToPath(import.meta.url), "--fake-owner", root], {
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    const exited = once(owner, "exit");
    let orphanPid;
    try {
      const [info] = await Promise.race([
        once(owner, "message", { signal: AbortSignal.timeout(5_000) }),
        exited.then(() => assert.fail("fake owner exited before reporting its lock")),
      ]);
      orphanPid = info.pid;
      assert.ok(alive(orphanPid));
      const standby = await manage({ port: info.port });
      assert.equal(standby.owned(), false, "parent and spawned owner must use the same endpoint");
      await standby.stop();
      owner.kill("SIGKILL");
      await exited;
      await waitFor(() => !alive(orphanPid));
      await assertReleased(info.port);
    } finally {
      if (owner.exitCode === null && owner.signalCode === null) owner.kill("SIGKILL");
      await exited;
      if (orphanPid && alive(orphanPid)) process.kill(orphanPid, "SIGKILL");
    }
    console.log("PASS: Worker supervisor real lock isolation, deduplication, takeover, crash recovery, shutdown, opt-out, spawn errors and killed-parent cleanup (fake Workers only).");
  } finally {
    try {
      const results = await Promise.allSettled(instances.map(instance => instance.stop()));
      const failures = results.filter(result => result.status === "rejected");
      if (failures.length) throw new AggregateError(failures.map(result => result.reason), "Worker supervisor fixture cleanup failed");
    } finally { await rm(root, { recursive: true, force: true }); }
  }
}
