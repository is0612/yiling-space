import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTick } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  createOnebotCapabilityRuntime, getCurrentCapabilityTurn, onebotCapabilityResourceDrivers, type TurnIdentity,
} from "../server/utils/channel-adapter/onebot/capability-turn";
import {
  type CapabilityIdentity, type OnebotCapabilityRoute,
} from "../server/utils/channel-adapter/onebot/capability-identity";
import { resolveOnebotEvent, type OnebotHandlers, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { ResourceCleanupScheduler } from "../server/utils/channel-adapter/onebot/resource-cleanup-scheduler";
import { ResourceLedger, type ResourceDriver, type ResourceHandle } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";

const ownerA = "10001";
const ownerB = "10002";
const bot = "20001";
const group = "30001";
const route = {
  id: "connection", platform: "qq-onebot", accountQq: bot,
  bindings: [{ id: "binding", characterId: "character", routingKey: "*" }],
} satisfies OnebotCapabilityRoute;

function message(channel: "group" | "private", author = ownerA, id = "100", groupId = group, selfId: string | null = bot) {
  const event = resolveOnebotEvent({
    post_type: "message", message_type: channel, message_id: id, user_id: author, self_id: selfId ?? undefined,
    group_id: channel === "group" ? groupId : undefined, message: "test",
  });
  assert.ok(event);
  return event;
}

function configuration() {
  return {
    id: route.id, platform: route.platform, status: "CONNECTED", platformAccountKey: bot,
    metadata: { ownerQq: ownerA }, kind: "HUMAN" as "HUMAN" | "UNKNOWN" | "AI",
    characterBindings: route.bindings.map(binding => ({
      ...binding, character: { modelConfig: {
        voiceEnabled: true, imageEnabled: true, allowGroupImageGeneration: false,
        imageUnderstanding: true, allowGroupVision: true, voiceTranscribe: true, allowGroupAsr: true,
      } },
    })),
  };
}

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

function mockIngress(t: TestContext, connection: OnebotCapabilityRoute = route) {
  let handlers: OnebotHandlers | undefined;
  const abort = new AbortController();
  const record: OnebotConnectionRecord = {
    id: connection.id, platform: connection.platform, accountQq: connection.accountQq,
    config: { wsUrl: "ws://127.0.0.1:1", httpUrl: "http://127.0.0.1:1" },
    replyOnlyWhenMentioned: false, groupAnnouncementEnabled: false, ownerQq: "", ownerName: "",
    snowlumaPassword: "", bindings: [],
  };
  const supervisor = superviseOnebotConnection({
    record, signal: abort.signal, log() {}, handleEvent: async () => ({}),
    async connect(_config, incoming) {
      handlers = incoming;
      return () => {};
    },
  });
  assert.ok(handlers);
  const { onMessage } = handlers;
  t.after(async () => {
    abort.abort();
    await supervisor;
  });
  return (host: OnebotResolvedEvent) => { void onMessage(host); };
}

async function fixture(t: TestContext, options: {
  read?: () => Promise<ReturnType<typeof configuration>>;
  compensationIndex?: Map<ResourceHandle, symbol>;
  identityDriver?: ResourceDriver;
  capacity?: number;
  ledgerNow?: (now: number) => number;
} = {}) {
  const config = configuration();
  let now = 0;
  let patrol: (() => void) | undefined;
  const capacity = options.capacity ?? 32;
  const policy = {
    capacity, usageHigh: capacity, usageLow: 0, cleanupHigh: capacity, cleanupLow: 0,
    batchSize: 10, retryMinMs: 5, retryMaxMs: 20, patrolMs: 10, finalPassMs: 20,
  };
  const ledger = new ResourceLedger({
    limits: policy, now: () => options.ledgerNow?.(now) ?? now,
    drivers: { ...onebotCapabilityResourceDrivers, identity: options.identityDriver ?? onebotCapabilityResourceDrivers.identity },
    compensationIndex: options.compensationIndex,
  });
  const resources = new ResourceCleanupScheduler(ledger, policy, {
    now: () => now, timers: {
      wake: () => ({ unref() {}, cancel() {} }),
      patrol(callback) {
        patrol = callback;
        return { unref() {}, cancel() { patrol = undefined; } };
      },
    },
  });
  const prismaGlobal = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
  const previousPrisma = prismaGlobal.__yilingPrisma;
  type DatabaseFixture = ReturnType<typeof configuration>;
  type TransactionFixture = {
    platformConnection: { findUnique: () => Promise<Omit<DatabaseFixture, "kind">> };
    character: { findUnique: () => Promise<DatabaseFixture["characterBindings"][number]["character"] | null> };
    externalIdentity: { findUnique: () => Promise<{ kind: DatabaseFixture["kind"] }> };
  };
  prismaGlobal.__yilingPrisma = {
    async $transaction<T>(read: (tx: TransactionFixture) => Promise<T>) {
      const { kind, ...connection } = options.read ? await options.read() : config;
      return read({
        platformConnection: { findUnique: async () => connection },
        character: { findUnique: async () => connection.characterBindings[0]?.character ?? null },
        externalIdentity: { findUnique: async () => ({ kind }) },
      });
    },
  };
  t.after(() => { prismaGlobal.__yilingPrisma = previousPrisma; });
  const runtime = createOnebotCapabilityRuntime(ledger);
  const deliver = mockIngress(t);
  assert.equal(await resources.start(new AbortController().signal), true);
  t.after(() => { resources.finish(); });
  function prepare(host = message("group"), snapshot: CapabilityIdentity["entrySnapshot"] = {}) {
    deliver(host);
    const identity = runtime.deriveIdentity(route, host, snapshot);
    assert.ok(identity);
    return { identity, host };
  }
  function begin(...entries: { identity: CapabilityIdentity }[]) {
    const control = runtime.beginTurn(entries.map(entry => entry.identity));
    assert.ok(control);
    return control;
  }
  return {
    ...runtime, config, prepare, begin, ledger, deliver,
    patrolAt(ms: number) { now = ms; assert.ok(patrol); patrol(); },
  };
}

for (const channel of ["group", "private"] as const) {
  test(`2A-01 ${channel}: the receiving connection owns a message without self_id`, async t => {
    const f = await fixture(t);
    const otherRoute = {
      id: "other-connection", platform: route.platform, accountQq: "20002",
      bindings: [{ id: "other-binding", characterId: "other-character", routingKey: "*" }],
    };
    const otherDeliver = mockIngress(t, otherRoute);
    const host = message(channel, ownerA, "100", group, null);
    f.deliver(host);
    otherDeliver(host);
    assert.equal(f.deriveIdentity(otherRoute, host), null, "a later delivery cannot replace the original connection");
    assert.equal(f.deriveIdentity(route, message(channel)), null, "parsing alone does not establish a receiving connection");
    const entry = f.prepare(host);
    const { turn } = f.begin(entry);
    await turn.run(async () => {
      const bound = await turn.bindIdentity(entry.identity, host);
      assert.equal(bound?.association.connectionId, route.id);
      assert.equal(bound?.association.characterId, route.bindings[0]!.characterId);
      assert.equal(bound?.isOwner, true);
    });
  });

  test(`N1 ${channel}: owner A becomes non-owner and owner B gains authority at bind`, async t => {
    const f = await fixture(t);
    const former = f.prepare(message(channel, ownerA), { isOwner: true, kind: "HUMAN" });
    const next = f.prepare(message(channel, ownerB, "101"), { isOwner: false, kind: "UNKNOWN" });
    const formerTurn = f.begin(former);
    const nextTurn = f.begin(next);
    f.config.metadata.ownerQq = ownerB;
    await formerTurn.turn.run(async () => {
      const bound = await formerTurn.turn.bindIdentity(former.identity, former.host);
      assert.ok(bound);
      assert.equal(bound.isOwner, false);
      assert.equal(formerTurn.turn.authorize(bound, "tts"), "identity_denied");
      assert.equal(formerTurn.turn.authorize(bound, "image"), "switch_disabled");
      assert.equal(formerTurn.turn.authorize(bound, "vision"), "eligible");
      assert.equal(formerTurn.turn.authorize(bound, "asr"), "eligible");
    });
    await nextTurn.turn.run(async () => {
      const bound = await nextTurn.turn.bindIdentity(next.identity, next.host);
      assert.ok(bound);
      assert.equal(bound.isOwner, true);
      assert.equal(bound.association.authorKey, ownerB);
      assert.equal(nextTurn.turn.authorize(bound, "tts"), "eligible");
      assert.equal(nextTurn.turn.authorize(bound, "image"), "eligible");
    });
  });

  test(`N1 ${channel}: disabled connection and read failure never use an owner snapshot`, async t => {
    const current = configuration();
    let databaseUnavailable = false;
    const f = await fixture(t, { read: async () => {
      if (databaseUnavailable) throw new Error("database unavailable");
      return current;
    } });
    const disabled = f.prepare(message(channel), { isOwner: true });
    const failed = f.prepare(message(channel, ownerA, "101"), { isOwner: true, kind: "HUMAN" });
    const control = f.begin(disabled, failed);
    const { turn } = control;
    await turn.run(async () => {
      current.status = "DISABLED";
      assert.equal(await turn.bindIdentity(disabled.identity, disabled.host), null);
      current.status = "CONNECTED";
      databaseUnavailable = true;
      assert.equal(await turn.bindIdentity(failed.identity, failed.host), null);
      assert.equal(turn.authorize(failed.identity as unknown as TurnIdentity, "tts"), "unbound_identity");
    });
  });
}

test("identity and entry diagnostic are frozen; plain and cloned inputs cannot bind or authorize", async t => {
  const f = await fixture(t);
  const host = message("group", ownerB);
  const snapshot = { isOwner: true, kind: "HUMAN" as const };
  assert.equal(f.deriveIdentity(route, { ...host }, snapshot), null);
  const entry = f.prepare(host, snapshot);
  assert.ok(Object.isFrozen(entry.identity));
  assert.ok(Object.isFrozen(entry.identity.association));
  assert.ok(Object.isFrozen(entry.identity.entrySnapshot));
  assert.equal(Reflect.set(entry.identity.association, "authorKey", ownerA), false);
  snapshot.isOwner = false;
  assert.equal(entry.identity.entrySnapshot.isOwner, true);
  assert.equal(f.deriveIdentity(route, host), null);
  assert.equal(f.beginTurn([{ ...entry.identity }]), null);
  f.config.kind = "UNKNOWN";
  const { turn } = f.begin(entry);
  await turn.run(async () => {
    assert.equal(await turn.bindIdentity({ ...entry.identity }, host), null);
    assert.equal(turn.authorize(entry.identity as unknown as TurnIdentity, "vision"), "unbound_identity");
    const bound = await turn.bindIdentity(entry.identity, host);
    assert.ok(bound && Object.isFrozen(bound));
    assert.deepEqual([bound.isOwner, bound.kind, bound.kindConfirmed], [false, "UNKNOWN", false]);
    assert.equal(turn.authorize(bound, "vision"), "identity_denied");
    assert.equal(turn.authorize({ ...bound, isOwner: true, kindConfirmed: true }, "tts"), "unbound_identity");
  });
});

test("exact host, source message, role binding, connection and conversation must still match", async t => {
  const current = configuration();
  const f = await fixture(t, { read: async () => current });
  const entry = f.prepare();
  const otherGroup = f.prepare(message("group", ownerA, "102", "30002"));
  const otherChannel = f.prepare(message("private", ownerA, "103"));
  assert.equal(f.beginTurn([entry.identity, otherGroup.identity]), null);
  assert.equal(f.beginTurn([entry.identity, otherChannel.identity]), null);
  const { turn } = f.begin(entry);
  await turn.run(async () => {
    assert.equal(await turn.bindIdentity(entry.identity, message("group")), null);
    assert.equal(await turn.bindIdentity(otherGroup.identity, otherGroup.host), null);
    const source = entry.host.messageId;
    entry.host.messageId = "999";
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    entry.host.messageId = source;
    current.id = "another-connection";
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    current.id = route.id;
    current.platformAccountKey = "29999";
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    current.platformAccountKey = bot;
    const [defaultBinding] = current.characterBindings;
    assert.ok(defaultBinding);
    current.characterBindings.push({ ...defaultBinding, id: "other-binding", routingKey: group });
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    current.characterBindings.pop();
    current.characterBindings.push({ ...defaultBinding, id: "other-default" });
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    current.characterBindings.pop();
    defaultBinding.characterId = "another-character";
    assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
    defaultBinding.characterId = "character";
    assert.ok(await turn.bindIdentity(entry.identity, entry.host));
  });
});

test("owners and classification come from binding, while switches stay fixed within the turn", async t => {
  const f = await fixture(t);
  const first = f.prepare();
  const second = f.prepare(message("group", ownerB, "101"));
  const { turn } = f.begin(first, second);
  await turn.run(async () => {
    f.config.kind = "UNKNOWN";
    const a = await turn.bindIdentity(first.identity, first.host);
    assert.ok(a);
    assert.deepEqual([a.isOwner, a.kind, a.kindConfirmed], [true, "UNKNOWN", false]);
    f.config.metadata.ownerQq = ownerB;
    f.config.kind = "AI";
    const config = f.config.characterBindings[0]!.character.modelConfig;
    config.voiceEnabled = false;
    const b = await turn.bindIdentity(second.identity, second.host);
    assert.ok(b);
    assert.deepEqual([b.isOwner, b.kind, b.kindConfirmed], [true, "AI", false]);
    assert.equal(turn.authorize(b, "tts"), "identity_denied");
    assert.equal(turn.authorize(a, "tts"), "eligible");
  });
});

test("created, running and ended transitions are synchronous and end is idempotent", async t => {
  const f = await fixture(t);
  const entry = f.prepare();
  const control = f.begin(entry);
  const { turn } = control;
  assert.equal(control.phase, "created");
  assert.equal(await turn.bindIdentity(entry.identity, entry.host), null);
  assert.equal(f.beginTurn([entry.identity]), null);
  const gate = barrier();
  const running = turn.run(async () => {
    await gate.wait;
    assert.equal(getCurrentCapabilityTurn(), turn);
    return 42;
  });
  assert.equal(control.phase, "running");
  assert.equal(getCurrentCapabilityTurn(), null);
  await assert.rejects(turn.run(() => assert.fail("duplicate work")), /only run once/);
  assert.equal(control.phase, "running");
  assert.equal(f.ledger.snapshot().used, 2);
  gate.release();
  assert.equal(await running, 42);
  assert.equal(control.phase, "ended");
  control.end();
  control.end();
  await assert.rejects(turn.run(() => assert.fail("reopened work")), /only run once/);
  assert.equal(f.beginTurn([entry.identity]), null);
  assert.equal(f.ledger.snapshot().completed, 2);
});

test("nested turn ends only the rejected turn, even across runtimes", async t => {
  const f = await fixture(t);
  const otherRuntime = createOnebotCapabilityRuntime(f.ledger);
  const outer = f.begin(f.prepare());
  const host = message("group", ownerB, "101");
  f.deliver(host);
  const identity = otherRuntime.deriveIdentity(route, host);
  assert.ok(identity);
  assert.equal(f.beginTurn([identity]), null);
  const nested = otherRuntime.beginTurn([identity]);
  assert.ok(nested);
  await outer.turn.run(async () => {
    await assert.rejects(nested.turn.run(() => assert.fail("nested work")), /nested/);
    assert.equal(nested.phase, "ended");
    assert.equal(getCurrentCapabilityTurn(), outer.turn);
    assert.equal(f.ledger.snapshot().used, 2);
  });
});

test("callback failure ends the turn and only clears that turn's resources", async t => {
  const f = await fixture(t);
  const failing = f.begin(f.prepare());
  const sibling = f.begin(f.prepare(message("group", ownerB, "101")));
  const failure = new Error("injected operation failure");
  await assert.rejects(failing.turn.run(async () => { await Promise.resolve(); throw failure; }), failure);
  assert.equal(failing.phase, "ended");
  assert.equal(sibling.phase, "created");
  assert.equal(f.ledger.snapshot().used, 2);
  sibling.end();
  assert.equal(f.ledger.snapshot().used, 0);
});

test("end fails closed before a cleanup index failure; independent patrol completes the charged resource", async t => {
  let fault = true;
  let failedHandle: ResourceHandle | undefined;
  class CompensationIndex extends Map<ResourceHandle, symbol> {
    override delete(handle: ResourceHandle) {
      if (fault && (!failedHandle || failedHandle === handle)) {
        failedHandle = handle;
        super.set(handle, Symbol("injected index entry"));
        throw new Error("injected compensation-index delete failure");
      }
      return super.delete(handle);
    }
  }
  const f = await fixture(t, { compensationIndex: new CompensationIndex() });
  const a = f.prepare();
  const b = f.prepare(message("group", ownerB, "101"));
  const control = f.begin(a, b);
  await control.turn.run(async () => {
    const bound = await control.turn.bindIdentity(a.identity, a.host);
    assert.ok(bound);
    control.end();
    assert.equal(control.phase, "ended");
    assert.equal(control.turn.authorize(bound, "tts"), "inactive_turn");
    assert.equal(getCurrentCapabilityTurn(), null);
  });
  assert.equal(f.ledger.snapshot().used, 1);
  assert.equal(f.ledger.snapshot().completed, 2);
  fault = false;
  f.patrolAt(10);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.snapshot().completed, 3);
  control.end();
  assert.equal(f.ledger.snapshot().completed, 3);
});

test("failure clearing one identity retains only that reservation until patrol can clear it", async t => {
  const driver = onebotCapabilityResourceDrivers.identity;
  let fault = true;
  let failedHandle: ResourceHandle | undefined;
  const f = await fixture(t, { identityDriver: {
    ...driver,
    clear(location) {
      if (fault && (!failedHandle || failedHandle === location.handle)) {
        failedHandle = location.handle;
        throw new Error("injected identity cleanup interruption");
      }
      return driver.clear(location);
    },
  } });
  const a = f.prepare();
  const b = f.prepare(message("group", ownerB, "101"));
  const control = f.begin(a, b);
  await control.turn.run(async () => {
    const bound = await control.turn.bindIdentity(a.identity, a.host);
    assert.ok(bound);
    control.end();
    assert.equal(control.turn.authorize(bound, "tts"), "inactive_turn");
  });
  assert.equal(f.ledger.snapshot().active, 0);
  assert.equal(f.ledger.snapshot().pendingUnits, 1);
  assert.equal(f.ledger.snapshot().queued, 1);
  assert.equal(f.ledger.snapshot().completed, 2);
  fault = false;
  f.patrolAt(10);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.snapshot().completed, 3);
});

test("parallel turns isolate Promise callbacks, and a late callback cannot borrow a new turn", async t => {
  const f = await fixture(t);
  const a = f.prepare();
  const b = f.prepare(message("group", ownerA, "101"));
  const first = f.begin(a);
  const second = f.begin(b);
  const fireLate = barrier();
  const secondBound = barrier();
  let late!: Promise<void>;
  let boundA!: TurnIdentity;
  let boundB!: TurnIdentity;
  await Promise.all([
    first.turn.run(async () => {
      const bound = await first.turn.bindIdentity(a.identity, a.host);
      assert.ok(bound);
      boundA = bound;
      await secondBound.wait;
      assert.equal(getCurrentCapabilityTurn(), first.turn);
      assert.equal(first.turn.authorize(boundB, "tts"), "unbound_identity");
      late = fireLate.wait.then(() => {
        assert.equal(getCurrentCapabilityTurn(), null);
        assert.equal(first.turn.authorize(boundA, "tts"), "inactive_turn");
        assert.equal(second.turn.authorize(boundB, "tts"), "inactive_turn");
      });
    }).then(fireLate.release),
    second.turn.run(async () => {
      const bound = await second.turn.bindIdentity(b.identity, b.host);
      assert.ok(bound);
      boundB = bound;
      secondBound.release();
      await fireLate.wait;
      await late;
      assert.equal(getCurrentCapabilityTurn(), second.turn);
      assert.equal(second.turn.authorize(boundA, "tts"), "unbound_identity");
      assert.equal(second.turn.authorize(boundB, "tts"), "eligible");
    }),
  ]);
  assert.equal(getCurrentCapabilityTurn(), null);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("an in-flight binding cannot publish after end, and a concurrent bind gets refused", async t => {
  const data = configuration();
  const read = barrier();
  const f = await fixture(t, { read: async () => { await read.wait; return data; } });
  const entry = f.prepare();
  const control = f.begin(entry);
  await control.turn.run(async () => {
    const pending = control.turn.bindIdentity(entry.identity, entry.host);
    assert.equal(await control.turn.bindIdentity(entry.identity, entry.host), null);
    control.end();
    read.release();
    assert.equal(await pending, null);
  });
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2A-02: an ended turn does not retain the host while a binding query is pending", async t => {
  const collect = globalThis.gc;
  if (!collect) {
    // Keep the shared test entry unchanged and enable explicit GC only in this probe.
    await promisify(execFile)(process.execPath, [
      "--expose-gc", "--import", "tsx", "--test", "--test-name-pattern=2A-02", fileURLToPath(import.meta.url),
    ]);
    return;
  }
  const data = configuration();
  const readStarted = barrier();
  const read = barrier();
  const f = await fixture(t, { read: async () => {
    readStarted.release();
    await read.wait;
    return data;
  } });
  function startBind() {
    const entry = f.prepare();
    let host: OnebotResolvedEvent | undefined = entry.host;
    const { identity } = entry;
    const hostRef = new WeakRef(host);
    const control = f.begin(entry);
    const running = control.turn.run(() => control.turn.bindIdentity(identity, host!));
    // Drop the caller's copy before probing retention in the binding implementation.
    host = undefined;
    return { hostRef, control, running };
  }
  const { hostRef, control, running } = startBind();
  try {
    await readStarted.wait;
    control.end();
    assert.equal(f.ledger.snapshot().used, 0);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await nextTick();
      collect();
    }
    assert.equal(hostRef.deref() === undefined, true, "the pending DB read must not retain an uncharged host");
  } finally {
    read.release();
    assert.equal(await running, null);
  }
});

test("2A-03: a failed cleanup timestamp leaves ended resources discoverable by independent patrol", async t => {
  let failNext = false;
  const f = await fixture(t, { ledgerNow(now) {
    if (failNext) {
      failNext = false;
      throw new Error("injected cleanup timestamp failure");
    }
    return now;
  } });
  const control = f.begin(f.prepare());
  await assert.rejects(control.turn.run(() => { failNext = true; }), /cleanup timestamp failure/);
  assert.equal(control.phase, "ended");
  assert.equal(f.ledger.snapshot().used, 2);
  assert.equal(f.ledger.snapshot().active, 0);
  assert.equal(f.ledger.snapshot().pendingUnits, 2);
  f.patrolAt(10);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.ledger.snapshot().completed, 2);
  control.end();
  assert.equal(f.ledger.snapshot().completed, 2);
});

test("a turn is not exposed if Stage 1 cannot reserve its full resource set", async t => {
  const f = await fixture(t, { capacity: 2 });
  const a = f.prepare();
  const b = f.prepare(message("group", ownerB, "101"));
  assert.equal(f.beginTurn([a.identity, b.identity]), null);
  assert.equal(f.ledger.snapshot().used, 0);
  const control = f.begin(a);
  assert.equal(f.ledger.snapshot().used, 2);
  assert.equal(f.beginTurn([b.identity]), null);
  control.end();
  f.begin(b).end();
  assert.equal(f.ledger.snapshot().used, 0);
});
