import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTick } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  closeOnebotReplyPublication, createOnebotCapabilityRuntime, getCurrentCapabilityTurn, onebotCapabilityResourceDrivers, type TurnIdentity,
} from "../server/utils/channel-adapter/onebot/capability-turn";
import type { OnebotAuthorizedTts } from "../server/utils/channel-adapter/onebot/voice-authorization";
import {
  type CapabilityIdentity, type OnebotCapabilityRoute,
} from "../server/utils/channel-adapter/onebot/capability-identity";
import { resolveOnebotEvent, resolveOnebotGroupQuotes, resolveOnebotPokeEvent, resolveOnebotPrivateQuote, type OnebotHandlers, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";
import { readOnebotAddressedCommandText, type OnebotSegment } from "../server/utils/channel-adapter/onebot/types";
import { createOnebotAdapterCleanup } from "../server/utils/channel-adapter/onebot/adapter-cleanup";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { createGroupChatBuffer, GROUP_CHAT_DEFAULTS } from "../server/utils/channel-adapter/onebot/group-chat";
import { createOnebotConversationQueue } from "../server/utils/channel-adapter/onebot/conversation-queue";
import { runPreparedOnebotTurn, type OnebotMessageSource } from "../server/utils/channel-adapter/onebot/message-handoff";
import { createOnebotMessageHandler, createReplySender } from "../server/utils/channel-adapter/onebot/serve";
import { attachImageDescriptions, deliverChannelTurnReply, prepareChannelTurn, type ChannelReplyDelivery, type ChannelReplyOptions, type ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { createMediaVisionBudget } from "../server/utils/media-questions";
import { attachQuotedImageDescriptions, inspectLatestGeneratedImageForQuestion, isLatestImageObservationIntent, prepareLatestImageRequest, prepareQuotedImageRequests, quoteForStorage } from "../server/utils/channel-adapter/quoted-image-observation";
import { prepareA2GeneratedImageAsset } from "../server/utils/image-assets";
import type { GeneratedImageFacts } from "../server/utils/image-facts";
import { getPrisma } from "../server/utils/prisma";
import { capabilityTtlDisabled, readCapabilityTtl, type CapabilityTtl } from "../server/utils/capability-ttl";
import { buildWav } from "../server/utils/voice";
import { basename } from "node:path";
import { ResourceCleanupScheduler } from "../server/utils/channel-adapter/onebot/resource-cleanup-scheduler";
import { ResourceLedger, type ResourceDriver, type ResourceHandle } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { createOnebotRunner, startSupervisedOnebotRun } from "../server/utils/channel-adapter/onebot/runner";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";

const ownerA = "10001";
const ownerB = "10002";
const bot = "20001";
const group = "30001";
const route = {
  id: "10000000-0000-4000-8000-000000000001", platform: "qq-onebot", accountQq: bot,
  bindings: [{
    id: "10000000-0000-4000-8000-000000000002", characterId: "10000000-0000-4000-8000-000000000003", routingKey: "*",
  }],
} satisfies OnebotCapabilityRoute;
const otherRoute = {
  id: "20000000-0000-4000-8000-000000000001", platform: route.platform, accountQq: "20002",
  bindings: [{
    id: "20000000-0000-4000-8000-000000000002", characterId: "20000000-0000-4000-8000-000000000003", routingKey: "*",
  }],
} satisfies OnebotCapabilityRoute;

function message(channel: "group" | "private", author = ownerA, id = "100", groupId = group, selfId: string | null = bot) {
  const event = resolveOnebotEvent({
    post_type: "message", message_type: channel, message_id: id, user_id: author, self_id: selfId ?? undefined,
    group_id: channel === "group" ? groupId : undefined, message: "test",
  });
  assert.ok(event);
  return event;
}

function groupPoke(author = ownerB, groupId = group) {
  const event = resolveOnebotPokeEvent({ post_type: "notice", notice_type: "notify", sub_type: "poke",
    self_id: bot, user_id: author, target_id: bot, group_id: groupId });
  assert.ok(event);
  return event;
}

function configuration(connection: OnebotCapabilityRoute = route, ownerQq = ownerA) {
  return {
    id: connection.id, platform: connection.platform, status: "CONNECTED", platformAccountKey: connection.accountQq,
    metadata: { ownerQq }, kind: "HUMAN" as "HUMAN" | "UNKNOWN" | "AI",
    characterBindings: connection.bindings.map(binding => ({
      ...binding, character: { modelConfig: {
        voiceEnabled: true, imageEnabled: true, allowGroupImageGeneration: false,
        imageUnderstanding: true, allowGroupVision: true, voiceTranscribe: true, allowGroupAsr: true,
      } },
    })),
  };
}

type DatabaseFixture = ReturnType<typeof configuration>;

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

async function reach(promise: Promise<void>): Promise<void> {
  const { promise: deadline, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error("fixture checkpoint was not reached")), 2000);
  try { await Promise.race([promise, deadline]); } finally { clearTimeout(timer); }
}

function connectionRecord(connection: OnebotCapabilityRoute, ownerQq = ""): OnebotConnectionRecord {
  return {
    id: connection.id, platform: connection.platform, accountQq: connection.accountQq,
    config: { wsUrl: "ws://127.0.0.1:1", httpUrl: "http://127.0.0.1:1" },
    replyOnlyWhenMentioned: false, groupAnnouncementEnabled: false, ownerQq, ownerName: "",
    snowlumaPassword: "",
    bindings: connection.bindings.map(binding => ({
      ...binding, characterName: binding.characterId, replyWindowMinutes: 10, replyLimitPerWindow: 0,
      groupChat: GROUP_CHAT_DEFAULTS, groupChatModes: {}, replyOnlyWhenMentioned: false, storeAmbientGroupMessages: false,
    })),
  };
}

function mockIngress(t: TestContext, connection: OnebotCapabilityRoute = route) {
  let handlers: OnebotHandlers | undefined;
  const abort = new AbortController();
  const record = connectionRecord(connection);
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
  read?: () => Promise<DatabaseFixture>;
  findConnection?: (connectionId: string) => DatabaseFixture | null;
  findIdentityKind?: (authorKey: string) => DatabaseFixture["kind"] | null;
  compensationIndex?: Map<ResourceHandle, symbol>;
  identityDriver?: ResourceDriver;
  payloadDriver?: ResourceDriver;
  deliveryDriver?: ResourceDriver;
  capacity?: number;
  grantDriver?: ResourceDriver;
  grantClock?: () => number;
  ledgerNow?: (now: number) => number;
  pending?: Omit<NonNullable<Parameters<typeof createOnebotCapabilityRuntime>[1]>, "now">;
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
    drivers: {
      ...onebotCapabilityResourceDrivers,
      identity: options.identityDriver ?? onebotCapabilityResourceDrivers.identity,
      payload: options.payloadDriver ?? onebotCapabilityResourceDrivers.payload,
      grant: options.grantDriver ?? onebotCapabilityResourceDrivers.grant,
      delivery: options.deliveryDriver ?? onebotCapabilityResourceDrivers.delivery,
    },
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
  type TransactionFixture = {
    platformConnection: { findUnique: (input: { where: { id: string } }) => Promise<DatabaseFixture | null> };
    character: { findUnique: (input: { where: { id: string } }) => Promise<DatabaseFixture["characterBindings"][number]["character"] | null> };
    externalIdentity: {
      findUnique: (input: { where: { platform_platformUid: { platform: string; platformUid: string } } }) =>
        Promise<{ kind: DatabaseFixture["kind"] } | null>;
    };
  };
  prismaGlobal.__yilingPrisma = {
    async $transaction<T>(read: (tx: TransactionFixture) => Promise<T>) {
      const snapshot = options.read ? await options.read() : config;
      let connection: DatabaseFixture | null = null;
      return read({
        platformConnection: { findUnique: async ({ where }) => {
          connection = options.findConnection ? options.findConnection(where.id) : snapshot;
          return connection;
        } },
        character: { findUnique: async ({ where }) =>
          connection?.characterBindings.find(binding => binding.characterId === where.id)?.character ?? null },
        externalIdentity: { findUnique: async ({ where }) => {
          if (!connection) return null;
          const authorKey = where.platform_platformUid.platformUid;
          const kind = options.findIdentityKind
            ? options.findIdentityKind(authorKey)
            : connection.kind;
          return kind ? { kind } : null;
        } },
      });
    },
  };
  t.after(() => { prismaGlobal.__yilingPrisma = previousPrisma; });
  const runtime = createOnebotCapabilityRuntime(ledger, options.pending && { ...options.pending, now: () => now }, options.grantClock);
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
    const control = runtime.beginTurn(entries.map(entry => entry.identity), capabilityTtlDisabled);
    assert.ok(control);
    return control;
  }
  return {
    ...runtime, config, prepare, begin, ledger, deliver,
    beginTurn: (identities: Parameters<typeof runtime.beginTurn>[0], ttl: CapabilityTtl = capabilityTtlDisabled) => runtime.beginTurn(identities, ttl),
    beginCapabilityTurn: (scope: Parameters<typeof runtime.beginCapabilityTurn>[0], identities: Parameters<typeof runtime.beginCapabilityTurn>[1],
      sender: Parameters<typeof runtime.beginCapabilityTurn>[2], ttl: CapabilityTtl = capabilityTtlDisabled) => runtime.beginCapabilityTurn(scope, identities, sender, ttl),
    patrolAt(ms: number) { now = ms; assert.ok(patrol); patrol(); },
    advanceTo(ms: number) { now = ms; },
  };
}

const pendingPolicy = { ttlMs: 20, batchSize: 3, intervalMs: 10 };

for (const scenario of ["mixed", "private", "expired", "disabled", "no-url", "no-budget", "second-check", "vision-error", "closed", "settings-off", "master-switch-off"] as const) {
  test(`A1 attachment: ${scenario} uses actual per-message handoff`, async t => {
    let clockReads = 0;
    const budget = createMediaVisionBudget(scenario === "no-budget" ? 0 : 3);
    const config = configuration();
    if (scenario === "master-switch-off") config.characterBindings[0]!.character.modelConfig.imageUnderstanding = false;
    const f = await fixture(t, {
      ...(scenario === "master-switch-off" ? { read: async () => config } : {}),
      findIdentityKind: who => who === ownerB ? "HUMAN" : who === "10004" ? "AI" : "UNKNOWN",
      grantClock: () => {
        clockReads++;
        if (scenario === "second-check" && clockReads === 1) budget.consume(3);
        return scenario === "expired" && clockReads > 1 ? 30000 : 0;
      },
    });
    const channel = scenario === "private" ? "private" : "group";
    const entries = (scenario === "mixed" ? ["10003", "10004", ownerA, ownerB, ownerB, ownerB]
      : [scenario === "master-switch-off" ? ownerB : ownerA])
      .map((uid, index) => f.prepare(message(channel, uid, `a1-${index}`)));
    const rows: ChannelTurnMessage[] = entries.map(({ host }, index) => ({
      externalMessageId: host.messageId, authorOpenId: host.userId, content: index === 2 ? "[图片][图片]" : "[图片]",
      ...(scenario === "mixed" && index === 4 ? { readOnly: true as const } : {}),
      images: Array.from({ length: index === 2 ? 2 : 1 }, (_, image) => ({ url: scenario === "no-url" ? "" : `https://media.invalid/${index}-${image}` })),
    }));
    const { scope, base } = scopedSender(entries[0]!.host);
    const originals = entries.map(({ identity, host }) => ({ identity, event: host }));
    const projected = new WeakMap(rows.map((row, i) => [row, originals[i]!] as const).filter((_, i) => i !== 5));
    let afterClose = () => {};
    const gateway = t.mock.method(globalThis, "fetch", async url => {
      assert.match(String(url), /^https:\/\/gateway\.invalid\//u);
      return confirmedSend();
    });
    const describe = t.mock.fn(async (refs: Array<{ url: string }>) => {
      if (scenario === "vision-error") throw new Error("mock provider rejected");
      return refs.map(() => "合成描述");
    });
    const debit = t.mock.method(budget, "consume");
    const reply = runPreparedOnebotTurn({ runtime: f, ttl: scenario === "disabled" ? capabilityTtlDisabled : grantTtl,
      connectionId: scope.connectionId, originals, projected }, rows,
    { ...scope, externalConversationId: scope.conversationKey, eventType: channel === "group" ? "GROUP_MESSAGE" : "PRIVATE_MESSAGE" }, async (turn, getIdentity) => {
      assert.ok(turn && getIdentity);
      const authority = { turn, getIdentity };
      afterClose = () => assert.equal(getIdentity(rows[0]!), undefined);
      const context = { characterId: scope.characterId, bindingId: scope.bindingId, modelConfig: {}, chatModel: "fixture", apiBaseUrl: "", apiKey: "fixture" };
      const settings = { model: "fixture", apiBaseUrl: "https://vision.invalid", apiKey: "fixture" };
      const services = { resolveSettings: async () => scenario === "settings-off" ? null : settings, describe };
      if (scenario === "closed") {
        assert.ok(getIdentity(rows[0]!));
        throw new Error("fixture exits early");
      }
      if (scenario === "private") {
        const row = rows[0]!;
        const identity = getIdentity(row);
        assert.ok(identity);
        assert.equal(getIdentity({ ...row }), undefined);
        const urls = row.images;
        row.images = [{ url: "https://media.invalid/other" }];
        assert.equal(getIdentity(row), undefined);
        row.images = urls;
        row.authorOpenId = ownerB;
        await attachImageDescriptions(rows, context, services, budget, authority);
        row.authorOpenId = ownerA;
        const [clone] = await attachImageDescriptions([{ ...row }], context, services, budget, authority);
        assert.equal(clone?.content, row.content);
        await attachImageDescriptions(rows, context, services, budget);
        assert.equal(describe.mock.callCount(), 0);
      }
      if (scenario === "master-switch-off") {
        const row = rows[0]!;
        const identity = getIdentity(row);
        assert.ok(identity?.kindConfirmed && identity.kind === "HUMAN" && !identity.isOwner);
        assert.equal(config.characterBindings[0]!.character.modelConfig.allowGroupVision, true);
        assert.ok(row.images?.[0]?.url.startsWith("https://"));
        assert.equal(await services.resolveSettings(), settings);
        assert.equal(turn.evaluateEligibility(identity, "vision"), "switch_disabled");
        assert.deepEqual(turn.authorize({ identity, capability: "vision.attachment", trigger: "conversation_understanding", addressedToSelf: false }),
          { allowed: false, reason: "not_authorized" });
      }
      const results = await attachImageDescriptions(rows, context, services, budget, authority);
      if (scenario === "master-switch-off") {
        assert.equal(results[0]?.content, "[图片]");
        assert.equal(budget.remaining, 3);
        assert.equal(clockReads, 0, "master switch denial happens before grant issuance or consumption");
      }
      const allowed = scenario === "mixed" ? [2, 3] : scenario === "private" ? [0] : [];
      results.forEach((row, index) => {
        assert.equal(row.content.includes("合成描述"), allowed.includes(index));
        assert(!Object.hasOwn(row, "identity") && !Object.hasOwn(row, "grant"));
      });
      assert.equal(describe.mock.callCount(), scenario === "vision-error" ? 1 : allowed.length);
      assert.equal(debit.mock.callCount(), scenario === "second-check" || scenario === "vision-error" ? 1 : allowed.length);
      if (scenario === "mixed") {
        assert.deepEqual(describe.mock.calls.map(call => call.arguments[0].map(ref => ref.url)),
          [["https://media.invalid/2-0", "https://media.invalid/2-1"], ["https://media.invalid/3-0"]]);
        assert.equal(clockReads, 4, "two batches each sign and consume once");
      }
      if (["disabled", "no-url", "no-budget", "settings-off"].includes(scenario)) assert.equal(clockReads, 0);
      if (scenario === "second-check") assert.equal(clockReads, 1, "budget lost during signing must prevent consumption");
      await turn.replySender("文字仍然可发");
      return "done";
    }, base);
    if (scenario === "closed") await assert.rejects(reply, /fixture exits early/);
    else assert.equal(await reply, "done");
    afterClose();
    assert.equal(gateway.mock.callCount(), scenario === "closed" ? 0 : 1);
    assert.equal(f.ledger.snapshot().used, 0);
  });
}
const grantTtl = Object.freeze({ state: "enabled", grantMs: 30_000, selfCheckMs: 60_000 } as const);
const grantRequest = { capability: "image.generate", trigger: "explicit_command", addressedToSelf: true } as const;
const claimOf = (identity: TurnIdentity) => ({
  characterId: identity.association.characterId, authorKey: identity.association.authorKey,
  sourceMessageId: identity.association.sourceMessageId, capability: grantRequest.capability, trigger: grantRequest.trigger,
});

test("grant core: private registration, exact source and one synchronous consume", async t => {
  const f = await fixture(t);
  const entry = f.prepare();
  const control = f.beginTurn([entry.identity], grantTtl)!;
  assert.ok(control);
  const { turn } = control;
  assert.deepEqual(turn.authorize({ ...grantRequest, identity: entry.identity as unknown as TurnIdentity }), { allowed: false, reason: "turn_invalid" });
  await turn.run(async () => {
    const identity = await turn.bindIdentity(entry.identity, entry.host);
    assert.ok(identity);
    assert.equal(turn.evaluateEligibility(identity, "image"), "eligible");
    assert.equal(turn.authorize({ ...grantRequest, identity: { ...identity } }).allowed, false);
    assert.equal(turn.authorize({ ...grantRequest, identity, addressedToSelf: false }).allowed, false);
    const grant = turn.authorize({ ...grantRequest, identity });
    assert.ok(grant.allowed && Object.isFrozen(grant));
    assert.equal(grant.basis, "owner");
    const expected = claimOf(identity);
    for (const forged of [{ ...grant }, JSON.parse(JSON.stringify(grant)), "eligible", true, undefined]) {
      assert.equal(turn.consume(forged, expected), null, "unregistered object cannot be consumed");
    }
    for (const change of [{ characterId: "other" }, { authorKey: ownerB }, { capability: "vision.quoted" },
      { sourceMessageId: "different" }, { sourceMessageId: undefined }, { trigger: "offer_confirmation" }, { trigger: undefined }]) {
      assert.equal(turn.consume(grant, { ...expected, ...change } as typeof expected), null);
    }
    const results = await Promise.all([0, 1].map(async () => turn.consume(grant, expected)));
    assert.deepEqual(results, [grant, null]);
    await assert.rejects(async () => { throw new Error("external fixture failure"); }, /external fixture failure/);
    assert.equal(turn.consume(grant, expected), null);
  });
  assert.equal(f.ledger.snapshot().used, 0, "turn end actively settles grant descriptors");
});

test("grant core: denial matrix keeps classification, switches and R19 separate", async t => {
  const f = await fixture(t, { findIdentityKind: who => who === ownerA ? "UNKNOWN" : who === ownerB ? "HUMAN" : who === "10004" ? "AI" : "UNKNOWN" });
  const entries = [ownerA, ownerB, "10004", "10005"].map((uid, index) => f.prepare(message("group", uid, `matrix-${index}`)));
  const { turn } = f.beginTurn(entries.map(e => e.identity), grantTtl)!;
  await turn.run(async () => {
    for (const [index, e] of entries.entries()) {
      const identity = await turn.bindIdentity(e.identity, e.host);
      assert.ok(identity);
      assert.equal(turn.authorize({ ...grantRequest, identity }).allowed, index === 0);
      const vision = turn.authorize({ identity, capability: "vision.attachment", trigger: "conversation_understanding", addressedToSelf: false });
      assert.equal(vision.allowed, index < 2);
      if (vision.allowed) assert.equal(vision.basis, index === 0 ? "owner" : "group_member");
      assert.equal(turn.authorize({ ...grantRequest, identity, capability: "tts.synthesize" }).allowed, index === 0);
    }
  });
});

test("grant core: independent child TTL, expired parents, abnormal clocks and turn ownership", async t => {
  let now = 100;
  const f = await fixture(t, { grantClock: () => now });
  const entry = f.prepare();
  const a = f.beginTurn([entry.identity], grantTtl)!;
  const b = f.beginTurn([f.prepare(message("private", ownerA, "independent")).identity], grantTtl)!;
  const ready = barrier(), resume = barrier();
  let crossCheck = () => {};
  let afterEnd = () => {};
  const work = a.turn.run(async () => {
    const identity = (await a.turn.bindIdentity(entry.identity, entry.host))!;
    assert.ok(identity);
    const expected = claimOf(identity);
    const parent = a.turn.authorize({ ...grantRequest, identity });
    const fresh = a.turn.authorize({ ...grantRequest, identity });
    assert.ok(parent.allowed && fresh.allowed);
    crossCheck = () => {
      assert.equal(b.turn.consume(fresh, expected), null);
      assert.equal(a.turn.consume(fresh, expected), null);
      assert.equal(b.turn.deriveSelfCheck(fresh), null);
    };
    ready.release();
    await resume.wait;
    assert.equal(a.turn.consume(parent, expected), parent);
    now = Number.NaN;
    assert.equal(a.turn.deriveSelfCheck(parent), null);
    now = 99;
    assert.equal(a.turn.consume(fresh, expected), null);
    now = 100 + grantTtl.grantMs - 1;
    const child = a.turn.deriveSelfCheck(parent);
    assert.ok(child);
    assert.equal(a.turn.deriveSelfCheck(parent), null, "parent cannot derive twice");
    assert.equal(a.turn.deriveSelfCheck(child), null);
    now++;
    assert.equal(a.turn.consume(fresh, expected), null, "expiry equality is invalid");
    assert.equal(a.turn.deriveSelfCheck(fresh), null);
    assert.equal(a.turn.consume(child, expected), null);
    assert.equal(a.turn.consume(child, { ...expected, capability: "vision.attachment", trigger: "derived" }), null);
    const freshClaim = { ...expected, capability: "vision.generated_self_check", trigger: "derived" } as const;
    assert.equal(a.turn.consume(child, freshClaim), child);
    afterEnd = () => {
      assert.equal(a.turn.consume(child, freshClaim), null);
      assert.equal(a.turn.deriveSelfCheck(parent), null);
      assert.deepEqual(a.turn.authorize({ ...grantRequest, identity }), { allowed: false, reason: "turn_ended" });
    };
  });
  try { await reach(ready.wait); await b.turn.run(crossCheck); } finally { resume.release(); await work; }
  afterEnd();
  assert.equal(f.ledger.snapshot().used, 0);
});

test("grant core: partial child publication rolls back or keeps the parent closed", async t => {
  const f = await fixture(t, { grantClock: () => 0 });
  const entry = f.prepare();
  const { turn } = f.beginTurn([entry.identity], grantTtl)!;
  const originalAdd = Set.prototype.add;
  const originalDelete = Set.prototype.delete;
  await turn.run(async () => {
    const identity = (await turn.bindIdentity(entry.identity, entry.host))!;
    const rolledBack = turn.authorize({ ...grantRequest, identity });
    const quarantined = turn.authorize({ ...grantRequest, identity });
    assert.ok(rolledBack.allowed && quarantined.allowed);
    let failDelete = false;
    let captured: object | undefined;
    const add = t.mock.method(Set.prototype, "add", function(this: Set<unknown>, value: unknown) {
      if ((value as { trigger?: unknown } | null)?.trigger === "derived") {
        captured = value as object;
        originalAdd.call(this, value);
        throw new Error("fixture child index write failed after mutation");
      }
      return originalAdd.call(this, value);
    });
    const del = t.mock.method(Set.prototype, "delete", function(this: Set<unknown>, value: unknown) {
      if (failDelete && value === captured) throw new Error("fixture rollback unavailable");
      return originalDelete.call(this, value);
    });
    try {
      assert.equal(turn.deriveSelfCheck(rolledBack), null);
      assert.ok(captured);
      assert.equal(turn.consume(captured, { ...claimOf(identity), capability: "vision.generated_self_check", trigger: "derived" }), null);
      failDelete = true;
      assert.equal(turn.deriveSelfCheck(quarantined), null);
      assert.equal(turn.consume(captured, { ...claimOf(identity), capability: "vision.generated_self_check", trigger: "derived" }), null);
    } finally { del.mock.restore(); add.mock.restore(); }
    assert.ok(turn.deriveSelfCheck(rolledBack));
    assert.equal(turn.deriveSelfCheck(quarantined), null);
    f.patrolAt(50);
    assert.ok(turn.deriveSelfCheck(quarantined), "both indexes and ledger receipt settle before retry");
  });
  f.patrolAt(100);
  assert.equal(f.ledger.snapshot().used, 0);
});

for (const mode of ["pending", "transferred", "exception", "not-owner"] as const) {
  test(`grant core: ${mode} ledger rollback cannot reopen self-check`, async t => {
    const driver = onebotCapabilityResourceDrivers.grant;
    let fail = true;
    let clearFaults = 0;
    const compensationIndex = new Map<ResourceHandle, symbol>();
    const originalCompensate = compensationIndex.set.bind(compensationIndex);
    if (mode === "pending") t.mock.method(compensationIndex, "set", (handle: ResourceHandle, owner: symbol) => {
      if (fail) throw new Error("fixture compensation handoff failed");
      return originalCompensate(handle, owner);
    });
    const f = await fixture(t, { grantClock: () => 0, compensationIndex, grantDriver: {
      inspect: driver.inspect,
      clear(location) {
        if (fail) { clearFaults++; throw new Error("fixture grant driver failed"); }
        return driver.clear(location);
      },
    } });
    // Only the child rollback should fault; the parent must publish normally.
    fail = false;
    const entry = f.prepare();
    const { turn } = f.beginTurn([entry.identity], grantTtl)!;
    await turn.run(async () => {
      const identity = await turn.bindIdentity(entry.identity, entry.host);
      assert.ok(identity);
      const parent = turn.authorize({ ...grantRequest, identity });
      assert.ok(parent.allowed);
      const baseline = f.ledger.snapshot().used;
      const add = Set.prototype.add;
      const set = Map.prototype.set;
      let partial: object | undefined;
      let registry: Map<unknown, unknown> | undefined;
      const registryProbe = t.mock.method(Map.prototype, "set", function(this: Map<unknown, unknown>, key: unknown, value: unknown) {
        if ((key as { trigger?: unknown } | null)?.trigger === "derived") registry = this;
        return set.call(this, key, value);
      });
      let index: Set<unknown> | undefined;
      const fault = t.mock.method(Set.prototype, "add", function(this: Set<unknown>, value: unknown) {
        const result = add.call(this, value);
        if ((value as { trigger?: unknown } | null)?.trigger === "derived") {
          partial = value as object;
          index = this;
          throw new Error("fixture child index write failed after mutation");
        }
        return result;
      });
      const end = f.ledger.end.bind(f.ledger);
      const returned: string[] = [];
      const endProbe = t.mock.method(f.ledger, "end", (owner, handle) => {
        const result = end(owner, handle);
        if (mode === "exception") { returned.push("exception"); throw new Error("fixture cleanup receipt unavailable"); }
        const observed = mode === "not-owner" ? "not-owner" : result;
        returned.push(observed);
        return observed;
      });
      fail = true;
      try { assert.equal(turn.deriveSelfCheck(parent), null); }
      finally { fault.mock.restore(); registryProbe.mock.restore(); endProbe.mock.restore(); }
      assert.deepEqual(returned, [mode]);
      assert.ok(partial && index && registry);
      assert.equal(registry.has(partial), false);
      assert.equal(index.has(partial), false, "both indexes are clear even though the ledger is not settled");
      assert.equal(turn.consume(partial, { ...claimOf(identity), capability: "vision.generated_self_check", trigger: "derived" }), null);
      assert.ok(clearFaults > 0);
      assert.equal(f.ledger.snapshot().used, baseline + 1);
      const faultsBeforeRetry = clearFaults;
      assert.equal(turn.deriveSelfCheck(parent), null, "unconfirmed ledger receipt must block retry");
      assert.equal(clearFaults, faultsBeforeRetry, "a retry must not drive the compensation queue");
      assert.equal(f.ledger.snapshot().used, baseline + 1);
      f.patrolAt(5);
      assert.equal(turn.deriveSelfCheck(parent), null, "failed patrol is not a completion receipt");
      fail = false;
      f.patrolAt(50);
      assert.equal(f.ledger.snapshot().used, baseline);
      assert.ok(turn.deriveSelfCheck(parent), "a confirmed complete rollback permits a fresh child");
      assert.equal(turn.deriveSelfCheck(parent), null, "a successful child still precludes a second one");
    });
    assert.equal(f.ledger.snapshot().used, 0, "normal turn end still revokes and clears grants");
  });
}

for (const stage of ["records", "ending"] as const) {
  test(`grant core: ${stage} post-delete failure blocks a new child until settlement`, async t => {
    const f = await fixture(t, { grantClock: () => 0 });
    const entry = f.prepare();
    const { turn } = f.beginTurn([entry.identity], grantTtl)!;
    await turn.run(async () => {
      const identity = await turn.bindIdentity(entry.identity, entry.host);
      assert.ok(identity);
      const parent = turn.authorize({ ...grantRequest, identity });
      assert.ok(parent.allowed);
      const baseline = f.ledger.snapshot().used;
      const internal = f.ledger as unknown as Record<typeof stage, Map<ResourceHandle, { kind: string; owner: symbol }>>;
      const index = internal[stage];
      let failed: { handle: ResourceHandle; owner: symbol } | undefined;
      const fault = t.mock.method(index, "delete", (handle: ResourceHandle) => {
        const descriptor = index.get(handle);
        const removed = Map.prototype.delete.call(index, handle);
        if (descriptor?.kind === "grant") {
          failed = { handle, owner: descriptor.owner };
          throw new Error("fixture deletion failed after mutation");
        }
        return removed;
      });
      const add = Set.prototype.add;
      const publication = t.mock.method(Set.prototype, "add", function(this: Set<unknown>, value: unknown) {
        const result = add.call(this, value);
        if ((value as { trigger?: unknown } | null)?.trigger === "derived") throw new Error("fixture partial child publication");
        return result;
      });
      try { assert.equal(turn.deriveSelfCheck(parent), null); }
      finally { publication.mock.restore(); }
      assert.ok(failed);
      assert.equal(f.ledger.isCleanupComplete(failed.owner, failed.handle), false);
      assert.equal(f.ledger.snapshot().used, baseline + 1);
      assert.equal(turn.deriveSelfCheck(parent), null, "parent stays closed before full ledger settlement");
      f.patrolAt(5);
      assert.equal(turn.deriveSelfCheck(parent), null);
      assert.equal(f.ledger.snapshot().used, baseline + 1);
      fault.mock.restore();
      f.patrolAt(50);
      assert.equal(f.ledger.snapshot().used, baseline);
      assert.equal(f.ledger.isCleanupComplete(failed.owner, failed.handle), true);
      assert.ok(turn.deriveSelfCheck(parent));
      assert.equal(turn.deriveSelfCheck(parent), null);
    });
    assert.equal(f.ledger.snapshot().used, 0);
  });
}

test("grant core: expiry timer retires the descriptor before a stalled turn ends", async t => {
  let now = 0;
  const f = await fixture(t, { grantClock: () => now });
  const entry = f.prepare();
  const { turn } = f.beginTurn([entry.identity], grantTtl)!;
  await turn.run(async () => {
    const identity = (await turn.bindIdentity(entry.identity, entry.host))!;
    assert.ok(identity);
    const baseline = f.ledger.snapshot().used;
    let expire: (() => void) | undefined;
    const original = globalThis.setTimeout;
    const timer = t.mock.method(globalThis, "setTimeout", (callback: () => void, ms: number) => {
      if (ms === grantTtl.grantMs) {
        assert.equal(getCurrentCapabilityTurn(), null, "expiry scheduling must not retain the turn context");
        expire = callback;
      }
      return original(callback, ms);
    });
    const grant = turn.authorize({ ...grantRequest, identity });
    timer.mock.restore();
    assert.ok(grant.allowed && expire);
    assert.equal(f.ledger.snapshot().used, baseline + 1);
    now = grantTtl.grantMs;
    expire();
    assert.equal(turn.consume(grant, claimOf(identity)), null);
    assert.equal(f.ledger.snapshot().used, baseline);
  });
});

test("grant core: failed direct publication cannot leave usable authority", async t => {
  const f = await fixture(t);
  const entry = f.prepare();
  const { turn } = f.beginTurn([entry.identity], grantTtl)!;
  await turn.run(async () => {
    const identity = (await turn.bindIdentity(entry.identity, entry.host))!;
    assert.ok(identity);
    const used = f.ledger.snapshot().used;
    const original = Map.prototype.set;
    let candidate: unknown;
    const fault = t.mock.method(Map.prototype, "set", function(this: Map<unknown, unknown>, key: unknown, value: unknown) {
      const result = original.call(this, key, value);
      if ((key as { allowed?: unknown } | null)?.allowed === true) {
        candidate = key;
        throw new Error("fixture grant index write failed after mutation");
      }
      return result;
    });
    try { assert.deepEqual(turn.authorize({ ...grantRequest, identity }), { allowed: false, reason: "grant_invalid" }); }
    finally { fault.mock.restore(); }
    assert.ok(candidate);
    assert.equal(turn.consume(candidate, claimOf(identity)), null);
    assert.equal(f.ledger.snapshot().used, used);
  });
});

test("R19: startup snapshot validates both TTLs and disabled turns still bind, send and clean", async t => {
  for (const raw of [undefined, "", "null", "{}", "{", '{"grantMs":1}', '{"grantMs":1,"selfCheckMs":0}',
    '{"grantMs":-1,"selfCheckMs":2}', '{"grantMs":"1","selfCheckMs":2}', '{"grantMs":1e100,"selfCheckMs":2}',
    '{"grantMs":1.5,"selfCheckMs":2}']) assert.equal(readCapabilityTtl(raw), capabilityTtlDisabled);
  const loaded = readCapabilityTtl('{"grantMs":17,"selfCheckMs":29}');
  assert.deepEqual(loaded, { state: "enabled", grantMs: 17, selfCheckMs: 29 });
  assert.ok(Object.isFrozen(loaded));
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const entry = f.prepare();
  const { scope, base } = scopedSender(entry.host);
  const { turn } = f.beginCapabilityTurn(scope, [entry.identity], base, readCapabilityTtl(undefined))!;
  const fetch = t.mock.method(globalThis, "fetch", async () => confirmedSend());
  await turn.run(async () => {
    const identity = await turn.bindIdentity(entry.identity, entry.host);
    assert.ok(identity);
    assert.equal(turn.evaluateEligibility(identity, "image"), "eligible");
    assert.deepEqual(turn.authorize({ ...grantRequest, identity }), { allowed: false, reason: "ttl_unconfigured" });
    assert.deepEqual(turn.authorize(null as never), { allowed: false, reason: "ttl_unconfigured" });
    assert.equal(turn.consume({}, claimOf(identity)), null);
    assert.equal(turn.deriveSelfCheck({}), null);
    assert.equal((await turn.replySender("text"))?.refused, undefined);
  });
  assert.equal(fetch.mock.callCount(), 1);
  f.releasePending(entry.identity, entry.host, true);
  assert.equal(f.ledger.snapshot().used, 0);
});

const senderConfig = { wsUrl: "wss://gateway.invalid", httpUrl: "https://gateway.invalid" };
const senderImage = { filePath: "synthetic.png", relativePath: "images/synthetic.png", mime: "image/png" as const, width: 1, height: 1, bytes: 1 };
const senderVoice = { provider: "minimax" as const, model: "fixture", voice: "fixture", apiBaseUrl: "https://tts.invalid/v1", apiKey: "fixture",
  groupId: "fixture", instructions: "", language: "zh", speed: 1 };
function scopedSender(event = message("group"), resolveAtQq?: () => string) {
  const scope = { characterId: route.bindings[0]!.characterId, bindingId: route.bindings[0]!.id,
    connectionId: route.id, conversationKey: event.conversationKey };
  return { scope, base: createReplySender(senderConfig, event, { resolveAtQq, selfQq: bot }, scope) };
}

const confirmedSend = () => Response.json({ status: "ok", retcode: 0, data: { message_id: 101 } });

const a2Unknown = "10003";
const a2Ai = "10004";
const a2Human = "10005";
const a2OtherHuman = "10006";
const a2Target = "-801";
const a2Caption = "合成引图描述";
const a2Settings = { model: "fixture", apiBaseUrl: "https://vision.invalid", apiKey: "fixture" };
const a2Facts: GeneratedImageFacts = { origin: "self_generated", mode: "text_to_image", visual: { status: "not_requested" } };
const a2Observed: GeneratedImageFacts = { ...a2Facts, visual: { status: "ok", description: a2Caption } };

type A2Requester = { uid: string; readOnly?: true; unbound?: true; question?: string; target?: string };

async function a2Batch(t: TestContext, options: {
  requesters: readonly A2Requester[];
  channel?: "group" | "private";
  author?: string;
  ordinaryImages?: OnebotSegment[];
  wrongTarget?: boolean;
  omitTargetId?: boolean;
  temporaryGroup?: string;
  quotedTemporaryGroup?: string;
  masterOff?: boolean;
  humanOff?: boolean;
  grantClock?: () => number;
}) {
  const channel = options.channel ?? "group";
  const config = configuration();
  config.characterBindings[0]!.character.modelConfig.imageUnderstanding = !options.masterOff;
  config.characterBindings[0]!.character.modelConfig.allowGroupVision = !options.humanOff;
  let grantChecks = 0;
  const f = await fixture(t, {
    read: async () => config,
    findIdentityKind: who => who === a2Ai ? "AI" : [ownerB, a2Human, a2OtherHuman].includes(who) ? "HUMAN" : "UNKNOWN",
    grantClock: () => { grantChecks++; return options.grantClock?.() ?? 0; },
  });
  const entries = options.requesters.map(({ uid, question = "这张图是什么", target = a2Target }, index) => {
    const host = resolveOnebotEvent({
      post_type: "message", message_type: channel, message_id: String(810 + index), user_id: uid, self_id: bot,
      ...(channel === "group" ? { group_id: group } : {}),
      ...(options.temporaryGroup ? { sub_type: "group", sender: { user_id: uid, group_id: options.temporaryGroup } } : {}),
      message: [{ type: "reply", data: { id: target } }, { type: "text", data: { text: question } }],
    });
    assert.ok(host);
    return f.prepare(host);
  });
  const gateway = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(init?.method, "POST");
    if (url === "https://gateway.invalid/send_private_msg" || url === "https://gateway.invalid/send_group_msg") return confirmedSend();
    assert.equal(url, "https://gateway.invalid/get_msg", "no real network or model calls in this fixture");
    const { message_id } = JSON.parse(String(init?.body)) as { message_id: string };
    const peer = options.requesters[0]!.uid;
    const author = options.author ?? (channel === "group" ? ownerB : peer);
    const source = options.ordinaryImages ?? [{ type: "image", data: { url: "https://media.invalid/image?rkey=fixture" } }];
    return Response.json({ status: "ok", retcode: 0, data: {
      ...(options.omitTargetId ? {} : { message_id: options.wrongTarget ? "-999" : message_id }),
      message_type: channel,
      ...(options.quotedTemporaryGroup ? { sub_type: "group" } : {}),
      ...(channel === "group" ? { group_id: group, user_id: author }
        : { target_id: author === bot ? peer : bot, user_id: author === bot ? peer : author }),
      sender: { user_id: author, nickname: "合成作者", ...(options.quotedTemporaryGroup ? { group_id: options.quotedTemporaryGroup } : {}) },
      message: [{ type: "text", data: { text: "字面[图片] " } }, ...source],
    } });
  });
  const groupQuotes = channel === "group" ? await resolveOnebotGroupQuotes(senderConfig, entries.map(entry => entry.host), {
    cached: () => undefined, canReadAuthor: () => true, formatText: text => text, memberCode: () => "member_source",
    authorPolicy: () => ({ kind: "HUMAN", policy: "ALLOW" }),
    ...(options.author === bot ? { resolveGeneratedImage: async () => a2Observed } : {}),
  }) : undefined;
  const rows: ChannelTurnMessage[] = [];
  for (const [index, { host }] of entries.entries()) {
    const requester = options.requesters[index]!;
    const quote = groupQuotes?.get(host.messageId) ?? (channel === "private" ? await resolveOnebotPrivateQuote(senderConfig, host, {
      ...(options.author === bot ? { resolveGeneratedImage: async () => a2Observed } : {}),
    }) : undefined);
    assert.ok(quote, "the mock must exercise the production quote parser");
    rows.push({ externalMessageId: host.messageId, authorOpenId: host.userId, authorPlatformUid: host.userId,
      content: requester.question ?? "这张图是什么", commandText: requester.question ?? "这张图是什么", quotedMessage: quote,
      ...(requester.readOnly ? { readOnly: true as const } : {}),
    });
  }
  const { scope, base } = scopedSender(entries[0]!.host);
  const originals = entries.map(({ identity, host }) => ({ identity, event: host }));
  const projected = new WeakMap(rows.flatMap((row, i) => options.requesters[i]!.unbound ? [] : [[row, originals[i]!] as const]));
  return { rows, entries, f, scope, gateway, checks: () => grantChecks,
    run: <T>(run: Parameters<typeof runPreparedOnebotTurn<T>>[3], ttl: CapabilityTtl = grantTtl) =>
      runPreparedOnebotTurn({ runtime: f, ttl, connectionId: scope.connectionId, originals, projected }, rows,
        { ...scope, externalConversationId: scope.conversationKey, eventType: channel === "group" ? "GROUP_MESSAGE" : "PRIVATE_MESSAGE" }, run, base),
    imageScope: { characterId: scope.characterId, bindingId: scope.bindingId, externalConversationId: scope.conversationKey },
  };
}

function a2Services(t: TestContext, options: { cached?: boolean; fail?: boolean } = {}) {
  return {
    prepareAsset: t.mock.fn(async () => ({ facts: a2Facts, cachedFacts: options.cached ? a2Observed : null, assetKey: "fixture-asset-version" })),
    executeAsset: t.mock.fn(async () => {
      if (options.fail) throw new Error("mock local vision failed");
      return a2Observed;
    }),
    describe: t.mock.fn(async (refs: ReadonlyArray<{ url: string }>) => {
      if (options.fail) throw new Error("mock remote vision failed");
      return refs.map(() => a2Caption);
    }),
  };
}

function a2HasDescription(row: ChannelTurnMessage) {
  return [row.quotedMessage?.content, row.quotedMessage?.image?.visual.description].some(value => value?.includes(a2Caption));
}

for (const unknownFirst of [false, true]) {
  test(`A2 ordinary: mixed group identities authorize independently (${unknownFirst ? "unknown first" : "HUMAN first"})`, async t => {
    const requesters: A2Requester[] = [
      { uid: a2Human }, { uid: a2Unknown }, { uid: a2OtherHuman }, { uid: a2Ai },
      { uid: ownerB, readOnly: true }, { uid: ownerB, unbound: true }, { uid: ownerA },
    ];
    if (unknownFirst) [requesters[0], requesters[1]] = [requesters[1]!, requesters[0]!];
    const batch = await a2Batch(t, { requesters, ordinaryImages: [
      { type: "image", data: { file: "no-link" } },
      { type: "image", data: { url: "https://media.invalid/selected?rkey=fixture" } },
      { type: "image", data: { url: "https://media.invalid/not-selected" } },
    ] });
    const budget = createMediaVisionBudget(1);
    const debit = t.mock.method(budget, "consume");
    const services = a2Services(t);
    assert.equal(await batch.run(async (turn, _lookup, getQuotedRequest) => {
      assert.ok(turn && getQuotedRequest);
      const requests = prepareQuotedImageRequests(batch.rows, { turn, getQuotedRequest });
      const rows = await attachQuotedImageDescriptions(batch.rows, { prisma: getPrisma(), scope: batch.imageScope, settings: a2Settings, budget, requests }, services);
      for (const [index, row] of rows.entries()) {
        const { uid, readOnly, unbound } = requesters[index]!;
        const allowed = [a2Human, a2OtherHuman, ownerA].includes(uid);
        assert.equal(a2HasDescription(row), allowed, `description belongs only to eligible requester ${index}`);
        const identity = getQuotedRequest(batch.rows[index]!)?.identity;
        if (readOnly || unbound) assert.equal(identity, undefined);
        else {
          assert.equal(identity?.association.authorKey, uid);
          assert.equal(identity?.association.sourceMessageId, batch.rows[index]!.externalMessageId);
        }
        if (allowed) assert.equal(row.quotedMessage?.content, `字面[图片] [图片][图片：${a2Caption}][图片]`);
        assert.doesNotMatch(JSON.stringify(row.quotedMessage), /rkey|media\.invalid/);
        assert.doesNotMatch(JSON.stringify(quoteForStorage(row.quotedMessage!)), /rkey|media\.invalid|合成引图描述/);
      }
      assert.equal((await turn.replySender("文字仍然可发"))?.refused, undefined);
      return "done";
    }), "done");
    assert.deepEqual(services.describe.mock.calls.map(call => call.arguments[0].map(ref => ref.url)),
      [["https://media.invalid/selected?rkey=fixture"]]);
    assert.equal(budget.remaining, 0);
    assert.equal(debit.mock.callCount(), 1, "both authorized hits reuse content at zero budget without debit");
    assert.equal(batch.checks(), 6, "three requests each sign and consume once");
    assert.equal(batch.gateway.mock.callCount(), 2, "one shared get_msg and one mocked text send");
    assert.equal(batch.f.ledger.snapshot().used, 0);
  });
}

for (const scenario of ["allowed-owner", "allowed-human", "human-off", "unknown", "AI", "no-url", "wrong-target", "disabled",
  "settings-off", "master-off", "no-budget", "second-check", "expired", "provider-error", "missing-target-id", "temp-correct", "temp-foreign"] as const) {
  test(`A2 ordinary: private ${scenario}`, async t => {
    const budget = createMediaVisionBudget(scenario === "no-budget" ? 0 : 1);
    let clock = 0;
    const batch = await a2Batch(t, {
      channel: "private", requesters: [{ uid: scenario === "unknown" ? a2Unknown : scenario === "AI" ? a2Ai
        : scenario === "allowed-human" || scenario === "human-off" || scenario === "master-off" ? a2Human : ownerA }],
      ordinaryImages: scenario === "no-url" ? [{ type: "image", data: { file: "no-link" } }] : undefined,
      wrongTarget: scenario === "wrong-target", masterOff: scenario === "master-off",
      omitTargetId: scenario === "missing-target-id",
      temporaryGroup: scenario.startsWith("temp-") ? group : undefined,
      quotedTemporaryGroup: scenario.startsWith("temp-") ? scenario === "temp-foreign" ? "39999" : group : undefined,
      humanOff: scenario === "human-off" || scenario === "allowed-owner",
      grantClock: () => {
        clock++;
        if (scenario === "second-check" && clock === 1) assert.equal(budget.consume(), true);
        return scenario === "expired" && clock > 1 ? grantTtl.grantMs : 0;
      },
    });
    if (scenario === "wrong-target") assert.deepEqual(batch.rows[0]!.quotedMessage, { messageId: a2Target });
    if (scenario === "no-url") assert.equal(batch.rows[0]!.quotedMessage?.images?.length, 1);
    const services = a2Services(t, { fail: scenario === "provider-error" });
    const debit = t.mock.method(budget, "consume");
    const allowed = scenario === "allowed-owner" || scenario === "allowed-human" || scenario === "temp-correct";
    const attempted = allowed || scenario === "provider-error";
    assert.equal(await batch.run(async (turn, _lookup, getQuotedRequest) => {
      assert.ok(turn && getQuotedRequest);
      const requests = prepareQuotedImageRequests(batch.rows, { turn, getQuotedRequest });
      const settings = scenario === "settings-off" ? null : a2Settings;
      const [row] = await attachQuotedImageDescriptions(batch.rows, { prisma: getPrisma(), scope: batch.imageScope, settings, budget, requests }, services);
      assert.ok(row);
      assert.equal(a2HasDescription(row), allowed);
      assert.equal((await turn.replySender("文字仍然可发"))?.refused, undefined);
      return "done";
    }, scenario === "disabled" ? capabilityTtlDisabled : grantTtl), "done");
    assert.equal(services.describe.mock.callCount(), attempted ? 1 : 0);
    assert.equal(debit.mock.callCount(), attempted || scenario === "second-check" ? 1 : 0);
    assert.equal(batch.checks(), attempted || scenario === "expired" ? 2 : scenario === "second-check" ? 1 : 0);
    assert.equal(batch.f.ledger.snapshot().used, 0);
  });
}

test("A2 ordinary: stale, copied or replaced quote evidence cannot be rebound by matching ids", async t => {
  const batch = await a2Batch(t, { requesters: [{ uid: ownerA }, { uid: a2Human }], channel: "group" });
  const services = a2Services(t);
  const budget = createMediaVisionBudget(1);
  const input = { prisma: getPrisma(), scope: batch.imageScope, settings: a2Settings, budget };
  const original = batch.rows[0]!;
  original.images = [{ url: "https://media.invalid/direct-attachment" }];
  original.content = "这张图是什么 [图片]";
  const quote = original.quotedMessage!;
  let callsBeforeQuote = 0;
  let staleRun: (() => ReturnType<typeof attachQuotedImageDescriptions>) | undefined;
  assert.equal(await batch.run(async (turn, getIdentity, getQuotedRequest) => {
    assert.ok(turn && getIdentity && getQuotedRequest);
    assert.ok(getQuotedRequest(original));
    const authority = { turn, getQuotedRequest };
    const requests = prepareQuotedImageRequests(batch.rows, authority);
    const clone = { ...original };
    const lineage = new WeakMap([[clone, original]]);
    const [unauthorizedClone] = await attachQuotedImageDescriptions([clone], { ...input, requests }, services);
    assert.ok(unauthorizedClone && !a2HasDescription(unauthorizedClone));
    const [wrongScope] = await attachQuotedImageDescriptions([original], {
      ...input, requests, scope: { ...input.scope, externalConversationId: "g:99999" },
    }, services);
    assert.ok(wrongScope && !a2HasDescription(wrongScope));
    for (const changed of [{ ...quote }, { ...quote, messageId: "-889" }, { ...quote, images: [{ url: "https://media.invalid/injected" }] }]) {
      original.quotedMessage = changed;
      assert.equal(getQuotedRequest(original), undefined);
      const [invalid] = await attachQuotedImageDescriptions([original], { ...input, requests }, services);
      assert.ok(invalid && !a2HasDescription(invalid));
    }
    original.quotedMessage = quote;
    const directVision = t.mock.fn(async () => ["直接附件观察"]);
    const [rewritten] = await attachImageDescriptions([original], {
      characterId: input.scope.characterId, bindingId: input.scope.bindingId, modelConfig: {}, chatModel: "fixture", apiBaseUrl: "", apiKey: "fixture",
    }, { resolveSettings: async () => a2Settings, describe: directVision }, createMediaVisionBudget(1),
    { turn, getIdentity }, lineage);
    callsBeforeQuote = batch.checks();
    assert.ok(rewritten && rewritten !== original && rewritten.content.includes("直接附件观察"));
    const [copiedAfterA1] = await attachQuotedImageDescriptions([rewritten], { ...input, requests, lineage }, services);
    assert.ok(copiedAfterA1 && a2HasDescription(copiedAfterA1));
    const [repeated] = await attachQuotedImageDescriptions([rewritten], { ...input, requests, lineage }, services);
    assert.ok(repeated && !a2HasDescription(repeated), "a request is consumed at most once");
    staleRun = () => attachQuotedImageDescriptions([original], { ...input, requests }, services);
    return "done";
  }), "done");
  assert.ok(staleRun);
  const [outsideTurn] = await staleRun();
  assert.ok(outsideTurn && !a2HasDescription(outsideTurn));
  assert.equal(services.describe.mock.callCount(), 1);
  assert.equal(batch.checks() - callsBeforeQuote, 2);
});

test("A2 ordinary: a late provider result cannot be released after turn end", async t => {
  const batch = await a2Batch(t, { requesters: [{ uid: ownerA }] });
  const arrived = barrier(), release = barrier();
  const originalBegin = batch.f.beginCapabilityTurn;
  let control: ReturnType<typeof originalBegin>;
  t.mock.method(batch.f, "beginCapabilityTurn", (...args: Parameters<typeof originalBegin>) => {
    control = originalBegin(...args);
    return control;
  });
  const budget = createMediaVisionBudget(1);
  const describe = t.mock.fn(async () => { arrived.release(); await release.wait; return [a2Caption]; });
  const active = batch.run(async (turn, _lookup, getQuotedRequest) => {
    assert.ok(turn && getQuotedRequest);
    const requests = prepareQuotedImageRequests(batch.rows, { turn, getQuotedRequest });
    const [row] = await attachQuotedImageDescriptions(batch.rows, { prisma: getPrisma(), scope: batch.imageScope,
      settings: a2Settings, budget, requests }, { ...a2Services(t), describe });
    assert.ok(row && !a2HasDescription(row));
    assert.equal(row.quotedMessage?.messageId, a2Target);
    return "done";
  });
  try { await reach(arrived.wait); control?.end(); } finally { release.release(); }
  assert.equal(await active, "done");
  assert.equal(describe.mock.callCount(), 1);
  assert.equal(budget.remaining, 0);
});

for (const scenario of ["warm", "cold", "cold-error", "cold-no-budget", "closed", "settings-off", "master-off", "non-question"] as const) {
  test(`A2 generated: ${scenario} protects both asset execution and description release`, async t => {
    const cold = scenario.startsWith("cold");
    const requesters = scenario === "warm" || scenario === "cold" ? [
      { uid: a2Unknown }, { uid: a2Human }, { uid: a2OtherHuman }, { uid: a2Ai },
    ] : [{ uid: ownerA, ...(scenario === "non-question" ? { question: "收到，谢谢" } : {}) }];
    const batch = await a2Batch(t, { requesters, author: bot, masterOff: scenario === "master-off",
      ordinaryImages: cold ? [] : undefined });
    const tries = scenario === "cold-no-budget" || scenario === "warm" ? 0 : 1;
    const budget = createMediaVisionBudget(tries);
    const debit = t.mock.method(budget, "consume");
    const services = a2Services(t, { cached: !cold, fail: scenario === "cold-error" });
    const accepted = scenario === "warm" || scenario === "cold";
    assert.equal(await batch.run(async (turn, _lookup, getQuotedRequest) => {
      assert.ok(turn && getQuotedRequest);
      const requests = prepareQuotedImageRequests(batch.rows, { turn, getQuotedRequest });
      const [first, ...others] = await attachQuotedImageDescriptions(batch.rows, { prisma: getPrisma(), scope: batch.imageScope,
        settings: scenario === "settings-off" ? null : a2Settings, budget, requests }, services);
      assert.ok(first && !a2HasDescription(first), "never release prefetched visual facts to a denied or uninterested request");
      assert.notEqual(first.quotedMessage?.image?.visual.status, "ok");
      for (const [index, row] of others.entries()) {
        assert.equal(a2HasDescription(row), accepted && index < 2);
        assert.doesNotMatch(JSON.stringify(quoteForStorage(row.quotedMessage!)), /合成引图描述/);
      }
      return "done";
    }, scenario === "closed" ? capabilityTtlDisabled : grantTtl), "done");
    assert.equal(services.describe.mock.callCount(), 0, "verified generated assets use the local execution path");
    const attempted = scenario === "cold" || scenario === "cold-error";
    assert.equal(services.executeAsset.mock.callCount(), attempted ? 1 : 0);
    assert.equal(debit.mock.callCount(), attempted ? 1 : 0);
    assert.equal(batch.checks(), accepted ? 4 : attempted ? 2 : 0);
    assert.equal(batch.f.ledger.snapshot().used, 0);
  });
}

test("A2 ordinary: failed results are retried by a new authorized request; distinct targets using the same URL do not share", async t => {
  const batch = await a2Batch(t, { requesters: [{ uid: ownerA }, { uid: a2Human }, { uid: a2OtherHuman, target: "-802" }] });
  const budget = createMediaVisionBudget(3);
  let attempts = 0;
  const describe = t.mock.fn(async () => {
    attempts++;
    if (attempts === 1) return [null];
    return [`${a2Caption} ${attempts}`];
  });
  const services = { ...a2Services(t), describe };
  assert.equal(await batch.run(async (turn, _lookup, getQuotedRequest) => {
    assert.ok(turn && getQuotedRequest);
    const requests = prepareQuotedImageRequests(batch.rows, { turn, getQuotedRequest });
    const [failed, retried, other] = await attachQuotedImageDescriptions(batch.rows, { prisma: getPrisma(), scope: batch.imageScope,
      settings: a2Settings, budget, requests }, services);
    assert.ok(failed && !a2HasDescription(failed));
    assert.match(retried?.quotedMessage?.content ?? "", /合成引图描述 2/);
    assert.match(other?.quotedMessage?.content ?? "", /合成引图描述 3/);
    return "done";
  }), "done");
  assert.equal(describe.mock.callCount(), 3);
  assert.equal(batch.checks(), 6);
  assert.equal(budget.remaining, 0);
});

test("A2 generated: scoped preparation rejects stale observations, foreign paths and duplicate receipts", async t => {
  const scope = { characterId: "role-a2", bindingId: "binding-a2", externalConversationId: "g:30001" };
  function assetRow({ path = `images/${scope.characterId}/fixture.jpg`, observedAt = "2026-01-02T00:00:00.000Z",
    receiptId = a2Target } = {}) {
    return { id: "asset-row", metadata: {
      replyDelivery: { image: { status: "sent", externalMessageId: receiptId } },
      image: { path, generation: { generatedAt: "2026-01-01T00:00:00.000Z" },
        vision: { status: "ok", description: a2Caption, observedAt } },
    } };
  }
  let rows = [assetRow()];
  const findMany = t.mock.fn(async (_query: { where: unknown }) => rows);
  const prisma = { message: { findMany } } as unknown as ReturnType<typeof getPrisma>;
  const warm = await prepareA2GeneratedImageAsset(prisma, scope, a2Target);
  assert.ok(warm);
  assert.equal(warm.facts.visual.status, "not_requested");
  assert.equal(warm.cachedFacts?.visual.description, a2Caption);
  assert.deepEqual(findMany.mock.calls[0]!.arguments[0].where,
    { role: "ASSISTANT", conversation: { characterId: scope.characterId, channelBindingId: scope.bindingId,
      externalConversationId: scope.externalConversationId }, AND: [
      { metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } },
      { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: a2Target } },
    ] });
  rows = [assetRow({ observedAt: "2025-12-31T23:59:59.000Z" })];
  const stale = await prepareA2GeneratedImageAsset(prisma, scope, a2Target);
  assert.ok(stale && stale.cachedFacts === null);
  rows = [assetRow({ path: "images/role-foreign/fixture.jpg" })];
  assert.equal(await prepareA2GeneratedImageAsset(prisma, scope, a2Target), null);
  rows = [assetRow({ receiptId: "-999" })];
  assert.equal(await prepareA2GeneratedImageAsset(prisma, scope, a2Target), null);
  rows = [assetRow(), assetRow()];
  assert.equal(await prepareA2GeneratedImageAsset(prisma, scope, a2Target), null);
});

const a3Question = "你刚才画的图什么样";
const a3PromptQuestion = "描述一下刚才画图的提示词。";
const a3Facts: GeneratedImageFacts = { ...a2Facts, requestedDescription: "合成生成提示词" };
const a3Caption = "合成最新图描述";
const a3Observed: GeneratedImageFacts = { ...a3Facts, visual: { status: "ok", description: a3Caption } };

type A3ProtocolMessage = string | OnebotSegment[];
async function a3Request(t: TestContext, options: {
  author?: string;
  channel?: "group" | "private";
  protocol?: A3ProtocolMessage;
  addressed?: boolean;
  quotedToSelf?: boolean;
  readOnly?: true;
  unbound?: boolean;
  multiple?: boolean;
  temporary?: boolean;
  unresolvedQuote?: boolean;
  masterOff?: boolean;
  humanOff?: boolean;
  grantClock?: () => number;
} = {}) {
  const { author = ownerA, channel = "private", protocol = a3Question } = options;
  const config = configuration();
  config.characterBindings[0]!.character.modelConfig.imageUnderstanding = !options.masterOff;
  config.characterBindings[0]!.character.modelConfig.allowGroupVision = !options.humanOff;
  let clockReads = 0;
  const f = await fixture(t, {
    read: async () => config,
    findIdentityKind: who => who === a2Ai ? "AI" : who === a2Human ? "HUMAN" : "UNKNOWN",
    grantClock: () => { clockReads++; return options.grantClock?.() ?? 0; },
  });
  const host = resolveOnebotEvent({
    post_type: "message", message_type: channel, message_id: "930", user_id: author, self_id: bot,
    ...(channel === "group" ? { group_id: group } : {}),
    ...(options.temporary ? { sub_type: "group", sender: { user_id: author, group_id: group } } : {}), message: protocol,
  });
  assert.ok(host);
  const outbound = t.mock.method(globalThis, "fetch", async () => assert.fail("A3 fixture must not call the network"));
  const entry = f.prepare(host);
  const source: ChannelTurnMessage = {
    externalMessageId: host.messageId, authorOpenId: host.userId, authorPlatformUid: host.userId,
    content: host.content, commandText: readOnebotAddressedCommandText(host.data, ["测试角色"]).commandText,
    addressedToSelf: options.addressed ?? (channel === "private"),
    ...(options.readOnly ? { readOnly: true as const } : {}),
    ...(options.quotedToSelf ? { quotedToSelf: true } : {}),
    ...(options.unresolvedQuote ? { quotedMessage: { messageId: a2Target } } : {}),
    // Deliberately omit the projected images/voices. The protocol is the authority for their absence.
  };
  const { scope, base } = scopedSender(host);
  const original = { event: host, identity: entry.identity, latestImageNames: ["测试角色"] };
  const originals: OnebotMessageSource[] = [original];
  const messages = [source];
  const projected = new WeakMap<ChannelTurnMessage, OnebotMessageSource>(options.unbound ? [] : [[source, original]]);
  if (options.multiple) {
    const otherHost = message(channel, author, "931");
    const otherEntry = f.prepare(otherHost);
    const otherOriginal = { event: otherHost, identity: otherEntry.identity };
    const otherRow = { ...source, externalMessageId: otherHost.messageId, content: otherHost.content, commandText: otherHost.content };
    originals.push(otherOriginal);
    messages.push(otherRow);
    projected.set(otherRow, otherOriginal);
  }
  return { f, source, messages, outbound, checks: () => clockReads,
    scope: { characterId: scope.characterId, bindingId: scope.bindingId, externalConversationId: scope.conversationKey },
    run: <T>(run: Parameters<typeof runPreparedOnebotTurn<T>>[3], ttl: CapabilityTtl = grantTtl) =>
      runPreparedOnebotTurn({ runtime: f, ttl, connectionId: scope.connectionId, originals, projected }, messages,
        { ...scope, externalConversationId: scope.conversationKey, eventType: channel === "group" ? "GROUP_MESSAGE" : "PRIVATE_MESSAGE" }, run, base),
  };
}

type A3Services = NonNullable<Parameters<typeof inspectLatestGeneratedImageForQuestion>[2]>;
function a3MockServices(t: TestContext, options: { cached?: boolean; missing?: boolean; failure?: boolean } = {}, calls: string[] = []) {
  const prepare = t.mock.fn<A3Services["prepare"]>(async () => {
    calls.push("prepare");
    return options.missing ? null : { facts: a3Facts, cachedFacts: options.cached ? a3Observed : null, assetKey: "fixture-version" };
  });
  const execute = t.mock.fn<A3Services["execute"]>(async () => {
    calls.push("execute");
    return options.failure ? { ...a3Facts, visual: { status: "failed" } } : a3Observed;
  });
  const store = t.mock.fn<NonNullable<A3Services["store"]>>(async () => { calls.push("store"); return true; });
  return { calls, prepare, execute, store };
}

const a3HasDescription = (value: GeneratedImageFacts | null | undefined) => JSON.stringify(value ?? null).includes(a3Caption);

for (const scenario of ["owner", "human", "unknown", "AI", "read-only", "unbound", "unaddressed", "quoted-address-only", "group-mention", "group-name", "multiple", "image", "voice", "file", "video", "mface", "forward", "CQ-image", "protocol-reply", "CQ-reply", "unresolved-quote", "temporary", "prompt-only", "warm", "unknown-warm", "cold-disabled", "warm-disabled", "cold-switch-off", "warm-switch-off", "human-switch-off", "settings-off", "budget-empty", "budget-recheck", "grant-expired", "no-target", "vision-failed"] as const) {
  test(`A3: ${scenario} uses the original message and guards description release`, async t => {
    const budget = createMediaVisionBudget(["warm", "unknown-warm", "warm-disabled", "warm-switch-off", "budget-empty"].includes(scenario) ? 0 : 1);
    const calls: string[] = [];
    const groupCase = ["unaddressed", "quoted-address-only", "group-mention", "group-name"].includes(scenario);
    const attachment = ["image", "voice", "file", "video", "mface", "forward"].includes(scenario);
    const entry = await a3Request(t, {
      ...(groupCase ? { channel: "group", addressed: scenario === "group-mention" || scenario === "group-name" } : {}),
      ...(scenario === "human" || scenario === "human-switch-off" ? { author: a2Human } : {}),
      ...(scenario === "unknown" || scenario === "unknown-warm" ? { author: a2Unknown } : {}),
      ...(scenario === "AI" ? { author: a2Ai } : {}),
      ...(scenario === "read-only" ? { readOnly: true } : {}),
      unbound: scenario === "unbound", multiple: scenario === "multiple", quotedToSelf: scenario === "quoted-address-only",
      temporary: scenario === "temporary", unresolvedQuote: scenario === "unresolved-quote", masterOff: scenario === "cold-switch-off" || scenario === "warm-switch-off",
      humanOff: scenario === "human-switch-off",
      protocol: attachment ? [{ type: "text", data: { text: a3Question } }, { type: scenario, data: {} }]
        : scenario === "protocol-reply" || scenario === "unresolved-quote" ? [{ type: "reply", data: { id: a2Target } }, { type: "text", data: { text: a3Question } }]
          : scenario === "CQ-image" ? `[CQ:image,file=fixture]${a3Question}`
            : scenario === "CQ-reply" ? `[CQ:reply,id=${a2Target}]${a3Question}`
            : scenario === "group-mention" ? [{ type: "at", data: { qq: bot } }, { type: "text", data: { text: a3Question } }]
              : scenario === "group-name" ? `测试角色，${a3Question}` : scenario === "prompt-only" ? a3PromptQuestion : a3Question,
      grantClock: () => {
        calls.push("clock");
        if (scenario === "budget-recheck" && calls.filter(call => call === "clock").length === 1) budget.consume();
        return scenario === "grant-expired" && calls.filter(call => call === "clock").length > 1 ? grantTtl.grantMs : 0;
      },
    });
    const services = a3MockServices(t, {
      cached: ["warm", "unknown-warm", "warm-disabled", "warm-switch-off", "prompt-only"].includes(scenario),
      missing: scenario === "no-target", failure: scenario === "vision-failed",
    }, calls);
    const subtract = budget.consume.bind(budget);
    const debit = t.mock.method(budget, "consume", (...args: Parameters<typeof subtract>) => { calls.push("debit"); return subtract(...args); });
    const expectCold = ["owner", "human", "group-mention", "group-name", "vision-failed"].includes(scenario);
    const expectDescription = (expectCold && scenario !== "vision-failed") || scenario === "warm";
    const expectNoPrepare = attachment || ["unaddressed", "quoted-address-only", "AI", "read-only", "unbound", "multiple", "CQ-image", "protocol-reply", "CQ-reply", "unresolved-quote", "temporary"].includes(scenario);
    assert.equal(await entry.run(async (turn, _identity, _quoted, getLatestImageRequest) => {
      assert.ok(turn && getLatestImageRequest);
      if (scenario === "prompt-only" || scenario === "unknown-warm" || scenario === "unbound") {
        assert.ok(isLatestImageObservationIntent(entry.source), "intent survives denial for history redaction");
      }
      const request = prepareLatestImageRequest(entry.messages, { turn, getLatestImageRequest });
      const observation = await inspectLatestGeneratedImageForQuestion(entry.source, {
        prisma: getPrisma(), scope: entry.scope, settings: scenario === "settings-off" ? null : a2Settings, budget, request,
      }, services);
      assert.equal(a3HasDescription(observation), expectDescription);
      if (scenario === "prompt-only") {
        assert.equal(observation?.requestedDescription, a3Facts.requestedDescription);
        assert.notEqual(observation?.visual.status, "ok");
      }
      return "done";
    }, scenario.endsWith("disabled") ? capabilityTtlDisabled : grantTtl), "done");
    if (expectNoPrepare) assert.equal(services.prepare.mock.callCount(), 0);
    assert.equal(services.execute.mock.callCount(), expectCold ? 1 : 0);
    assert.equal(services.store.mock.callCount(), expectCold && scenario !== "vision-failed" ? 1 : 0);
    assert.equal(debit.mock.callCount(), expectCold || scenario === "budget-recheck" ? 1 : 0);
    assert.equal(entry.checks(), expectCold || scenario === "warm" || scenario === "grant-expired" ? 2 : scenario === "budget-recheck" ? 1 : 0);
    if (expectCold) assert.deepEqual(calls, ["prepare", "clock", "clock", "debit", "execute", ...(scenario === "vision-failed" ? [] : ["store"])]);
    if (scenario === "warm") assert.deepEqual(calls, ["prepare", "clock", "clock"], "a hot hit consumes a grant but no attempt budget");
    if (scenario === "budget-recheck") assert.deepEqual(calls, ["prepare", "clock", "debit"], "the simulated debit cannot be followed by grant consumption");
    if (services.prepare.mock.callCount()) {
      const scope = services.prepare.mock.calls[0]!.arguments[1];
      assert.equal(scope.connectionId, route.id);
      assert.equal(scope.accountQq, bot);
      assert.equal(scope.externalConversationId, entry.scope.externalConversationId);
    }
    assert.equal(entry.outbound.mock.callCount(), 0);
    assert.equal(entry.f.ledger.snapshot().used, 0);
  });
}

for (const phase of ["asset-lookup", "read-before-provider", "provider", "store"] as const) {
  test(`A3: closure at ${phase} stops late work or disclosure`, async t => {
    const entry = await a3Request(t);
    const arrived = barrier(), resume = barrier();
    const originalBegin = entry.f.beginCapabilityTurn;
    let control: ReturnType<typeof originalBegin>;
    t.mock.method(entry.f, "beginCapabilityTurn", (...args: Parameters<typeof originalBegin>) => {
      control = originalBegin(...args);
      return control;
    });
    const mock = a3MockServices(t);
    const wait = async () => { arrived.release(); await resume.wait; };
    let providerCalls = 0;
    const services: A3Services = {
      prepare: async (...args) => { if (phase === "asset-lookup") await wait(); return mock.prepare(...args); },
      execute: async (_asset, _settings, current) => {
        if (phase === "read-before-provider") await wait();
        if (!current()) return { ...a3Facts, visual: { status: "failed" } };
        providerCalls++;
        if (phase === "provider") await wait();
        return a3Observed;
      },
      store: async (...args) => { if (phase === "store") await wait(); return mock.store(...args); },
    };
    const budget = createMediaVisionBudget(1);
    const active = entry.run(async (turn, _identity, _quoted, getLatestImageRequest) => {
      assert.ok(turn && getLatestImageRequest);
      const request = prepareLatestImageRequest(entry.messages, { turn, getLatestImageRequest });
      const result = await inspectLatestGeneratedImageForQuestion(entry.source,
        { prisma: getPrisma(), scope: entry.scope, settings: a2Settings, budget, request }, services);
      assert.equal(a3HasDescription(result), false);
      return "done";
    });
    try { await reach(arrived.wait); control?.end(); } finally { resume.release(); }
    assert.equal(await active, "done");
    assert.equal(providerCalls, phase === "provider" || phase === "store" ? 1 : 0);
    assert.equal(mock.store.mock.callCount(), phase === "store" ? 1 : 0);
    assert.equal(budget.remaining, phase === "asset-lookup" ? 1 : 0);
    assert.equal(entry.outbound.mock.callCount(), 0);
    assert.equal(entry.f.ledger.snapshot().used, 0);
  });
}

test("A3: use the original request after A2 processing; do not recover authority from a clone or replacement", async t => {
  const entry = await a3Request(t);
  const mock = a3MockServices(t, { cached: true });
  const input = { prisma: getPrisma(), scope: entry.scope, settings: a2Settings, budget: createMediaVisionBudget(0) };
  let afterClose: (() => ReturnType<typeof inspectLatestGeneratedImageForQuestion>) | undefined;
  assert.equal(await entry.run(async (turn, _identity, getQuotedRequest, getLatestImageRequest) => {
    assert.ok(turn && getQuotedRequest && getLatestImageRequest);
    const request = prepareLatestImageRequest(entry.messages, { turn, getLatestImageRequest });
    const [postA2] = await attachQuotedImageDescriptions(entry.messages, { ...input, requests: prepareQuotedImageRequests(entry.messages, { turn, getQuotedRequest }) });
    assert.ok(postA2);
    assert.equal(a3HasDescription(await inspectLatestGeneratedImageForQuestion({ ...postA2 }, { ...input, request }, mock)), false);
    const previous = entry.source.commandText;
    entry.source.commandText = a3PromptQuestion;
    assert.equal(a3HasDescription(await inspectLatestGeneratedImageForQuestion(entry.source, { ...input, request }, mock)), false);
    entry.source.commandText = previous;
    assert.equal(a3HasDescription(await inspectLatestGeneratedImageForQuestion(entry.source, {
      ...input, scope: { ...entry.scope, externalConversationId: "c:10009" }, request,
    }, mock)), false);
    assert.equal(a3HasDescription(await inspectLatestGeneratedImageForQuestion(entry.source, { ...input, request }, mock)), true);
    afterClose = () => inspectLatestGeneratedImageForQuestion(entry.source, { ...input, request }, mock);
    return "done";
  }), "done");
  assert.ok(afterClose);
  assert.equal(a3HasDescription(await afterClose()), false);
  assert.equal(mock.prepare.mock.callCount(), 1);
  assert.equal(entry.checks(), 2);
  assert.equal(entry.outbound.mock.callCount(), 0);
});

test("sender 310 and 323: only a matching running turn can use the real wrapper or base sender", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const requests = t.mock.method(globalThis, "fetch", async () => confirmedSend());
  const event = message("group");
  const a = scopedSender(event);
  const b = scopedSender(message("private"));
  const entry = f.prepare(event);
  const aTurn = f.beginCapabilityTurn(a.scope, [entry.identity], a.base);
  const bTurn = f.beginCapabilityTurn(b.scope, [], b.base);
  assert.ok(aTurn && bTurn);
  assert.equal(f.beginCapabilityTurn(a.scope, [], a.base), null, "an existing owner cannot be replaced");
  assert.equal(f.beginCapabilityTurn(b.scope, [], a.base), null, "a foreign destination cannot claim the sender");
  assert.deepEqual(await aTurn.turn.replySender("created"), { refused: { reason: "turn_not_running" } });
  assert.deepEqual(await a.base("created directly"), { refused: { reason: "turn_not_running" } });
  const entered = barrier(), continueA = barrier();
  const runA = aTurn.turn.run(async () => {
    assert.ok(await aTurn.turn.bindIdentity(entry.identity, event));
    entered.release();
    await continueA.wait;
    assert.equal((await aTurn.turn.replySender("own wrapper"))?.refused, undefined);
    assert.equal((await a.base("own base"))?.refused, undefined);
  });
  try {
    await entered.wait;
    assert.deepEqual(await a.base("no context"), { refused: { reason: "no_current_turn" } });
    assert.deepEqual(await aTurn.turn.replySender("no context"), { refused: { reason: "no_current_turn" } });
    await bTurn.turn.run(async () => {
      assert.deepEqual(await a.base("wrong context"), { refused: { reason: "foreign_turn" } });
      const lookup = WeakMap.prototype.get;
      let baseInspections = 0;
      const observe = t.mock.method(WeakMap.prototype, "get", function(this: WeakMap<object, unknown>, key: object) {
        const value = lookup.call(this, key);
        if (key === a.base && (value as { state?: string } | undefined)?.state === "bound") baseInspections++;
        return value;
      });
      try {
        assert.deepEqual(await aTurn.turn.replySender("wrong context"), { refused: { reason: "foreign_turn" } });
        assert.equal(baseInspections, 0, "an invalid wrapper call must not even enter the base sender");
      } finally { observe.mock.restore(); }
      const c = scopedSender();
      const nested = f.beginCapabilityTurn(c.scope, [], c.base);
      assert.ok(nested);
      await assert.rejects(nested.turn.run(() => assert.fail("nested turn ran")), /nested capability turn/);
      assert.deepEqual(await c.base("nested ended"), { refused: { reason: "turn_ended" } });
      assert.equal((await bTurn.turn.replySender("independent second turn"))?.refused, undefined);
    });
    assert.equal(requests.mock.callCount(), 1);
  } finally { continueA.release(); await runA; }
  assert.equal(requests.mock.callCount(), 3);
  assert.deepEqual(await aTurn.turn.replySender("ended"), { refused: { reason: "turn_ended" } });
  assert.deepEqual(await a.base("ended directly"), { refused: { reason: "turn_ended" } });
  assert.equal(f.beginCapabilityTurn(a.scope, [], a.base), null, "a closed sender cannot be reused");
  f.releasePending(entry.identity, event, true);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("sender 323: never-bound text, quote and at work; all capability representations refuse before any effect", async t => {
  const sent: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, `${senderConfig.httpUrl}/send_group_msg`);
    sent.push(JSON.parse(String(init.body)).message);
    return confirmedSend();
  });
  const stat = t.mock.method(fs, "stat", async () => assert.fail("an unauthorized media path touched the filesystem"));
  let atLookups = 0;
  const base = createReplySender(senderConfig, message("group"), { selfQq: bot, resolveAtQq: () => { atLookups++; return ownerB; } });
  for (const options of [{ voice: true }, { voiceSettings: senderVoice }, { image: senderImage }, { faces: ["14"] },
    { sticker: { id: "fixture", filePath: "synthetic.png" } }, { voiceAudio: Buffer.of(1) }, { emoji: {} }]) {
    assert.deepEqual(await base("must not fall back to text", { ...options, atMessageId: "test" } as ChannelReplyOptions),
      { refused: { reason: "unbound_capability_content" } });
  }
  assert.equal(atLookups, 0);
  assert.equal(stat.mock.callCount(), 0);
  assert.deepEqual(sent, []);
  assert.equal((await base("quoted", { replyToMessageId: "101" }))?.refused, undefined);
  assert.equal((await base("addressed", { atMessageId: "test" }))?.at?.status, "sent");
  const rawCq = "[CQ:image,file=synthetic.png]";
  assert.equal((await base(rawCq))?.refused, undefined);
  assert.deepEqual(sent, [[{ type: "reply", data: { id: "101" } }, { type: "text", data: { text: "quoted" } }],
    [{ type: "at", data: { qq: ownerB } }, { type: "text", data: { text: "addressed" } }],
    [{ type: "text", data: { text: rawCq } }]]);
});

test("sender 323: end during split delivery retains the submitted receipt and blocks late media", async t => {
  const f = await fixture(t);
  const { base, scope } = scopedSender(message("group", ownerA, "split", "30992"), () => ownerB);
  const control = f.beginCapabilityTurn(scope, [], base);
  assert.ok(control);
  const first = barrier(), response = barrier();
  const calls = t.mock.method(globalThis, "fetch", async () => { first.release(); await response.wait; return confirmedSend(); });
  const read = t.mock.method(fs, "stat", async () => assert.fail("late image read"));
  const sending = control.turn.run(() => control.turn.replySender("first\nsecond", {
    segments: ["first", "second"], image: senderImage, atMessageId: "first-target",
  }));
  await first.wait;
  control.end();
  response.release();
  const result = await sending;
  assert.deepEqual(result?.refused, { reason: "turn_ended", submitted: 1, sent: 1 });
  assert.deepEqual(result?.text, { sent: 1 });
  assert.equal(result?.at?.status, "sent");
  assert.equal(result?.image, undefined);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(read.mock.callCount(), 0);
});

test("sender 323: network rejection, late temporary fallback and late synthesis retry stay distinct", async t => {
  const f = await fixture(t);
  const event = { ...message("private"), tempGroupId: group };
  const rejected = scopedSender(event);
  const late = scopedSender(event);
  const voiceEvent = message("group");
  const voice = scopedSender(voiceEvent);
  const voiceTtl = { state: "enabled" as const, grantMs: 1000, selfCheckMs: 1000 };
  const voiceEntry = f.prepare(voiceEvent);
  const networkTurn = f.beginCapabilityTurn(rejected.scope, [], rejected.base);
  const lateTurn = f.beginCapabilityTurn(late.scope, [], late.base);
  const voiceTurn = f.beginCapabilityTurn(voice.scope, [voiceEntry.identity], voice.base, voiceTtl);
  assert.ok(networkTurn && lateTurn && voiceTurn);
  const calls: string[] = [];
  let atResponse = () => {};
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const endpoint = String(url);
    calls.push(endpoint);
    atResponse();
    return endpoint.startsWith("https://tts.invalid/") ? Response.json({ base_resp: { status_code: 1004, status_msg: "group mismatch" } })
      : Response.json({ status: "failed", retcode: 1400 });
  });
  await assert.rejects(networkTurn.turn.run(() => networkTurn.turn.replySender("both submissions fail")), /ONEBOT_SEND_PRIVATE_FAILED/);
  assert.equal(calls.length, 2, "an explicit protocol rejection permits the ordinary retry");
  atResponse = lateTurn.end;
  assert.deepEqual(await lateTurn.turn.run(() => late.base("do not retry")),
    { text: { sent: 0, lastFailure: "failed" }, refused: { reason: "turn_ended", submitted: 1, sent: 0 } });
  assert.equal(calls.length, 3);
  atResponse = voiceTurn.end;
  assert.deepEqual(await voiceTurn.turn.run(async () => {
    const bound = await voiceTurn.turn.bindIdentity(voiceEntry.identity, voiceEvent);
    assert.ok(bound);
    const grant = voiceTurn.turn.authorize({ identity: bound, capability: "tts.synthesize", trigger: "explicit_command", addressedToSelf: true });
    assert.equal(grant.allowed, true);
    const voiceAuthorization: OnebotAuthorizedTts = Object.freeze({
      turn: voiceTurn.turn, grant, identity: bound,
      expected: Object.freeze({ characterId: bound.association.characterId, authorKey: bound.association.authorKey,
        sourceMessageId: bound.association.sourceMessageId, capability: "tts.synthesize", trigger: "explicit_command" }),
    });
    return voiceTurn.turn.replySender("语音", { voice: true, voiceSettings: senderVoice, voiceAuthorization });
  }), { refused: { reason: "turn_ended" } });
  assert.equal(calls.length, 4, "the charged TTS request is not retried and text is not sent after ending");
  assert.match(calls.at(-1)!, /^https:\/\/tts\.invalid\//u);
});

test("voice file cleanup tracks an idle file across turn closure and retries a failed unlink", async t => {
  const f = await fixture(t);
  const voiceTtl = { state: "enabled" as const, grantMs: 1000, selfCheckMs: 1000 };
  const files = new Map<string, number>();
  const requests: string[] = [];
  const warnings = t.mock.method(console, "warn", () => undefined);
  t.mock.method(fs, "mkdir", async () => undefined);
  t.mock.method(fs, "readdir", async () => [...files.keys()].map(path => basename(path)));
  t.mock.method(fs, "stat", async path => ({ mtimeMs: files.get(String(path)) }));
  let rejectUnlink = false;
  const unlink = t.mock.method(fs, "unlink", async path => {
    if (rejectUnlink) throw Object.assign(new Error("mock locked file"), { code: "EBUSY" });
    files.delete(String(path));
  });
  let gatewayRejectFile = false;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("https://tts.invalid/")) return new Response(buildWav(Buffer.alloc(4800), 24000), {
      headers: { "content-type": "audio/wav" },
    });
    assert.equal(url, `${senderConfig.httpUrl}/send_private_msg`);
    const file = JSON.parse(String(init?.body)).message[0].data.file as string;
    requests.push(file);
    if (gatewayRejectFile && file.startsWith("file:")) return Response.json({ status: "failed", retcode: 1400 });
    return confirmedSend();
  });
  const settings = { voice: true, voiceSettings: { ...senderVoice, provider: "openai" as const } };
  let msgSeq = 0;
  const next = () => {
    const ev = message("private", ownerA, `cleanup-${++msgSeq}`);
    const entry = f.prepare(ev);
    const sender = scopedSender(ev);
    const control = f.beginCapabilityTurn(sender.scope, [entry.identity], sender.base, voiceTtl);
    assert.ok(control);
    return { sender, control, send: () => control.turn.run(async () => {
      const bound = await control.turn.bindIdentity(entry.identity, ev);
      assert.ok(bound);
      const grant = control.turn.authorize({ identity: bound, capability: "tts.synthesize", trigger: "explicit_command", addressedToSelf: true });
      assert.equal(grant.allowed, true);
      const voiceAuthorization: OnebotAuthorizedTts = Object.freeze({
        turn: control.turn, grant, identity: bound,
        expected: Object.freeze({ characterId: bound.association.characterId, authorKey: bound.association.authorKey,
          sourceMessageId: bound.association.sourceMessageId, capability: "tts.synthesize", trigger: "explicit_command" }),
      });
      return control.turn.replySender("语音", { ...settings, voiceAuthorization });
    }) };
  };
  let held: ReturnType<typeof barrier> | undefined;
  let writing: ReturnType<typeof barrier> | undefined;
  let latest = "";
  t.mock.method(fs, "writeFile", async path => {
    latest = String(path);
    assert.ok(getCurrentCapabilityTurn(), "the test must pause an authorized write");
    writing?.release();
    await held?.wait;
    files.set(latest, Date.now());
  });
  for (const fail of [false, true]) {
    const voice = next();
    held = barrier(); writing = barrier();
    const reply = voice.send();
    await writing.wait;
    assert.equal(files.has(latest), false);
    voice.control.end();
    rejectUnlink = fail;
    held.release();
    assert.deepEqual(await reply, { refused: { reason: "turn_ended" } });
    assert.deepEqual(requests, []);
    assert.equal(files.has(latest), fail);
  }
  assert.equal(unlink.mock.callCount(), 2);
  assert.equal(warnings.mock.callCount(), 1);
  assert.match(String(warnings.mock.calls[0]?.arguments[0]), /未确认清理/);
  assert.equal(warnings.mock.calls[0]?.arguments[1], basename(latest));
  const pending = latest;
  files.set(pending, Date.now() - 3_600_001);
  held = undefined; writing = undefined; rejectUnlink = false;

  // End after writeVoiceFile's recheck, while the expiry sweep is starting, before the next send check.
  const late = next();
  const readDir = t.mock.method(fs, "readdir", async () => { late.control.end(); return []; });
  assert.deepEqual(await late.send(), { refused: { reason: "turn_ended" } });
  assert.equal(files.has(latest), false);
  assert.deepEqual(requests, []);
  assert.equal(readDir.mock.callCount(), 1);
  readDir.mock.restore();

  // Pause the gateway so the regular sweep runs while the next turn is still open.
  const swept = barrier();
  const trackUnlink = t.mock.method(fs, "unlink", async path => {
    files.delete(String(path));
    if (String(path) === pending) swept.release();
  });
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).startsWith(senderConfig.httpUrl)) await swept.wait;
    return fetch(url, init);
  });
  assert.equal((await next().send())?.refused, undefined);
  assert.equal(trackUnlink.mock.callCount(), 1);
  assert.equal(files.has(pending), false);
  assert.equal(files.has(latest), true);
  assert.match(requests[0]!, /^file:/u);
  gatewayRejectFile = true;
  assert.equal((await next().send())?.refused, undefined);
  assert.deepEqual(requests.map(file => file.split(":")[0]), ["file", "file", "base64"]);
  assert.equal(files.has(latest), false, "explicit file rejection settles the file before base64 fallback");
});

test("voice file survives an unconfirmed gateway result until the regular expiry sweep", async t => {
  const f = await fixture(t);
  const voiceTtl = { state: "enabled" as const, grantMs: 1000, selfCheckMs: 1000 };
  const files = new Map<string, number>();
  const requests: string[] = [];
  const swept = barrier();
  let latest = "", unconfirmedPath = "";
  t.mock.method(fs, "mkdir", async () => undefined);
  t.mock.method(fs, "writeFile", async (path, data) => {
    assert.ok(Buffer.isBuffer(data) && data.length > 0);
    latest = String(path);
    files.set(latest, Date.now());
  });
  t.mock.method(fs, "readdir", async () => [...files.keys()].map(path => basename(path)));
  t.mock.method(fs, "stat", async path => ({ mtimeMs: files.get(String(path)) }));
  const unlink = t.mock.method(fs, "unlink", async path => {
    files.delete(String(path));
    if (path === unconfirmedPath) swept.release();
  });
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("https://tts.invalid/")) return new Response(buildWav(Buffer.alloc(4800), 24000), {
      headers: { "content-type": "audio/wav" },
    });
    assert.equal(url, `${senderConfig.httpUrl}/send_private_msg`);
    const [segment] = JSON.parse(String(init?.body)).message;
    assert.equal(segment.type, "record");
    const file = segment.data.file as string;
    requests.push(file);
    if (file.startsWith("file:")) {
      assert.ok(files.has(latest) && file.endsWith(`/${basename(latest)}`), "gateway received the file just written");
      if (requests.length === 1) return Response.json({});
      await swept.wait;
      return Response.json({ status: "failed", retcode: 1400 });
    }
    assert.equal(files.has(latest), false, "explicit rejection deletes its file before base64 fallback");
    return confirmedSend();
  });
  let msgSeq = 0;
  const send = () => {
    const ev = message("private", ownerA, `survive-${++msgSeq}`);
    const entry = f.prepare(ev);
    const { scope, base } = scopedSender(ev);
    const control = f.beginCapabilityTurn(scope, [entry.identity], base, voiceTtl);
    assert.ok(control);
    return control.turn.run(async () => {
      const bound = await control.turn.bindIdentity(entry.identity, ev);
      assert.ok(bound);
      const grant = control.turn.authorize({ identity: bound, capability: "tts.synthesize", trigger: "explicit_command", addressedToSelf: true });
      assert.equal(grant.allowed, true);
      const voiceAuthorization: OnebotAuthorizedTts = Object.freeze({
        turn: control.turn, grant, identity: bound,
        expected: Object.freeze({ characterId: bound.association.characterId, authorKey: bound.association.authorKey,
          sourceMessageId: bound.association.sourceMessageId, capability: "tts.synthesize", trigger: "explicit_command" }),
      });
      return control.turn.replySender("语音", {
        voice: true, voiceSettings: { ...senderVoice, provider: "openai" }, voiceAuthorization,
      });
    });
  };

  await assert.rejects(send(), /ONEBOT_SEND_UNCONFIRMED/);
  assert.deepEqual(requests.map(file => file.split(":")[0]), ["file"], "unknown delivery must not cause another request");
  unconfirmedPath = latest;
  assert.ok(files.has(unconfirmedPath));
  assert.equal(unlink.mock.callCount(), 0);

  files.set(unconfirmedPath, Date.now() - 3_600_001);
  assert.equal((await send())?.refused, undefined);
  assert.deepEqual(unlink.mock.calls.map(call => call.arguments[0]), [unconfirmedPath, latest]);
  assert.equal(files.size, 0);
  assert.deepEqual(requests.map(file => file.split(":")[0]), ["file", "file", "base64"]);
});

test("sender 311 and 316: missing index and failed rollback remain refused until their descriptors settle", async t => {
  const driver = onebotCapabilityResourceDrivers.delivery;
  let failure: "before" | "after" | undefined;
  const f = await fixture(t, { deliveryDriver: {
    inspect: driver.inspect,
    clear(location) {
      if (failure === "before") throw new Error("fixture before cleanup");
      const result = driver.clear(location);
      if (failure === "after") throw new Error("fixture lost cleanup acknowledgement");
      return result;
    },
  } });
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("unverified sender reached network"));
  const failed = scopedSender();
  const originalPublish = f.ledger.publish.bind(f.ledger);
  failure = "before";
  const publish = t.mock.method(f.ledger, "publish", (owner, handles, write) => originalPublish(owner, handles, () => {
    write();
    throw new Error("fixture partial publication");
  }));
  assert.equal(f.beginCapabilityTurn(failed.scope, [], failed.base), null);
  publish.mock.restore();
  assert.deepEqual(await failed.base("rollback pending"), { refused: { reason: "turn_ended" } });
  const pendingLookup = WeakMap.prototype.get;
  const lostPartialIndex = t.mock.method(WeakMap.prototype, "get", function(this: WeakMap<object, unknown>, key: object) {
    const value = pendingLookup.call(this, key);
    return key === failed.base && (value as { state?: string } | undefined)?.state === "bound" ? undefined : value;
  });
  try {
    assert.deepEqual(await failed.base("only the rollback marker remains"), { refused: { reason: "turn_ended" } });
  } finally { lostPartialIndex.mock.restore(); }
  assert.equal(f.beginCapabilityTurn(failed.scope, [], failed.base), null);
  assert.equal(f.ledger.snapshot().used, 1);
  failure = "after";
  f.patrolAt(50);
  assert.equal(f.ledger.snapshot().used, 0, "confirmed rollback releases the descriptor even if it throws after cleanup");
  const recovered = f.beginCapabilityTurn(failed.scope, [], failed.base);
  assert.ok(recovered);
  recovered.end();
  assert.equal(f.ledger.snapshot().used, 0);

  const { base, scope } = scopedSender();
  const control = f.beginCapabilityTurn(scope, [], base);
  assert.ok(control);
  const lookup = WeakMap.prototype.get;
  const absent = t.mock.method(WeakMap.prototype, "get", function(this: WeakMap<object, unknown>, key: object) {
    const value = lookup.call(this, key);
    return key === base && (value as { state?: string } | undefined)?.state === "bound" ? undefined : value;
  });
  failure = "before";
  try {
    await control.turn.run(async () => {
      assert.deepEqual(await base("missing but published"), { refused: { reason: "turn_ended" } });
      assert.deepEqual(await control.turn.replySender("same key", { image: senderImage }), { refused: { reason: "turn_ended" } });
    });
    assert.equal(f.ledger.snapshot().used, 1, "missing live index is not proof of cleanup");
    assert.deepEqual(await base("closed during compensation", { faces: ["14"] }), { refused: { reason: "turn_ended" } });
    assert.equal(fetch.mock.callCount(), 0);
  } finally { absent.mock.restore(); }
  failure = "after";
  f.patrolAt(100);
  assert.equal(f.ledger.snapshot().used, 0);
  assert.equal(f.beginCapabilityTurn(scope, [], base), null);
});

test("sender 323: recheck after image stat and after a rejected custom face before any fallback", async t => {
  const f = await fixture(t);
  const image = scopedSender(), face = scopedSender();
  const imageTurn = f.beginCapabilityTurn(image.scope, [], image.base);
  const faceTurn = f.beginCapabilityTurn(face.scope, [], face.base);
  assert.ok(imageTurn && faceTurn);
  const stat = t.mock.method(fs, "stat", async () => { imageTurn.end(); return { size: 1 }; });
  const read = t.mock.method(fs, "readFile", async () => assert.fail("late file read"));
  const requests = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (!url.endsWith("/send_custom_face")) return confirmedSend();
    faceTurn.end();
    return Response.json({ status: "failed", retcode: 1400 });
  });
  const interrupted = await imageTurn.turn.run(() => image.base("text first", { image: senderImage }));
  assert.deepEqual(interrupted, { text: { sent: 1 }, refused: { reason: "turn_ended", submitted: 1, sent: 1 } });
  assert.equal(stat.mock.callCount(), 1);
  assert.equal(read.mock.callCount(), 0);
  const faceDelivery = await faceTurn.turn.run(() => face.base("text first", {
    sticker: { id: "fixture", filePath: "synthetic.png", qqEmojiId: "fixture" },
  }));
  assert.deepEqual(faceDelivery, { emoji: { status: "failed", reason: "send_failed" }, text: { sent: 1 }, refused: { reason: "turn_ended", submitted: 2, sent: 1 } });
  assert.equal(stat.mock.callCount(), 1, "the rejected face cannot start the image fallback after the turn ended");
  assert.equal(requests.mock.callCount(), 3);
});

test("sender 323: an unconfigured identity policy still binds the actual sender", async t => {
  const runtime = createOnebotCapabilityRuntime();
  const { base, scope } = scopedSender(message("private"));
  const requests = t.mock.method(globalThis, "fetch", async () => {
    assert.ok(getCurrentCapabilityTurn());
    return confirmedSend();
  });
  assert.equal(runtime.beginCapabilityTurn({ ...scope, connectionId: "different-connection" }, [], base, capabilityTtlDisabled), null);
  const result = await runPreparedOnebotTurn({ runtime, ttl: capabilityTtlDisabled, connectionId: scope.connectionId, originals: [], projected: new WeakMap() },
    [], { ...scope, externalConversationId: scope.conversationKey, eventType: "PRIVATE_MESSAGE" }, async turn => {
      assert.ok(turn);
      assert.equal((await turn.replySender("text"))?.refused, undefined);
      return "finished";
    }, base);
  assert.equal(result, "finished");
  assert.deepEqual(await base("late"), { refused: { reason: "turn_ended" } });
  assert.equal(requests.mock.callCount(), 1);
});

test("sender 323: prepared handoff cannot fall back to a raw sender when turn reservation fails", async t => {
  const f = await fixture(t, { capacity: 4, pending: { policy: pendingPolicy } });
  const entry = f.prepare(message("private"));
  const { base, scope } = scopedSender(entry.host);
  const source = { identity: entry.identity, event: entry.host };
  const row = { authorOpenId: entry.host.userId, externalMessageId: entry.host.messageId, content: entry.host.content };
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("binding rejection reached gateway"));
  const result = await runPreparedOnebotTurn({ runtime: f, ttl: capabilityTtlDisabled, originals: [source], projected: new WeakMap([[row, source]]) },
    [row], { ...scope, eventType: "PRIVATE_MESSAGE", externalConversationId: scope.conversationKey },
    async () => assert.fail("binding rejection reached pipeline reply"), base);
  assert.equal(result, null);
  assert.equal(fetch.mock.callCount(), 0);
  f.releasePending(entry.identity, entry.host, true);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("sender 323: a full pipeline refusal records the reason and never fabricates an at receipt", async t => {
  const f = await fixture(t);
  const { base, scope } = scopedSender(message("private"));
  const control = f.beginCapabilityTurn(scope, [], base);
  assert.ok(control);
  control.end();
  const delivery: ChannelReplyDelivery[] = [];
  const requests = t.mock.method(globalThis, "fetch", async () => assert.fail("refused reply reached gateway"));
  type Input = Parameters<typeof deliverChannelTurnReply>[0];
  const result = await deliverChannelTurnReply({
    prisma: getPrisma(), character: { id: scope.characterId, modelConfig: {} } as Input["character"],
    platform: "qq-onebot", characterId: scope.characterId, sendReply: control.turn.replySender, isGroup: false, messages: [],
    generated: { action: "reply", reply: "fixture", usedCatchphraseIds: [], groupDecision: { atMessageId: "fixture" } } as Input["generated"],
    replyFaces: [], replySticker: null, replyVoice: true, replyImage: null, replySegments: [], voiceSettings: null,
    async recordDelivery(record) { delivery.push(structuredClone(record)); },
  });
  assert.deepEqual(result, { reason: "turn_ended" });
  assert.deepEqual(delivery, [{ refused: { reason: "turn_ended" } }]);
  assert.equal(requests.mock.callCount(), 0);
});

test("sender 323: the real private roleplay route can use its never-bound text sender", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  Object.assign(getPrisma(), {
    platformConnection: { update: async () => undefined, findUnique: async () => ({ metadata: { ownerQq: ownerA } }) },
    characterChannelBinding: { findUnique: async () => ({ characterId: route.bindings[0]!.characterId, status: "ACTIVE",
      connection: { platform: route.platform }, character: { ownerId: "fixture", status: "ACTIVE" } }) },
  });
  const record = connectionRecord(route, ownerA);
  record.config = senderConfig;
  const handler = createOnebotMessageHandler(record, f);
  const event = resolveOnebotEvent({ post_type: "message", message_type: "private", message_id: "roleplay", user_id: ownerB,
    self_id: bot, message: "&扮演 存档" });
  assert.ok(event);
  f.deliver(event);
  const requests = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, `${senderConfig.httpUrl}/send_private_msg`);
    assert.deepEqual(JSON.parse(String(init.body)), { user_id: Number(ownerB), message: "仅主人可切换角色扮演或查看存档。" });
    assert.equal(getCurrentCapabilityTurn(), null);
    return confirmedSend();
  });
  try { assert.equal((await handler(event)).status, "replied"); } finally { await handler.stop(); }
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(f.ledger.snapshot().used, 0);
});

function groupHandlerFixture() {
  const record = connectionRecord(route, ownerA);
  record.bindings[0]!.groupChat = { ...GROUP_CHAT_DEFAULTS, mode: "all", mentionWindowSeconds: 0 };
  Object.assign(getPrisma(), {
    platformConnection: { update: async () => undefined },
    characterChannelBinding: { findUnique: async () => null },
    roleplayRoute: { findUnique: async () => null },
    memoryScope: { findUnique: async () => null },
    externalIdentity: { findUnique: async () => null, findMany: async () => [] },
    groupActivity: { upsert: async () => undefined },
    conversation: { findFirst: async () => null },
    roleplayMessage: { count: async () => 0 },
  });
  return record;
}

test("2B review: runner waits for the production flush and releases pending messages before disconnect", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const record = groupHandlerFixture();
  const entered = barrier(), release = barrier();
  let reads = 0, socketClosed = false, stopped = false, disconnected = false;
  Object.assign(getPrisma(), {
    roleplayRoute: { findUnique: async () => {
      if (++reads !== 2) return null;
      entered.release();
      await release.wait;
      return { id: "fixture switched routes" };
    } },
  });
  let gateway!: OnebotHandlers;
  const outcomes: Record<string, unknown>[] = [];
  const handler = createOnebotMessageHandler(record, f);
  const runner = createOnebotRunner({
    load: async () => [record], shouldStop: () => false,
    start: record => startSupervisedOnebotRun({
      record, handleEvent: handler, controller: new AbortController(),
      async connect(_config, incoming) { gateway = incoming; return () => { socketClosed = true; }; },
      log(entry) { if (entry.event === "onebot-message-handled") outcomes.push(entry); },
    }),
  });
  const cleanup = createOnebotAdapterCleanup({
    stopAdmission: () => f.ledger.stopAdmission(),
    async stopRunner() {
      await runner.stop();
      assert.equal(f.ledger.snapshot().used, 0);
      stopped = true;
    },
    finishResources: () => undefined,
    async disconnect() {
      assert.equal(f.pendingSlots(), 0);
      assert.equal(f.ledger.snapshot().used, 0);
      disconnected = true;
    },
    removeSignalListener() {}, markStopped() {},
  });
  try {
    await runner.reconcile();
    await gateway.onMessage(message("group", ownerA, "current-flush"));
    await reach(entered.wait);
    await gateway.onMessage(message("group", ownerA, "cancel-at-stop"));
    assert.deepEqual(outcomes.map(entry => entry.status), ["buffered", "buffered"]);
    assert.equal(f.pendingSlots(), 2);
    const closing = cleanup.finish();
    await nextTick();
    assert.equal(socketClosed, true);
    assert.equal(stopped, false);
    assert.equal(disconnected, false);
    assert.equal(f.pendingSlots(), 1, "pending batch is dropped while the active flush retains ownership");
    assert.equal(f.ledger.snapshot().used, 4, "the active flush retains its queue slot and source resources");
    assert.deepEqual(await handler(message("group")), { status: "ignored", reason: "adapter_stopped" });
    release.release();
    await reach(closing);
    assert.equal(stopped, true);
    assert.equal(disconnected, true);
    assert.equal(reads, 3, "the dropped batch did not begin another flush");
  } finally {
    release.release();
    await cleanup.finish();
  }
});

test("2B review: overload and unverified provenance have distinct outcomes and cannot enter the ordinary reply queue", async t => {
  const f = await fixture(t, { capacity: 1, pending: { policy: pendingPolicy } });
  const record = groupHandlerFixture();
  Object.assign(getPrisma(), {
    externalIdentity: { findUnique: async () => ({ kind: "HUMAN" }) },
    conversation: { updateMany: async () => assert.fail("background task ran after its reservation was refused") },
  });
  const diagnostic = t.mock.method(console, "error", () => { throw new Error("fixture unavailable diagnostic"); });
  const hold = f.reserveQueueSlot();
  assert.ok(hold);
  const handler = createOnebotMessageHandler(record, f);
  try {
    const forged = message("private", ownerA, "unverified");
    forged.poke = { targetId: bot, action: "", suffix: "" };
    assert.deepEqual(f.deriveIdentityWithStatus(route, forged), { status: "unverified" });
    assert.deepEqual(await handler(forged), { status: "ignored", reason: "capability_identity_unavailable" });
    const privateHost = message("private", ownerA, "private-overload");
    f.deliver(privateHost);
    assert.deepEqual(f.deriveIdentityWithStatus(route, privateHost), { status: "resource_rejected" });
    assert.deepEqual(await handler(privateHost), { status: "ignored", reason: "capability_resources_unavailable" });
    const groupHost = message("group", ownerA, "group-overload");
    f.deliver(groupHost);
    assert.deepEqual(await handler(groupHost), { status: "ignored", reason: "capability_resources_unavailable" });
    await nextTick();
    assert.equal(diagnostic.mock.callCount(), 1, "fire-and-forget rejection is observed even when logging throws");
    assert.equal(f.pendingSlots(), 0);
    assert.equal(f.ledger.snapshot().used, 1);
  } finally {
    await handler.stop();
    hold();
  }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B review: real OneBot pokes reach chat with a payload slot and no identity, alone and in a mixed batch", async t => {
  const reads: string[] = [];
  const f = await fixture(t, { pending: { policy: pendingPolicy }, findIdentityKind(author) { reads.push(author); return "HUMAN"; } });
  const record = groupHandlerFixture();
  const finalIds: string[][] = [];
  const turnPresent: boolean[] = [];
  const usedDuringFlush: number[] = [];
  let business = barrier();
  const environmentKey = process.env.LLM_API_KEY;
  delete process.env.LLM_API_KEY;
  t.after(() => { if (environmentKey !== undefined) process.env.LLM_API_KEY = environmentKey; });
  Object.assign(getPrisma(), {
    character: { findUnique: async () => ({ id: route.bindings[0]!.characterId, status: "ACTIVE", memoryScopes: [{ id: "scope" }],
      get modelConfig() {
        turnPresent.push(getCurrentCapabilityTurn() !== null);
        usedDuringFlush.push(f.ledger.snapshot().used);
        business.release();
        return {};
      } }) },
    message: { findMany: async ({ where }: { where: { externalMessageId: { in: string[] } } }) => {
      finalIds.push(where.externalMessageId.in);
      return [];
    } },
  });
  const handler = createOnebotMessageHandler(record, f);
  try {
    for (const mixed of [false, true]) {
      turnPresent.length = 0;
      usedDuringFlush.length = 0;
      const poke = groupPoke();
      f.deliver(poke);
      assert.deepEqual(f.deriveIdentityWithStatus(route, poke), { status: "unverified" });
      assert.deepEqual(await handler(poke), { status: "buffered", poke: true });
      if (mixed) {
        const ordinary = message("group", ownerA, "author-message");
        f.deliver(ordinary);
        assert.deepEqual(await handler(ordinary), { status: "buffered" });
      }
      assert.equal(f.pendingSlots(), mixed ? 1 : 0);
      assert.equal(f.ledger.snapshot().used, mixed ? 4 : 1, "one poke payload plus any ordinary message's three slots");
      await reach(business.wait);
      await nextTick();
      assert.deepEqual(finalIds.at(-1), mixed ? [poke.messageId, "author-message"] : [poke.messageId]);
      assert.ok(turnPresent.length > 0 && turnPresent.every(Boolean), "even a poke-only turn owns a text sender");
      assert.ok(usedDuringFlush.length > 0 && usedDuringFlush.every(used => used === (mixed ? 6 : 4)),
        "the poke payload stays charged in the running flush");
      assert.equal(f.ledger.snapshot().used, 0, "flush settles the payload once");
      business = barrier();
    }
    assert.deepEqual(reads, [ownerA], "only the author of the real message is bound");
  } finally { await handler.stop(); }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B review: the process ledger alone caps poke admission across group buffers", async t => {
  const f = await fixture(t, { capacity: 1 });
  const record = groupHandlerFixture();
  record.bindings[0]!.groupChat = { ...record.bindings[0]!.groupChat, mentionWindowSeconds: 60 };
  const roleplayRead = t.mock.method(getPrisma().roleplayRoute, "findUnique");
  const handler = createOnebotMessageHandler(record, undefined, f.reservePokePayload);
  try {
    const first = groupPoke();
    f.deliver(first);
    assert.deepEqual(await handler(first), { status: "buffered", poke: true });
    assert.equal(f.ledger.snapshot().used, 1);
    const next = groupPoke(ownerA, String(Number(group) + 1));
    f.deliver(next);
    assert.deepEqual(await handler(next), { status: "ignored", reason: "capability_resources_unavailable" });
    assert.equal(roleplayRead.mock.callCount(), 1, "the rejected poke did not reach routing or buffering");
    assert.equal(f.ledger.snapshot().used, 1);
  } finally { await handler.stop(); }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B review: a poke releases its payload if flush cannot reserve a queue slot", async t => {
  const f = await fixture(t, { capacity: 1, pending: { policy: pendingPolicy } });
  const record = groupHandlerFixture();
  const rejected = barrier();
  const diagnostic = t.mock.method(console, "error", () => rejected.release());
  const handler = createOnebotMessageHandler(record, f);
  try {
    const poke = groupPoke();
    f.deliver(poke);
    assert.deepEqual(await handler(poke), { status: "buffered", poke: true });
    assert.equal(f.ledger.snapshot().used, 1);
    await reach(rejected.wait);
    assert.equal(diagnostic.mock.callCount(), 1);
    assert.equal(f.ledger.snapshot().used, 0, "refused handoff settles the original payload");
  } finally { await handler.stop(); }
});

test("2B review: poke overflow releases payload and a failed release stays charged until patrol", async t => {
  const driver = onebotCapabilityResourceDrivers.payload;
  let broken = false;
  const f = await fixture(t, { capacity: 40, pending: { policy: pendingPolicy }, payloadDriver: {
    inspect: driver.inspect,
    clear(location) {
      if (broken) throw new Error("fixture payload cleanup failure");
      return driver.clear(location);
    },
  } });
  const record = groupHandlerFixture();
  record.bindings[0]!.groupChat = { ...record.bindings[0]!.groupChat, mentionWindowSeconds: 60 };
  let routeReads = 0;
  Object.assign(getPrisma(), {
    roleplayRoute: { findUnique: async () => ++routeReads === 1 ? { id: "switching" } : null },
  });
  const handler = createOnebotMessageHandler(record, f);
  async function sendPoke(index: number) {
    const poke = groupPoke(String(Number(ownerB) + index));
    f.deliver(poke);
    assert.deepEqual(await handler(poke), { status: "buffered", poke: true });
  }
  try {
    await sendPoke(0);
    assert.equal(f.ledger.snapshot().used, 1, "roleplay queue fallback hands the original slot to the buffer");
    for (let i = 1; i <= 30; i++) await sendPoke(i);
    assert.equal(f.ledger.snapshot().used, 30, "FIFO overflow released the first poke");
    assert.equal(f.pendingSlots(), 0);

    broken = true;
    await sendPoke(31);
    assert.equal(f.ledger.snapshot().used, 31);
    assert.equal(f.ledger.snapshot().pendingUnits, 1, "failed eviction remains on the ledger");
    broken = false;
    f.patrolAt(50);
    assert.equal(f.ledger.snapshot().pendingUnits, 0);
    assert.equal(f.ledger.snapshot().used, 30);
  } finally {
    broken = false;
    await handler.stop();
  }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: group overflow and final preparation release filtered, repeated and truncated original identities", async t => {
  const reads: string[] = [];
  const f = await fixture(t, {
    capacity: 100, pending: { policy: pendingPolicy },
    findIdentityKind(author) { reads.push(author); return author === ownerA ? "HUMAN" : "UNKNOWN"; },
  });
  const queue = createOnebotConversationQueue().openScope(f.reserveQueueSlot);
  function createItem(id: string, author = ownerA, content = "message") {
    const { identity, host } = f.prepare(message("group", author, id));
    const source = { identity, event: host };
    const row: ChannelTurnMessage = { externalMessageId: id, authorOpenId: author, content };
    return { at: 0, source, row };
  }
  const discarded: OnebotMessageSource[] = [];
  let finished: Promise<void> | undefined;
  const buffer = createGroupChatBuffer<ReturnType<typeof createItem>>({
    maxItems: 14,
    onDrop(item) {
      discarded.push(item.source);
      f.releasePending(item.source.identity, item.source.event, true);
    },
    onFlush(key, items) {
      const release = () => { for (const { source } of items) f.releasePending(source.identity, source.event, true); };
      finished = queue.enqueue(key, async () => {
        const input = { ...route.bindings[0]!, eventType: "GROUP_MESSAGE", externalConversationId: "g:" + group,
          bindingId: route.bindings[0]!.id, messages: items.map(item => item.row) };
        const prisma = Object.assign(getPrisma(), {
          character: { findUnique: async () => ({ id: input.characterId, status: "ACTIVE", memoryScopes: [{ id: "scope" }] }) },
          message: { findMany: async () => [{ externalMessageId: "db-seen" }] },
          conversation: { findFirst: async () => null },
        });
        const prepared = await prepareChannelTurn(prisma, input);
        assert.ok(prepared.ok);
        assert.deepEqual(prepared.messages.map(row => row.externalMessageId), ["m3","m4","m5","m6","m7","m8","m9","m10","m11"]);
        const result = await runPreparedOnebotTurn({
          runtime: f, ttl: capabilityTtlDisabled, originals: items.map(item => item.source),
          projected: new WeakMap(items.map(item => [item.row, item.source])),
        }, prepared.messages, input, async () => {
          assert.ok(getCurrentCapabilityTurn());
          assert.equal(f.pendingSlots(), 0);
          assert.equal(f.ledger.snapshot().used, 14 + 9 + 2, "payloads, bound identities, round and queue only");
          assert.equal(f.beginTurn([items.find(item => item.row === prepared.messages[0])!.source.identity]), null);
          return true;
        });
        assert.equal(result, true);
      }, release);
      return finished;
    },
  });
  const evicted = createItem("old");
  const first = createItem("m1");
  const second = createItem("m2");
  const duplicate = createItem("m6", ownerB);
  const empty = createItem("empty", ownerA, "");
  const rows = [evicted, first, empty, second, createItem("db-seen"),
    ...Array.from({ length: 8 }, (_, index) => createItem("m" + (index + 3), index === 0 ? ownerB : ownerA)),
    duplicate, createItem("m11")];
  // Retain 14 input rows, of which 12 have unique, nonempty IDs.
  for (const row of rows) buffer.push("lane", row, 1000);
  assert.deepEqual(discarded, [evicted.source]);
  assert.equal(f.pendingSlots(), 14);
  assert.equal(f.beginTurn([evicted.source.identity]), null);
  buffer.drain();
  await finished;
  assert.equal(reads.length, 9);
  assert.equal(reads.filter(author => author === ownerB).length, 1);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: original projection cannot claim another author's identity even when the ID agrees", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const { identity, host: event } = f.prepare();
  const original = { identity, event };
  const row = { externalMessageId: event.messageId, authorOpenId: ownerB, content: "spoof" };
  try {
    const result = await runPreparedOnebotTurn({ runtime: f, ttl: capabilityTtlDisabled, originals: [original], projected: new WeakMap([[row, original]]) },
      [row], { characterId: route.bindings[0]!.characterId, bindingId: route.bindings[0]!.id,
        eventType: "GROUP_MESSAGE", externalConversationId: "g:" + group },
      async () => assert.fail("mismatched author reached business"));
    assert.equal(result, null);
  } finally {
    f.releasePending(identity, event, true);
  }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: a repeated delivery cannot claim the same platform message while the original turn owns it", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const original = f.prepare(message("private", ownerA, "same-id"));
  const retry = f.prepare(message("private", ownerA, "same-id"));
  assert.deepEqual(f.deriveIdentityWithStatus(route, original.host), { status: "duplicate" });
  const control = f.begin(original);
  try {
    assert.equal(f.beginTurn([retry.identity]), null);
    await control.turn.run(async () => {
      assert.ok(await control.turn.bindIdentity(original.identity, original.host));
      assert.equal(f.beginTurn([retry.identity]), null);
    });
    assert.equal(f.beginTurn([original.identity]), null);
  } finally {
    f.releasePending(original.identity, original.host, true);
    f.releasePending(retry.identity, retry.host, true);
  }
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: private production queue keeps pending hosts across expiry, then releases on stop and exception", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  const entered = barrier();
  const release = barrier();
  let reads = 0;
  const prisma = getPrisma();
  Object.assign(prisma, {
    platformConnection: {
      update: async () => undefined,
      findUnique: async () => ({ metadata: { ownerQq: ownerA }, platformAccountKey: bot }),
    },
    characterChannelBinding: { findUnique: async () => {
      reads++;
      entered.release();
      await release.wait;
      throw new Error("fixture failure");
    } },
  });
  const handler = createOnebotMessageHandler(connectionRecord(route, ownerA), f);
  const first = message("private", ownerA, "p1"), second = message("private", ownerA, "p2");
  f.deliver(first);
  f.deliver(second);
  const running = assert.rejects(handler(first), /task failed/);
  await entered.wait;
  const waiting = assert.rejects(handler(second), /queue stopped/);
  f.advanceTo(100);
  assert.equal(f.pendingSlots(), 2);
  const closed = handler.stop();
  await waiting;
  assert.equal(f.pendingSlots(), 1, "the running handler still holds its original message");
  release.release();
  await running;
  await closed;
  assert.equal(reads, 1, "an abandoned private task cannot resume after the first task");
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: private roleplay replay returns before the daily turn and still releases the original", async t => {
  const f = await fixture(t, { pending: { policy: pendingPolicy } });
  Object.assign(getPrisma(), {
    platformConnection: {
      update: async () => undefined,
      findUnique: async () => ({ metadata: { ownerQq: ownerA }, platformAccountKey: bot }),
    },
    characterChannelBinding: { findUnique: async () => ({
      characterId: route.bindings[0]!.characterId, status: "ACTIVE",
      connection: { platform: route.platform }, character: { ownerId: "fixture", status: "ACTIVE" },
    }) },
    roleplayRoute: { findUnique: async () => null },
    roleplayMessage: {
      findMany: async () => [{ sessionId: "old", requestId: "request", content: "test" }],
      findFirst: async () => ({ id: "already-replied" }),
    },
    character: { findUnique: async () => assert.fail("roleplay replay reached daily preparation") },
  });
  const handler = createOnebotMessageHandler(connectionRecord(route, ownerA), f);
  const event = message("private");
  f.deliver(event);
  try {
    assert.deepEqual(await handler(event), { status: "duplicate" });
    assert.equal(f.pendingSlots(), 0);
    assert.equal(f.ledger.snapshot().used, 0);
  } finally {
    await handler.stop();
  }
});

const pendingGcPassed = "2B pending GC probe passed";
test("2B GC: orphan is reclaimed on the timer while a live expired host stays bindable", async t => {
  const collect = globalThis.gc;
  if (!collect) {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [
      "--expose-gc", "--import", "tsx", "--test", "--test-reporter=tap",
      "--test-name-pattern=2B GC", fileURLToPath(import.meta.url),
    ], { env });
    assert.doesNotMatch(stdout + stderr, /skipping running files/i);
    assert.ok(stdout.split(/\r?\n/).includes("# " + pendingGcPassed));
    t.diagnostic(pendingGcPassed);
    return;
  }
  let timer: (() => void) | undefined;
  const driver = onebotCapabilityResourceDrivers.delivery;
  const f = await fixture(t, { deliveryDriver: { inspect: driver.inspect, clear() { throw new Error("fixture delayed sender cleanup"); } }, pending: {
    policy: pendingPolicy,
    schedule(callback) {
      timer = callback;
      return { unref() {}, cancel() { if (timer === callback) timer = undefined; } };
    },
  } });
  function abandoned() {
    const item = f.prepare(message("private", ownerA, "abandoned"));
    return { host: new WeakRef(item.host), identity: item.identity };
  }
  const orphan = abandoned();
  const live = f.prepare(message("private", ownerA, "live"));
  f.advanceTo(10);
  timer!();
  assert.equal(f.pendingSlots(), 2);
  for (let iteration = 0; iteration < 6; iteration++) {
    await nextTick();
    collect();
  }
  assert.equal(orphan.host.deref(), undefined, "the scanner cannot keep an abandoned event alive");
  f.advanceTo(35);
  timer!();
  assert.equal(f.pendingSlots(), 1);
  assert.equal(f.beginTurn([orphan.identity]), null);
  const control = f.begin(live);
  assert.ok(await control.turn.run(() => control.turn.bindIdentity(live.identity, live.host)));
  f.releasePending(live.identity, live.host, true);
  assert.equal(f.ledger.snapshot().used, 0);

  const conversations = createOnebotConversationQueue();
  const queue = conversations.openScope(f.reserveQueueSlot);
  const waitingScope = conversations.openScope(f.reserveQueueSlot);
  const entered = barrier(), unblock = barrier();
  const active = queue.enqueue("lane", async () => {
    entered.release();
    await unblock.wait;
  });
  await entered.wait;
  function waitBehindActive() {
    const item = f.prepare(message("group", ownerA, "queued-orphan"));
    const batch = [item];
    const cancelled = assert.rejects(waitingScope.enqueue("lane", async () => {
      assert.fail(batch[0]!.host.messageId + " ran after stop");
    }, () => {
      for (const source of batch) f.releasePending(source.identity, source.host, true);
    }), /queue stopped/);
    return { host: new WeakRef(item.host), cancelled };
  }
  try {
    const waiting = waitBehindActive();
    await reach(waitingScope.close());
    await waiting.cancelled;
    for (let iteration = 0; iteration < 6; iteration++) {
      await nextTick();
      collect();
    }
    assert.equal(waiting.host.deref(), undefined, "a stopped queued batch must be collectible before its predecessor completes");
  } finally {
    unblock.release();
    await active;
    await queue.close();
  }
  assert.equal(f.ledger.snapshot().used, 0);
  function abandonSender() {
    const { base, scope } = scopedSender();
    const owner = f.beginCapabilityTurn(scope, [], base);
    assert.ok(owner);
    owner.end();
    return { weak: new WeakRef(base), owner };
  }
  const abandonedSender = abandonSender();
  assert.equal(f.ledger.snapshot().pendingUnits, 1);
  for (let iteration = 0; iteration < 6; iteration++) { await nextTick(); collect(); }
  assert.equal(abandonedSender.weak.deref(), undefined, "an ended turn and sender compensation must not hold its base sender");
  assert.equal(abandonedSender.owner.phase, "ended");
  f.patrolAt(100);
  assert.equal(f.ledger.snapshot().used, 0, "the sender descriptor settles after its weak host disappears");
  t.diagnostic(pendingGcPassed);
});

test("2B: prepared private identity remains bindable past TTL and failed group handoff releases once", async t => {
  let timer: (() => void) | undefined;
  const f = await fixture(t, { pending: {
    policy: pendingPolicy,
    schedule(callback) {
      timer = callback;
      return { unref() {}, cancel() { if (timer === callback) timer = undefined; } };
    },
  } });
  const { identity, host: event } = f.prepare(message("private"));
  const source = { identity, event };
  const row = { externalMessageId: event.messageId, authorOpenId: event.userId, content: "private" };
  f.advanceTo(200);
  timer!();
  assert.equal(f.pendingSlots(), 1);
  const result = await runPreparedOnebotTurn({ runtime: f, ttl: capabilityTtlDisabled, originals: [source], projected: new WeakMap([[row, source]]) },
    [row], { characterId: route.bindings[0]!.characterId, bindingId: route.bindings[0]!.id,
      eventType: "PRIVATE_MESSAGE", externalConversationId: "c:" + ownerA },
    async () => getCurrentCapabilityTurn() !== null);
  assert.equal(result, true);
  assert.equal(f.pendingSlots(), 0);
  assert.equal(f.ledger.snapshot().used, 1, "the original container still owns the payload");
  f.releasePending(identity, event, true);
  let drops = 0;
  const entry = f.prepare(message("group", ownerA, "failed-flush"));
  const buffer = createGroupChatBuffer({
    onFlush() { throw new Error("injected synchronous rejection"); },
    onDrop() { drops++; f.releasePending(entry.identity, entry.host, true); },
  });
  buffer.push("flush", { at: 0 }, 1000);
  buffer.drain();
  buffer.close();
  assert.equal(drops, 1);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: timer and dispatch preserve FIFO and only reclaim expired unreachable pending hosts", async t => {
  let timer: (() => void) | undefined;
  let schedules = 0;
  let failInstall = true;
  const unreachable = new Set<string>();
  const f = await fixture(t, { pending: {
    policy: { ...pendingPolicy, batchSize: 1 },
    weakHost(host) { return { deref: () => unreachable.has(host.messageId) ? undefined : host }; },
    schedule(callback) {
      if (failInstall) { failInstall = false; throw new Error("timer installation"); }
      schedules++;
      timer = callback;
      return { unref() {}, cancel() { if (timer === callback) timer = undefined; } };
    },
  } });
  const live = f.prepare(message("group", ownerA, "live"));
  assert.equal(schedules, 0);
  f.repairPendingScan();
  const firstTimer = timer;
  assert.ok(firstTimer);
  const candidate = f.prepare(message("group", ownerA, "gone"));
  unreachable.add(candidate.host.messageId);
  assert.equal(timer, firstTimer, "new dispatch must not postpone the original deadline");
  f.advanceTo(10);
  firstTimer();
  assert.equal(f.pendingSlots(), 2, "unreachable but not expired must survive");
  f.advanceTo(30);
  for (let index = 0; index < 2; index++) timer!();
  assert.equal(f.pendingSlots(), 1, "expired live head cannot starve the orphan");
  f.releasePending(live.identity, live.host, true);
  assert.equal(timer, undefined);
  assert.equal(f.ledger.snapshot().used, 0);
});

test("2B: explicit release keeps failed descriptors charged until compensation and rejects a late bind", async t => {
  let fails = true;
  const started = barrier(), allowRead = barrier();
  const f = await fixture(t, {
    pending: { policy: pendingPolicy }, read: async () => {
      started.release();
      await allowRead.wait;
      return configuration();
    },
    identityDriver: {
      inspect: onebotCapabilityResourceDrivers.identity.inspect,
      clear(location) {
        if (fails) throw new Error("identity cleanup fault");
        return onebotCapabilityResourceDrivers.identity.clear(location);
      },
    },
  });
  const entry = f.prepare(message("private"));
  const control = f.begin(entry);
  const running = control.turn.run(() => control.turn.bindIdentity(entry.identity, entry.host));
  await started.wait;
  control.end();
  allowRead.release();
  assert.equal(await running, null);
  f.releasePending(entry.identity, entry.host, true);
  assert.equal(f.ledger.snapshot().queued, 1);
  assert.equal(f.ledger.snapshot().used, 1);
  assert.equal(f.beginTurn([entry.identity]), null);
  fails = false;
  f.patrolAt(10);
  assert.equal(f.ledger.snapshot().used, 0);
});

for (const channel of ["group", "private"] as const) {
  test(`2A-01 ${channel}: the receiving connection owns a message without self_id`, async t => {
    const f = await fixture(t);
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

  test(`2A-01 ${channel}: two valid connections cannot claim each other's received host`, async t => {
    const connectionA = configuration(route);
    const connectionB = configuration(otherRoute, ownerB);
    const connections = new Map([[connectionA.id, connectionA], [connectionB.id, connectionB]]);
    const queriedConnections: string[] = [];
    let returnForeignRowForA = false;
    const f = await fixture(t, { findConnection(id) {
      queriedConnections.push(id);
      if (returnForeignRowForA && id === route.id) return connectionB;
      return connections.get(id) ?? null;
    } });
    const deliverB = mockIngress(t, otherRoute);
    const hostA = message(channel);
    const hostB = message(channel, ownerB, "101", group, otherRoute.accountQq);
    f.deliver(hostA);
    deliverB(hostB);
    assert.equal(f.deriveIdentity(otherRoute, hostA), null);
    const routeBWithAccountA = { ...otherRoute, accountQq: route.accountQq };
    // Match self_id in the proposed route to exercise receiving provenance independently.
    assert.equal(f.deriveIdentity(routeBWithAccountA, hostA), null, "a matching self_id cannot replace the receiving connection");
    deliverB(hostA);
    assert.equal(f.deriveIdentity(routeBWithAccountA, hostA), null, "a second callback cannot overwrite receiving provenance");

    const identityA = f.deriveIdentity(route, hostA);
    const identityB = f.deriveIdentity(otherRoute, hostB);
    assert.ok(identityA && identityB);
    const turnA = f.begin({ identity: identityA }).turn;
    const turnB = f.begin({ identity: identityB }).turn;
    await turnB.run(async () => {
      assert.equal(await turnB.bindIdentity(identityA, hostA), null);
      assert.equal(await turnB.bindIdentity(identityB, hostA), null);
      assert.deepEqual(queriedConnections, []);
      const boundB = await turnB.bindIdentity(identityB, hostB);
      assert.equal(boundB?.association.connectionId, otherRoute.id);
      assert.equal(boundB?.isOwner, true);
    });
    await turnA.run(async () => {
      returnForeignRowForA = true;
      assert.equal(await turnA.bindIdentity(identityA, hostA), null, "another valid connection row cannot grant authority");
      returnForeignRowForA = false;
      const boundA = await turnA.bindIdentity(identityA, hostA);
      assert.equal(boundA?.association.connectionId, route.id, "connection A must bind using its own row");
      assert.equal(boundA?.association.bindingId, route.bindings[0]!.id);
      assert.equal(boundA?.isOwner, true);
    });
    assert.deepEqual(queriedConnections, [otherRoute.id, route.id, route.id]);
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
      assert.equal(formerTurn.turn.evaluateEligibility(bound, "tts"), "identity_denied");
      assert.equal(formerTurn.turn.evaluateEligibility(bound, "image"), "switch_disabled");
      assert.equal(formerTurn.turn.evaluateEligibility(bound, "vision"), "eligible");
      assert.equal(formerTurn.turn.evaluateEligibility(bound, "asr"), "eligible");
    });
    await nextTurn.turn.run(async () => {
      const bound = await nextTurn.turn.bindIdentity(next.identity, next.host);
      assert.ok(bound);
      assert.equal(bound.isOwner, true);
      assert.equal(bound.association.authorKey, ownerB);
      assert.equal(nextTurn.turn.evaluateEligibility(bound, "tts"), "eligible");
      assert.equal(nextTurn.turn.evaluateEligibility(bound, "image"), "eligible");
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
      assert.equal(turn.evaluateEligibility(failed.identity as unknown as TurnIdentity, "tts"), "unbound_identity");
    });
  });

  test(`P2: ${channel} classification is read separately for each message author`, async t => {
    const queriedAuthors: string[] = [];
    const kinds = new Map<string, DatabaseFixture["kind"]>([
      [ownerA, "UNKNOWN"],
      ["10003", "HUMAN"],
    ]);
    const f = await fixture(t, {
      findIdentityKind(authorKey) {
        queriedAuthors.push(authorKey);
        return kinds.get(authorKey) ?? null;
      },
    });
    // Neither sender is the owner; only their own external-identity row may classify them.
    f.config.metadata.ownerQq = ownerB;
    const unknown = f.prepare(message(channel, ownerA));
    const human = f.prepare(message(channel, "10003", "101"));
    const unknownTurn = f.begin(unknown);
    const humanTurn = f.begin(human);

    await unknownTurn.turn.run(async () => {
      const bound = await unknownTurn.turn.bindIdentity(unknown.identity, unknown.host);
      assert.ok(bound);
      assert.deepEqual(
        [bound.association.authorKey, bound.kind, bound.kindConfirmed],
        [ownerA, "UNKNOWN", false],
      );
      assert.equal(unknownTurn.turn.evaluateEligibility(bound, "vision"), "identity_denied");
    });
    await humanTurn.turn.run(async () => {
      const bound = await humanTurn.turn.bindIdentity(human.identity, human.host);
      assert.ok(bound);
      assert.deepEqual(
        [bound.association.authorKey, bound.kind, bound.kindConfirmed],
        ["10003", "HUMAN", true],
      );
      assert.equal(humanTurn.turn.evaluateEligibility(bound, "vision"), "eligible");
    });

    assert.deepEqual(queriedAuthors, [ownerA, "10003"]);
  });

  test(`P2: ${channel} master capability switch disabled returns switch_disabled`, async t => {
    const f = await fixture(t);
    const modelConfig = f.config.characterBindings[0]!.character.modelConfig;
    modelConfig.imageEnabled = false;
    modelConfig.allowGroupImageGeneration = true;
    const entry = f.prepare(message(channel));
    const { turn } = f.begin(entry);

    await turn.run(async () => {
      const bound = await turn.bindIdentity(entry.identity, entry.host);
      assert.ok(bound);
      assert.equal(bound.isOwner, true);
      assert.equal(turn.evaluateEligibility(bound, "image"), "switch_disabled");
    });
  });
}

test("2A-01: the receiving connection ID alone cannot validate a forged role binding", async t => {
  const f = await fixture(t);
  const binding = route.bindings[0]!;
  const mismatches = [
    { field: "binding ID", route: { ...binding, id: otherRoute.bindings[0]!.id } },
    { field: "character ID", route: { ...binding, characterId: otherRoute.bindings[0]!.characterId } },
  ];
  for (const [index, mismatch] of mismatches.entries()) {
    const host = message("group", ownerA, String(index + 101));
    f.deliver(host);
    const identity = f.deriveIdentity({ ...route, bindings: [mismatch.route] }, host);
    assert.ok(identity);
    assert.equal(identity.association.connectionId, route.id);
    const { turn } = f.begin({ identity });
    await turn.run(async () => {
      assert.equal(await turn.bindIdentity(identity, host), null, `must reject a forged ${mismatch.field}`);
      assert.equal(turn.evaluateEligibility(identity as unknown as TurnIdentity, "tts"), "unbound_identity");
    });
  }
});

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
    assert.equal(turn.evaluateEligibility(entry.identity as unknown as TurnIdentity, "vision"), "unbound_identity");
    const bound = await turn.bindIdentity(entry.identity, host);
    assert.ok(bound && Object.isFrozen(bound));
    assert.deepEqual([bound.isOwner, bound.kind, bound.kindConfirmed], [false, "UNKNOWN", false]);
    assert.equal(turn.evaluateEligibility(bound, "vision"), "identity_denied");
    assert.equal(turn.evaluateEligibility({ ...bound, isOwner: true, kindConfirmed: true }, "tts"), "unbound_identity");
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
    defaultBinding.characterId = route.bindings[0]!.characterId;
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
    assert.equal(turn.evaluateEligibility(b, "tts"), "identity_denied");
    assert.equal(turn.evaluateEligibility(a, "tts"), "eligible");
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
  const nested = otherRuntime.beginTurn([identity], capabilityTtlDisabled);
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
    assert.equal(control.turn.evaluateEligibility(bound, "tts"), "inactive_turn");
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
    assert.equal(control.turn.evaluateEligibility(bound, "tts"), "inactive_turn");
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
      assert.equal(first.turn.evaluateEligibility(boundB, "tts"), "unbound_identity");
      late = fireLate.wait.then(() => {
        assert.equal(getCurrentCapabilityTurn(), null);
        assert.equal(first.turn.evaluateEligibility(boundA, "tts"), "inactive_turn");
        assert.equal(second.turn.evaluateEligibility(boundB, "tts"), "inactive_turn");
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
      assert.equal(second.turn.evaluateEligibility(boundA, "tts"), "unbound_identity");
      assert.equal(second.turn.evaluateEligibility(boundB, "tts"), "eligible");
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

const gcProbePassed = "2A-02 GC probe passed";

test("2A-02: an ended turn does not retain the host while a binding query is pending", async t => {
  const collect = globalThis.gc;
  if (!collect) {
    const env = { ...process.env };
    // An inherited test-runner context can cause the nested runner to skip the file and exit 0.
    delete env.NODE_TEST_CONTEXT;
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [
      "--expose-gc", "--import", "tsx", "--test", "--test-reporter=tap",
      "--test-name-pattern=2A-02", fileURLToPath(import.meta.url),
    ], { env });
    // Older Node versions print expected skips for other test names when filtering the file.
    assert.doesNotMatch(stdout + stderr, /skipping running files|#\s*SKIP\b(?![ \t]+test name does not match pattern)/i);
    assert.ok(stdout.split(/\r?\n/).includes(`# ${gcProbePassed}`), "GC child exited without confirming probe success");
    t.diagnostic(gcProbePassed);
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
  function assertReleased() {
    const { used, active, pendingUnits, completed } = f.ledger.snapshot();
    assert.equal(control.phase, "ended");
    assert.deepEqual({ used, active, pendingUnits, completed }, { used: 0, active: 0, pendingUnits: 0, completed: 2 });
  }
  try {
    await readStarted.wait;
    const { used, active, pendingUnits } = f.ledger.snapshot();
    assert.equal(control.phase, "running");
    assert.deepEqual({ used, active, pendingUnits }, { used: 2, active: 2, pendingUnits: 0 });
    control.end();
    assertReleased();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await nextTick();
      collect();
    }
    assert.equal(hostRef.deref(), undefined, "the pending DB read must not retain an uncharged host");
  } finally {
    read.release();
    assert.equal(await running, null, "late binding must not reopen the ended turn");
  }
  assertReleased();
  assert.equal(hostRef.deref(), undefined, "late lookup must not recover the original host");
  t.diagnostic(gcProbePassed);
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

// The process send gate is irreversible, so exercise it after other tests in this process.
test("sender 323: process closure wins even for never-bound text and outstanding split delivery", async t => {
  const f = await fixture(t);
  const { base, scope } = scopedSender();
  const plain = createReplySender(senderConfig, message("private"));
  const control = f.beginCapabilityTurn(scope, [], base);
  assert.ok(control);
  const requests = t.mock.method(globalThis, "fetch", async () => confirmedSend());
  const result = await control.turn.run(() => control.turn.replySender("first\nlate", {
    segments: ["first", "late"], onDelivery: async () => closeOnebotReplyPublication(),
  }));
  assert.deepEqual(result?.refused, { reason: "process_closed", submitted: 1, sent: 1 });
  assert.deepEqual(await base("ended and closed"), { refused: { reason: "process_closed" } });
  assert.deepEqual(await plain("unbound and closed"), { refused: { reason: "process_closed" } });
  assert.equal(requests.mock.callCount(), 1);
});
