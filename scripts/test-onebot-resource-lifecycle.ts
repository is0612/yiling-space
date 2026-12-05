import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createOnebotAdapterCleanup, OnebotAdapterCleanupError, removeOwnedOnebotAdapterMarker } from "../server/utils/channel-adapter/onebot/adapter-cleanup";
import { createResourceKey, ResourceLedger, type ResourceDriver, type ResourceHandle, type ResourceKey, type ResourceLifecyclePolicy } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { ResourceCleanupScheduler, readResourceLifecyclePolicy, type ResourceTimers } from "../server/utils/channel-adapter/onebot/resource-cleanup-scheduler";
import { runOnebotAdapterLoop } from "../server/utils/channel-adapter/onebot/runner";

type Timer = { kind: "wake" | "patrol"; callback: () => void; due: number; ms: number; active: boolean };

function fakeClock() {
  let time = 0;
  const entries: Timer[] = [];
  const faults = { wake: 0, patrol: 0, unrefPatrol: 0, cancelPatrol: 0, unrefWake: 0, cancelWake: 0, now: 0 };
  let duringPatrolUnref = () => {};
  function register(kind: Timer["kind"], callback: () => void, ms: number) {
    if (faults[kind] > 0) { faults[kind] -= 1; throw new Error(`${kind}-registration`); }
    const timer = { kind, callback, ms, due: time + ms, active: true };
    entries.push(timer);
    return {
      unref() {
        if (kind === "patrol") duringPatrolUnref();
        const name = kind === "patrol" ? "unrefPatrol" : "unrefWake";
        if (faults[name] > 0) { faults[name] -= 1; throw new Error(`${kind}-unref`); }
      },
      cancel() {
        const name = kind === "patrol" ? "cancelPatrol" : "cancelWake";
        if (faults[name] > 0) { faults[name] -= 1; throw new Error(`${kind}-cancel`); }
        timer.active = false;
      },
    };
  }
  const timers: ResourceTimers = {
    wake: (cb, ms) => register("wake", cb, ms),
    patrol: (cb, ms) => register("patrol", cb, ms),
  };
  return {
    now() {
      if (faults.now > 0) { faults.now -= 1; throw new Error("patrol-read-interrupted"); }
      return time;
    },
    timers, faults, entries,
    onPatrolUnref(fn: () => void) { duringPatrolUnref = fn; },
    advance(ms: number) {
      const until = time + ms;
      while (true) {
        const timer = entries.filter((entry) => entry.active && entry.due <= until).sort((a, b) => a.due - b.due)[0];
        if (!timer) break;
        time = timer.due;
        if (timer.kind === "wake") timer.active = false;
        else timer.due += timer.ms;
        timer.callback();
      }
      time = until;
    },
  };
}

const testLimits: ResourceLifecyclePolicy = {
  capacity: 12, usageHigh: 12, usageLow: 8, cleanupHigh: 8, cleanupLow: 4,
  batchSize: 2, retryMinMs: 10, retryMaxMs: 40, patrolMs: 25, finalPassMs: 5,
};

type Physical = { owner: symbol; mode?: "before" | "after" | "inspect"; ended?: boolean };

function fixture(options: {
  limits?: Partial<ResourceLifecyclePolicy>;
  index?: Map<ResourceHandle, symbol>;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
} = {}) {
  const clock = fakeClock();
  const limits = { ...testLimits, ...options.limits };
  const entries = new Map<object, Physical>();
  const deliveries = new WeakMap<object, Physical>();
  const cleanups: object[] = [];
  let duringClear = () => {};
  const canRepair = new WeakSet<object>();
  const driver: ResourceDriver = {
    inspect({ key, owner, kind }) {
      const entry = kind === "delivery" ? deliveries.get(key) : entries.get(key);
      if (!entry) return "absent";
      if (entry.owner !== owner) return "other-owner";
      if (entry.mode === "inspect") throw new Error("inspect-interrupted");
      return entry.ended ? "complete" : "owned";
    },
    clear({ key, owner, kind }) {
      cleanups.push(key);
      duringClear();
      const entry = kind === "delivery" ? deliveries.get(key) : entries.get(key);
      if (entry?.mode === "before") throw new Error("clear-interrupted-before-write");
      if (kind !== "delivery") entries.delete(key);
      else if (entry || canRepair.has(key)) deliveries.set(key, { owner, ended: true });
      if (entry?.mode === "after") throw new Error("clear-interrupted-after-write");
      return "attempted";
    },
  };
  const ledger = new ResourceLedger({ limits, now: clock.now, drivers: { identity: driver, delivery: driver }, compensationIndex: options.index });
  const scheduler = new ResourceCleanupScheduler(ledger, limits, { now: clock.now, timers: clock.timers, wait: options.wait });
  const shutdown = new AbortController();
  const owner = Symbol("original");
  function reserve(key: ResourceKey | (() => void), units = 1, who = owner) {
    return ledger.reserve(who, [typeof key === "function" ? { key, units, kind: "delivery" } : { key, units, kind: "identity" }]);
  }
  function publish(key: ResourceKey | (() => void), mode?: Physical["mode"]) {
    const handles = reserve(key);
    assert.ok(handles);
    assert.equal(ledger.publish(owner, handles, () => {
      if (typeof key === "function") deliveries.set(key, { owner, mode });
      else entries.set(key, { owner, mode });
      return true;
    }), true);
    return handles[0]!;
  }
  return { clock, ledger, scheduler, shutdown, owner, entries, deliveries, canRepair, cleanups, reserve, publish, onClear(fn: () => void) { duringClear = fn; } };
}

test("atomic capacity reservation, duplicates, and single release", async () => {
  const f = fixture({ limits: { capacity: 4, usageHigh: 4, usageLow: 2, cleanupHigh: 3, cleanupLow: 1 } });
  const a = createResourceKey();
  assert.equal(f.reserve(a), null);
  await f.scheduler.start(f.shutdown.signal);
  const request = { kind: "identity", key: a, units: 1 } as const;
  assert.equal(f.ledger.reserve(f.owner, [request, request]), null);
  assert.equal(f.ledger.snapshot().used, 0);
  const handle = f.reserve(a, 3)![0]!;
  assert.equal(f.reserve(a, 1, Symbol("other")), null);
  assert.equal(f.reserve(createResourceKey(), 2), null);
  assert.equal(f.ledger.inspect("identity", a), "preparing");
  assert.equal(f.ledger.end(Symbol("other"), handle), "not-owner");
  assert.equal(f.ledger.end(f.owner, handle), "complete");
  assert.equal(f.ledger.end(f.owner, handle), "complete");
  assert.equal(f.ledger.snapshot().completed, 1);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.publish(f.owner, [handle], () => { assert.fail("stale reservation"); }), false);
});

for (const stage of ["records", "ending", "pressure", "receipt"] as const) {
  test(`completion receipt waits for ${stage} even when the operation mutates before throwing`, async t => {
    const f = fixture({ limits: { capacity: 1, usageHigh: 1, usageLow: 0, cleanupHigh: 1, cleanupLow: 0 } });
    await f.scheduler.start(f.shutdown.signal);
    const key = createResourceKey();
    const handle = f.publish(key);
    const internal = f.ledger as unknown as {
      records: Map<ResourceHandle, unknown>; ending: Map<ResourceHandle, unknown>;
      completed: WeakMap<ResourceHandle, symbol>; updatePressure(): void;
    };
    const originalPressure = internal.updatePressure;
    let faults = 0;
    const fail = () => { faults++; throw new Error(`fixture ${stage} failed after write`); };
    let observedEarlyReceipt: boolean | undefined;
    const fault = stage === "receipt" ? t.mock.method(internal.completed, "set", (h, owner) => {
      WeakMap.prototype.set.call(internal.completed, h, owner);
      observedEarlyReceipt = f.ledger.isCleanupComplete(f.owner, handle);
      fail();
    }) : stage === "pressure" ? t.mock.method(internal, "updatePressure", () => {
      pressure();
      if (!internal.records.has(handle)) fail();
    }) : t.mock.method(internal[stage], "delete", (h: ResourceHandle) => {
      Map.prototype.delete.call(internal[stage], h);
      if (h === handle) {
        observedEarlyReceipt = f.ledger.isCleanupComplete(f.owner, handle);
        fail();
      }
    });
    function pressure() { originalPressure.call(internal); }
    assert.equal(f.ledger.end(f.owner, handle), "transferred");
    assert.equal(f.ledger.isCleanupComplete(f.owner, handle), false);
    assert.equal(internal.records.has(handle), true);
    assert.equal(internal.ending.has(handle), true);
    assert.equal(f.ledger.inspect("identity", key), "ended");
    assert.equal(f.ledger.snapshot().used, 1);
    assert.equal(f.ledger.snapshot().pendingUnits, 1);
    assert.equal(f.ledger.snapshot().completed, 0);
    assert.equal(f.ledger.snapshot().degraded, true);
    assert.equal(f.ledger.end(f.owner, handle), "transferred");
    assert.equal(faults, 1, "repeat end does not bypass backoff");
    if (stage !== "pressure") assert.equal(observedEarlyReceipt, false, "receipt stays hidden during a fallible write");
    f.clock.advance(10);
    assert.equal(faults, 2);
    assert.equal(f.ledger.isCleanupComplete(f.owner, handle), false);
    fault.mock.restore();
    f.clock.advance(30);
    assert.equal(f.ledger.isCleanupComplete(f.owner, handle), true);
    assert.equal(f.ledger.isCleanupComplete(Symbol("other"), handle), false);
    assert.equal(f.ledger.end(f.owner, handle), "complete");
    assert.equal(f.ledger.snapshot().used, 0);
    assert.equal(f.ledger.snapshot().pendingUnits, 0);
    assert.equal(f.ledger.snapshot().completed, 1);
    assert.equal(f.ledger.snapshot().degraded, false);
    assert.deepEqual(f.cleanups, [key], "physical resource cleanup must not run twice");
    f.scheduler.finish();
  });
}

test("an unused reservation's index failure does not interrupt owner shutdown", async () => {
  class FaultyIndex extends Map<ResourceHandle, symbol> {
    blocked?: ResourceHandle;
    failed = 0;
    observeFailure?: () => void;
    override delete(handle: ResourceHandle): boolean {
      if (handle === this.blocked) {
        this.failed += 1;
        this.observeFailure?.();
        throw new Error("unused-reservation-index-delete");
      }
      return super.delete(handle);
    }
  }
  const index = new FaultyIndex();
  const f = fixture({ index });
  await f.scheduler.start(f.shutdown.signal);
  const keys = Array.from({ length: 3 }, () => createResourceKey());
  const handles = f.ledger.reserve(f.owner, keys.map((key, n) => ({ kind: "identity", key, units: n + 2 })))!;
  assert.equal(handles.length, 3);
  index.set(handles[0]!, f.owner); // Inject an auxiliary entry that cannot yet be retired.
  index.blocked = handles[0];
  let statesAtFailure: string[] | undefined;
  index.observeFailure = () => { statesAtFailure = keys.map((key) => f.ledger.inspect("identity", key)); };
  f.clock.faults.wake = 4; // Recovery must be driven by the independently registered patrol.
  assert.doesNotThrow(() => f.ledger.endOwner(f.owner));
  assert.equal(index.failed, 1);
  assert.deepEqual(statesAtFailure, ["ended", "ended", "ended"]);
  assert.equal(f.ledger.inspect("identity", keys[0]!), "ended");
  assert.equal(f.ledger.inspect("identity", keys[1]!), "never-published");
  assert.equal(f.ledger.inspect("identity", keys[2]!), "never-published");
  assert.equal(f.ledger.publish(f.owner, [handles[0]!], () => assert.fail("ended reservation published")), false);
  assert.equal(f.ledger.snapshot().active, 0);
  assert.equal(f.ledger.snapshot().used, 2);
  assert.equal(f.ledger.snapshot().pendingUnits, 2);
  assert.equal(f.ledger.snapshot().completed, 2);
  assert.equal(f.ledger.snapshot().wakeupFailed, true);

  index.blocked = undefined;
  f.clock.advance(testLimits.patrolMs);
  assert.equal(index.size, 0);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.snapshot().pendingUnits, 0);
  assert.equal(f.ledger.snapshot().completed, 3);
  assert.deepEqual(f.cleanups, []);
  f.clock.advance(testLimits.patrolMs);
  assert.equal(f.ledger.snapshot().completed, 3);
});

test("partial publication and failed rollback keep only unfinished resources charged", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const a = createResourceKey();
  const b = createResourceKey();
  const c = createResourceKey();
  const handles = f.ledger.reserve(f.owner, [a, b, c].map((key) => ({ kind: "identity", key, units: 1 })))!;
  assert.throws(() => f.ledger.publish(f.owner, handles, () => {
    f.entries.set(a, { owner: f.owner, mode: "before" });
    f.entries.set(b, { owner: f.owner, mode: "after" });
    assert.equal(f.ledger.inspect("identity", a), "preparing");
    throw new Error("partial-publication");
  }), /partial-publication/);
  assert.equal(f.ledger.inspect("identity", a), "ended");
  assert.equal(f.entries.has(b), false);
  assert.equal(f.ledger.snapshot().used, 1);
  assert.equal(f.ledger.snapshot().completed, 2);
  assert.equal(f.ledger.end(f.owner, handles[0]!), "transferred");
  assert.deepEqual(f.cleanups, [a, b]);
  f.entries.get(a)!.mode = undefined;
  f.clock.advance(10);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.inspect("identity", a), "never-published");
});

test("handoff failures before and after indexing are repaired without a new end", async () => {
  for (const position of ["before", "after"] as const) {
    let broken = true;
    class FaultyIndex extends Map<ResourceHandle, symbol> {
      override set(key: ResourceHandle, owner: symbol) {
        if (broken && position === "before") throw new Error("before-index-write");
        super.set(key, owner);
        if (broken) throw new Error("after-index-write");
        return this;
      }
    }
    const index = new FaultyIndex();
    const f = fixture({ index });
    await f.scheduler.start(f.shutdown.signal);
    const a = createResourceKey();
    const handle = f.publish(a, "before");
    assert.equal(f.ledger.end(f.owner, handle), "pending");
    assert.equal(index.has(handle), position === "after");
    assert.equal(f.ledger.snapshot().untransferred, 1);
    assert.equal(f.ledger.snapshot().queued, 0);
    broken = false;
    f.clock.advance(10);
    assert.equal(f.ledger.snapshot().queued, 1);
    assert.equal(index.size, 1);
    index.clear(); // Inspect the exact authoritative record and rebuild its index on the next due poll.
    f.clock.advance(20);
    assert.equal(index.size, 1);
    f.entries.get(a)!.mode = undefined;
    f.clock.advance(40);
    assert.equal(index.size, 0);
    assert.equal(f.ledger.snapshot().used, 0);
    assert.equal(f.ledger.snapshot().completed, 1);
  }
});

test("an interrupted item does not block siblings and stale ownership does not clear new resources", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const a = createResourceKey();
  f.publish(a, "inspect");
  const b = createResourceKey();
  f.publish(b);
  const seen: string[] = [];
  f.onClear(() => {
    seen.push(f.ledger.inspect("identity", a));
    f.ledger.endOwner(f.owner);
  });
  f.ledger.endOwner(f.owner);
  assert.deepEqual(seen, ["ended"]);
  assert.equal(f.entries.has(b), false);
  assert.equal(f.ledger.inspect("identity", b), "ended");
  assert.equal(f.reserve(b), null);
  assert.equal(f.ledger.snapshot().used, 1);
  const other = Symbol("new-owner");
  f.entries.set(a, { owner: other });
  f.clock.advance(10);
  assert.equal(f.entries.get(a)?.owner, other);
  assert.deepEqual(f.cleanups, [b]);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("a missing previously published delivery remains closed and counts until repaired", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const sender = () => {};
  const handle = f.publish(sender);
  f.deliveries.delete(sender);
  assert.equal(f.ledger.end(f.owner, handle), "transferred");
  assert.equal(f.ledger.inspect("delivery", sender), "ended");
  assert.equal(f.ledger.snapshot().used, 1);
  f.canRepair.add(sender);
  f.clock.advance(10);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.inspect("delivery", sender), "ended");
  assert.equal(f.reserve(sender), null);
});

test("patrol repairs first wake registration failure and renewal failure without activity", async () => {
  for (const renewal of [false, true]) {
    const f = fixture();
    await f.scheduler.start(f.shutdown.signal);
    const key = createResourceKey();
    const handle = f.publish(key, "before");
    if (!renewal) f.clock.faults.wake = 1;
    f.ledger.end(f.owner, handle);
    if (renewal) {
      f.clock.faults.wake = 1;
      f.clock.advance(10);
      assert.equal(f.ledger.snapshot().nextDue, 30);
    }
    assert.equal(f.ledger.snapshot().wakeupFailed, true);
    assert.equal(f.reserve(createResourceKey()), null);
    f.entries.get(key)!.mode = undefined;
    f.clock.advance(40);
    assert.equal(f.ledger.snapshot().used, 0);
    assert.equal(f.ledger.snapshot().wakeupFailed, false);
    assert.ok(f.reserve(createResourceKey()));
  }
});

test("a failed wake candidate stays bounded and stale callbacks cannot claim a resource", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const key = createResourceKey();
  const handle = f.publish(key, "before");
  f.clock.faults.unrefWake = 1;
  f.clock.faults.cancelWake = 3;
  f.ledger.end(f.owner, handle);
  const old = f.clock.entries.find((entry) => entry.kind === "wake")!;
  f.clock.advance(10);
  assert.deepEqual(f.cleanups, [key]);
  f.entries.get(key)!.mode = undefined;
  f.clock.advance(15);
  old.callback();
  assert.deepEqual(f.cleanups, [key, key]);
  assert.equal(f.ledger.snapshot().completed, 1);
});

test("one failed patrol iteration leaves the independent patrol able to settle work", async () => {
  const f = fixture({ limits: { retryMinMs: 40 } });
  await f.scheduler.start(f.shutdown.signal);
  const key = createResourceKey();
  const handle = f.publish(key, "before");
  f.clock.faults.wake = 5;
  f.ledger.end(f.owner, handle);
  f.entries.get(key)!.mode = undefined;
  f.clock.faults.now = 1;
  f.clock.advance(25);
  assert.equal(f.ledger.snapshot().wakeupFailed, true);
  assert.equal(f.ledger.snapshot().used, 1);
  f.clock.advance(25);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.snapshot().wakeupFailed, false);
  assert.equal(f.scheduler.finish().lastPatrolAt, 50);
});

test("start loop waits and retries before first reconciliation, with only one active patrol", async () => {
  const waits: Array<{ ms: number; resume: () => void }> = [];
  const f = fixture({ wait: (ms) => new Promise<void>((resume) => waits.push({ ms, resume })) });
  f.clock.faults.patrol = 6;
  f.clock.faults.unrefPatrol = 1;
  let reconciles = 0;
  const loop = runOnebotAdapterLoop({
    signal: f.shutdown.signal, resources: f.scheduler,
    reconcile: async () => { reconciles += 1; f.shutdown.abort(); },
    onReconcileError: () => assert.fail("unexpected reconcile error"),
  });
  assert.equal(await f.scheduler.start(f.shutdown.signal), false);
  for (const [i, delay] of [1000, 2000, 4000, 8000, 16000, 30000, 30000].entries()) {
    assert.equal(waits[i]?.ms, delay);
    assert.equal(reconciles, 0);
    assert.equal(f.reserve(createResourceKey()), null);
    f.clock.entries[0]?.callback();
    waits[i]!.resume();
    await Promise.resolve();
  }
  await loop;
  assert.equal(reconciles, 1);
  assert.equal(f.clock.entries.filter((entry) => entry.active).length, 1);
  assert.equal(f.clock.entries[0]?.active, false);
  f.clock.entries[0]!.callback();
  assert.equal(f.scheduler.finish().lastPatrolAt, null);
});

test("startup cannot retry an unconfirmed cancellation or a failed independent wait", async () => {
  for (const cancelFails of [false, true]) {
    let waits = 0;
    const f = fixture({ wait: async () => { waits += 1; throw new Error("wait-registration"); } });
    f.clock.faults.unrefPatrol = 1;
    f.clock.faults.cancelPatrol = cancelFails ? 2 : 0;
    await assert.rejects(runOnebotAdapterLoop({
      signal: f.shutdown.signal, resources: f.scheduler,
      reconcile: async () => assert.fail("should not reconcile"),
      onReconcileError: () => assert.fail("unexpected reconcile error"),
    }), cancelFails ? /patrol-cancel/ : /wait-registration/);
    assert.equal(waits, cancelFails ? 0 : 1);
    assert.equal(f.reserve(createResourceKey()), null);
    assert.equal(f.clock.entries.length, 1);
    f.clock.entries[0]!.callback();
    const summary = f.scheduler.finish();
    assert.equal(summary.lastPatrolAt, null);
    assert.equal(summary.patrolCancellationUnconfirmed, cancelFails);
    assert.equal(summary.completed, 0);
  }
});

test("stop during patrol registration and during backoff leaves admission closed", async () => {
  for (const duringRegistration of [false, true]) {
    const f = fixture({ wait: (_ms, signal) => new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true })) });
    if (duringRegistration) f.clock.onPatrolUnref(() => f.shutdown.abort());
    else f.clock.faults.patrol = 1;
    const start = f.scheduler.start(f.shutdown.signal);
    f.scheduler.stopAdmission();
    f.shutdown.abort();
    assert.equal(await start, false);
    assert.equal(f.reserve(createResourceKey()), null);
    assert.equal(f.clock.entries.filter((entry) => entry.active).length, 0);
  }
});

test("bounded fairness, exponential cap, and two pressure thresholds", async () => {
  const f = fixture({ limits: { capacity: 5, usageHigh: 5, usageLow: 2, cleanupHigh: 3, cleanupLow: 1, batchSize: 1 } });
  await f.scheduler.start(f.shutdown.signal);
  const keys = Array.from({ length: 5 }, () => createResourceKey());
  for (const key of keys) f.publish(key, "before");
  assert.equal(f.reserve(createResourceKey()), null);
  f.ledger.endOwner(f.owner);
  f.clock.advance(10);
  assert.equal(f.cleanups.length, 6);
  f.clock.advance(4);
  assert.deepEqual(f.cleanups.slice(5, 10), keys);
  f.clock.advance(120);
  assert.equal(f.ledger.snapshot().longestRetryMs, 40);
  assert.equal(f.ledger.snapshot().used, 5);
  for (const key of keys.slice(0, 3)) f.entries.get(key)!.mode = undefined;
  f.clock.advance(45);
  assert.equal(f.ledger.snapshot().used, 2);
  assert.equal(f.reserve(createResourceKey()), null);
  f.entries.get(keys[3]!)!.mode = undefined;
  f.clock.advance(45);
  assert.equal(f.ledger.snapshot().used, 1);
  assert.ok(f.reserve(createResourceKey()));
});

test("shutdown retains active and unfinished work, rejects late publication, and is idempotent", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const unfinished = f.publish(createResourceKey(), "before");
  f.ledger.end(f.owner, unfinished);
  f.publish(createResourceKey());
  const late = f.reserve(createResourceKey())!;
  f.scheduler.stopAdmission();
  assert.equal(f.reserve(createResourceKey()), null);
  const summary = f.scheduler.finish();
  assert.equal(summary.used, 3);
  assert.equal(summary.active, 2);
  assert.equal(summary.queued, 1);
  assert.equal(summary.completed, 0);
  assert.equal(f.ledger.publish(f.owner, late, () => assert.fail("sealed publisher")), false);
  assert.deepEqual(f.scheduler.finish(), summary);
  f.clock.advance(100);
  assert.equal(f.ledger.snapshot().used, 3);
});

test("shutdown reentering publication cannot reopen a prepared resource", async () => {
  const f = fixture();
  await f.scheduler.start(f.shutdown.signal);
  const key = createResourceKey();
  const handles = f.reserve(key)!;
  assert.equal(f.ledger.publish(f.owner, handles, () => {
    f.entries.set(key, { owner: f.owner, mode: "before" });
    f.scheduler.stopAdmission();
    f.ledger.endOwner(f.owner);
    assert.equal(f.scheduler.finish().used, 1);
    return true;
  }), false);
  assert.equal(f.ledger.inspect("identity", key), "ended");
  assert.equal(f.ledger.snapshot().queued, 1);
});

const shutdownSteps = ["stop-admission", "runner-stop", "resource-finish", "database-disconnect", "remove-SIGINT", "remove-SIGTERM"] as const;

function adapterCleanupFixture(faults: readonly string[] = [], summary = {
  used: 0, patrolCancellationUnconfirmed: false, wakeCancellationUnconfirmed: false,
}) {
  const calls: string[] = [];
  const errors = new Map(faults.map((step) => [step, new Error(step)]));
  function visit(step: string): void {
    calls.push(step);
    const error = errors.get(step);
    if (error) throw error;
  }
  const cleanup = createOnebotAdapterCleanup({
    stopAdmission: () => visit("stop-admission"),
    stopRunner: async () => visit("runner-stop"),
    finishResources: () => { visit("resource-finish"); return summary; },
    disconnect: async () => visit("database-disconnect"),
    removeSignalListener: (signal) => visit(`remove-${signal}`),
    markStopped: () => visit("mark-stopped"),
  });
  return { calls, errors, cleanup };
}

test("adapter attempts every independent cleanup step and propagates its original failure", async () => {
  for (const failedStep of [...shutdownSteps, "mark-stopped"]) {
    const f = adapterCleanupFixture([failedStep]);
    await assert.rejects(f.cleanup.finish(), (error: unknown) => {
      assert.ok(error instanceof OnebotAdapterCleanupError);
      assert.deepEqual(error.steps, [failedStep]);
      assert.deepEqual(error.errors, [f.errors.get(failedStep)]);
      return true;
    });
    const expected = failedStep === "mark-stopped" ? [...shutdownSteps, failedStep] : shutdownSteps;
    assert.deepEqual(f.calls, expected);
  }
});

test("repeated signals share a failed runner stop and finalization keeps multiple causes", async () => {
  const failedSteps = ["runner-stop", "resource-finish", "database-disconnect", "remove-SIGINT"];
  const f = adapterCleanupFixture(failedSteps);
  const stop = f.cleanup.requestStop();
  assert.equal(f.cleanup.requestStop(), stop);
  await assert.rejects(stop, (error: unknown) => error === f.errors.get("runner-stop"));
  const finish = f.cleanup.finish();
  assert.equal(f.cleanup.finish(), finish);
  await assert.rejects(finish, (error: unknown) => {
    assert.ok(error instanceof OnebotAdapterCleanupError);
    assert.deepEqual(error.steps, failedSteps);
    assert.deepEqual(error.errors, failedSteps.map((step) => f.errors.get(step)));
    return true;
  });
  assert.deepEqual(f.calls, shutdownSteps);
});

test("unfinished resources and unconfirmed timers retain the marker and fail shutdown", async () => {
  for (const summary of [
    { used: 2, patrolCancellationUnconfirmed: false, wakeCancellationUnconfirmed: false },
    { used: 0, patrolCancellationUnconfirmed: true, wakeCancellationUnconfirmed: false },
    { used: 0, patrolCancellationUnconfirmed: false, wakeCancellationUnconfirmed: true },
  ]) {
    const initial = { ...summary };
    const f = adapterCleanupFixture([], Object.freeze(summary));
    await assert.rejects(f.cleanup.finish(), (error: unknown) => {
      assert.ok(error instanceof OnebotAdapterCleanupError);
      assert.deepEqual(error.steps, ["resource-finish"]);
      return true;
    });
    assert.deepEqual(f.calls, shutdownSteps);
    assert.deepEqual(summary, initial);
  }
  const normal = adapterCleanupFixture();
  await normal.cleanup.finish();
  assert.deepEqual(normal.calls, [...shutdownSteps, "mark-stopped"]);
  const failedMain = adapterCleanupFixture();
  await failedMain.cleanup.finish(false);
  assert.deepEqual(failedMain.calls, shutdownSteps);
});

test("marker removal requires the exact claimed contents and tolerates a missing marker", () => {
  const dir = mkdtempSync(join(tmpdir(), "onebot-cleanup-"));
  const file = join(dir, "adapter.json");
  const claim = JSON.stringify({ pid: 1, startedAt: "first" });
  try {
    for (const replacement of [JSON.stringify({ pid: 2, startedAt: "first" }), JSON.stringify({ pid: 1, startedAt: "second" })]) {
      writeFileSync(file, replacement);
      removeOwnedOnebotAdapterMarker(file, claim);
      assert.equal(readFileSync(file, "utf8"), replacement);
    }
    writeFileSync(file, claim);
    removeOwnedOnebotAdapterMarker(file, undefined);
    assert.equal(readFileSync(file, "utf8"), claim);
    removeOwnedOnebotAdapterMarker(file, claim);
    assert.equal(existsSync(file), false);
    assert.doesNotThrow(() => removeOwnedOnebotAdapterMarker(file, claim));
  } finally {
    if (existsSync(file)) unlinkSync(file);
    rmdirSync(dir);
  }
});

test("production tuning is explicit and validates capacity and timer bounds", () => {
  assert.equal(readResourceLifecyclePolicy(undefined), undefined);
  assert.deepEqual(readResourceLifecyclePolicy(JSON.stringify(testLimits)), testLimits);
  assert.throws(() => readResourceLifecyclePolicy("{}"), /invalid resource limits/);
  assert.throws(() => readResourceLifecyclePolicy(JSON.stringify({ ...testLimits, cleanupLow: testLimits.cleanupHigh })), /inconsistent resource limits/);
  assert.throws(() => readResourceLifecyclePolicy(JSON.stringify({ ...testLimits, patrolMs: 2 ** 31 })), /invalid resource lifecycle duration/);
});
