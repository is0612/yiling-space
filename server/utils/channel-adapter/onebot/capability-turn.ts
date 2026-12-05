import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { IdentityKind } from "../../../../shared/types/identities";
import { readOnebotMessageAssociation, type OnebotResolvedEvent } from "./client";
import {
  readBindingFacts, readMessageAssociation, sameMessageScope,
  type CapabilityIdentity, type MessageAssociation, type OnebotCapabilityRoute,
} from "./capability-identity";
import { createResourceKey, type ResourceDriver, type ResourceHandle, type ResourceLedger, type ResourceOwner } from "./resource-ledger";
import { createPendingIdentityScan, type PendingIdentityPolicy } from "./pending-identity-scan";

declare const boundIdentityBrand: unique symbol;
export type TurnIdentity = Readonly<{
  [boundIdentityBrand]: true;
  association: MessageAssociation;
  isOwner: boolean;
  kind: IdentityKind;
  kindConfirmed: boolean;
}>;

type Phase = "created" | "running" | "ended";
type CapabilityFamily = "image" | "vision" | "asr" | "tts";
type Eligibility = "eligible" | "inactive_turn" | "unbound_identity" | "identity_denied" | "switch_disabled";

export type CapabilityTurn = Readonly<{
  turnId: string;
  characterId: string;
  run<T>(work: () => T | Promise<T>): Promise<T>;
  bindIdentity(identity: CapabilityIdentity, host: OnebotResolvedEvent): Promise<TurnIdentity | null>;
  /** Stage 2A checks identity and switches. This result carries no execution authority. */
  authorize(identity: TurnIdentity, family: CapabilityFamily): Eligibility;
}>;

type Registration = {
  host: Pick<WeakRef<OnebotResolvedEvent>, "deref">;
  assigned: boolean;
  pending?: PendingRegistration;
};
type IdentityAdmission = { status: "registered"; identity: CapabilityIdentity }
  | { status: "unverified" | "duplicate" | "resource_rejected" };
type PendingRegistration = {
  owner: ResourceOwner;
  identity: ResourceHandle;
  scanSlot: ResourceHandle;
  payload: ResourceHandle;
  phase: "preparing" | "pending" | "bound" | "ending";
};
type Participant = { registration: Registration; binding: boolean; bound: boolean };
type TurnState = {
  turn: CapabilityTurn;
  phase: Phase;
  switches?: PermissionSwitches;
};

const turnContext = new AsyncLocalStorage<TurnState>();
const registeredHosts = new WeakSet<OnebotResolvedEvent>();
const ownedResources = new WeakMap<object, {
  owner: ResourceOwner;
  identity?: WeakRef<CapabilityIdentity>;
  registrations?: WeakRef<WeakMap<CapabilityIdentity, Registration>>;
  clear?: () => void;
}>();

const capabilityResourceDriver: ResourceDriver = Object.freeze<ResourceDriver>({
  inspect({ key, owner }) {
    const resource = ownedResources.get(key);
    if (!resource) return "complete";
    return resource.owner === owner ? "owned" : "other-owner";
  },
  clear({ key, owner }) {
    const resource = ownedResources.get(key);
    if (resource?.owner === owner) {
      resource.clear?.();
      const identity = resource.identity?.deref();
      if (identity) resource.registrations?.deref()?.delete(identity);
      ownedResources.delete(key);
    }
    return "attempted";
  },
});

/** Install with the other drivers on the process ledger, sharing its capacity and patrol. */
export const onebotCapabilityResourceDrivers = Object.freeze({
  identity: capabilityResourceDriver, reservation: capabilityResourceDriver,
  "scan-slot": capabilityResourceDriver, payload: capabilityResourceDriver, "queue-reaction": capabilityResourceDriver,
});

function settleResource(ledger: ResourceLedger, owner: ResourceOwner, handle: ResourceHandle) {
  try { ledger.end(owner, handle); } catch { /* end records ending ownership before a fallible cleanup. */ }
}

function reserveStandaloneResource(ledger: ResourceLedger, kind: "payload" | "queue-reaction"): (() => void) | null {
  const owner = Symbol(kind);
  const key = createResourceKey();
  const handles = ledger.reserve(owner, [{ kind, key, units: 1 }]);
  if (!handles) return null;
  const release = () => settleResource(ledger, owner, handles[0]!);
  let published = false;
  try {
    published = ledger.publish(owner, handles, () => {
      ownedResources.set(key, { owner });
      return true;
    });
    return published ? release : null;
  } finally {
    if (!published) release();
  }
}

/** Poke notices occupy a payload slot and carry no capability identity. */
export function reserveOnebotPokePayload(ledger: ResourceLedger): (() => void) | null {
  return reserveStandaloneResource(ledger, "payload");
}

export function getCurrentCapabilityTurn(): CapabilityTurn | null {
  const state = turnContext.getStore();
  return state?.phase === "running" ? state.turn : null;
}

const switchKeys = {
  image: ["imageEnabled", "allowGroupImageGeneration"],
  vision: ["imageUnderstanding", "allowGroupVision"],
  asr: ["voiceTranscribe", "allowGroupAsr"],
  tts: ["voiceEnabled", null],
} as const;

type PermissionSwitches = Readonly<Record<CapabilityFamily, Readonly<{ master: boolean; nonOwner: boolean }>>>;

function snapshotSwitches(config: Record<string, unknown>): PermissionSwitches {
  const read = (family: CapabilityFamily) => {
    const [master, nonOwner] = switchKeys[family];
    return Object.freeze({ master: config[master] === true, nonOwner: nonOwner !== null && config[nonOwner] === true });
  };
  return Object.freeze({ image: read("image"), vision: read("vision"), asr: read("asr"), tts: read("tts") });
}

/** Server-side composition boundary for the shared ledger. Bindings always use the OneBot Prisma reader. */
export function createOnebotCapabilityRuntime(ledger: ResourceLedger, pendingOptions?: {
  policy: PendingIdentityPolicy;
  now: () => number;
  schedule?: Parameters<typeof createPendingIdentityScan>[1]["schedule"];
  weakHost?: (host: OnebotResolvedEvent) => Pick<WeakRef<OnebotResolvedEvent>, "deref">;
}) {
  const registrations = new WeakMap<CapabilityIdentity, Registration>();
  const weakRegistrations = new WeakRef(registrations);
  const hosts = new WeakMap<OnebotResolvedEvent, CapabilityIdentity>();
  const pendingRecords = new WeakMap<CapabilityIdentity, PendingRegistration>();
  const runningSources = new Set<string>();
  const scan = pendingOptions && createPendingIdentityScan(pendingOptions.policy, pendingOptions);

  function settle(owner: ResourceOwner, ...handles: ResourceHandle[]) {
    for (const handle of handles) settleResource(ledger, owner, handle);
  }

  function finishPending(record: PendingRegistration, releasePayload: boolean) {
    if (record.phase === "pending") record.phase = "ending";
    if (record.phase === "ending") settle(record.owner, record.identity, record.scanSlot);
    if (releasePayload) settle(record.owner, record.payload);
  }

  function publishPending(identity: CapabilityIdentity, registration: Registration): boolean {
    if (!scan || !pendingOptions) return false;
    const expiresAt = pendingOptions.now() + pendingOptions.policy.ttlMs;
    if (!Number.isFinite(expiresAt)) return false;
    const owner = Symbol("onebot pending message");
    const identityKey = createResourceKey(), slotKey = createResourceKey(), payloadKey = createResourceKey();
    const handles = ledger.reserve(owner, [
      { kind: "identity", key: identityKey, units: 1 },
      { kind: "scan-slot", key: slotKey, units: 1 },
      { kind: "payload", key: payloadKey, units: 1 },
    ]);
    if (!handles) return false;
    const record: PendingRegistration = {
      owner, identity: handles[0]!, scanSlot: handles[1]!, payload: handles[2]!, phase: "preparing",
    };
    const ref = new WeakRef(identity);
    try {
      const published = ledger.publish(owner, handles, () => {
        ownedResources.set(identityKey, { owner, identity: ref, registrations: weakRegistrations });
        ownedResources.set(slotKey, { owner, clear: () => scan.remove(slotKey) });
        ownedResources.set(payloadKey, { owner, clear: () => {
          const key = ref.deref();
          if (key) pendingRecords.delete(key);
        } });
        registrations.set(identity, registration);
        pendingRecords.set(identity, record);
        registration.pending = record;
        scan.add(slotKey, {
          expiresAt, hostReachable: () => registration.host.deref() !== undefined,
          pending: () => record.phase === "pending", reclaim: () => finishPending(record, true),
        });
        return true;
      });
      if (!published) return false;
      record.phase = "pending";
      scan.scan();
      return true;
    } finally {
      if (record.phase === "preparing") settle(owner, ...handles);
    }
  }

  function deriveIdentityWithStatus(
    connection: OnebotCapabilityRoute,
    host: OnebotResolvedEvent,
    entrySnapshot: CapabilityIdentity["entrySnapshot"] = {},
  ): IdentityAdmission {
    const association = readMessageAssociation(connection, host);
    if (!association) return { status: "unverified" };
    if (registeredHosts.has(host)) return { status: "duplicate" };
    const { isOwner, kind } = entrySnapshot;
    const identity = Object.freeze({ association, entrySnapshot: Object.freeze({ isOwner, kind }) }) as CapabilityIdentity;
    const registration = { host: pendingOptions?.weakHost?.(host) ?? new WeakRef(host), assigned: false };
    if (pendingOptions) {
      if (!publishPending(identity, registration)) return { status: "resource_rejected" };
      hosts.set(host, identity);
    } else {
      registrations.set(identity, registration);
    }
    registeredHosts.add(host);
    return { status: "registered", identity };
  }

  function deriveIdentity(...args: Parameters<typeof deriveIdentityWithStatus>): CapabilityIdentity | null {
    const admission = deriveIdentityWithStatus(...args);
    return admission.status === "registered" ? admission.identity : null;
  }

  function beginTurn(identities: readonly CapabilityIdentity[]) {
    const scope = identities[0]?.association;
    if (!scope) return null;
    const sources = new Set<string>();
    const claimKeys = new Set<string>();
    const participants = new Map<CapabilityIdentity, Participant>();
    for (const identity of identities) {
      const registration = registrations.get(identity);
      if (!registration || registration.assigned || (pendingOptions && registration.pending?.phase !== "pending")
        || !sameMessageScope(identity.association, scope)
        || sources.has(identity.association.sourceMessageId)) return null;
      sources.add(identity.association.sourceMessageId);
      const claim = JSON.stringify([scope.connectionId, scope.bindingId, scope.conversationKey, identity.association.sourceMessageId]);
      if (runningSources.has(claim)) return null;
      claimKeys.add(claim);
      participants.set(identity, { registration, binding: false, bound: false });
    }

    const turnId = randomUUID();
    const owner = Symbol(turnId);
    const turnKey = createResourceKey();
    const identityKeys = pendingOptions ? [] : identities.map(() => createResourceKey());
    const handles = ledger.reserve(owner, [
      { kind: "reservation", key: turnKey, units: 1 },
      ...identityKeys.map(key => ({ kind: "identity" as const, key, units: 1 })),
    ]);
    if (!handles) return null;

    let boundFacts = new WeakMap<TurnIdentity, Pick<TurnIdentity, "isOwner" | "kind" | "kindConfirmed">>();
    const turn: CapabilityTurn = Object.freeze({
      turnId, characterId: scope.characterId, run, bindIdentity, authorize,
    });
    const state: TurnState = { turn, phase: "created" };
    const control = Object.freeze({ turn, get phase() { return state.phase; }, end });
    const isCurrent = () => state.phase === "running" && turnContext.getStore() === state;
    let claimed = false;

    function end(): void {
      if (state.phase === "ended") return;
      state.phase = "ended";
      state.switches = undefined;
      if (claimed) for (const key of claimKeys) runningSources.delete(key);
      for (const { registration, bound } of participants.values()) {
        const record = registration.pending;
        if (bound && record?.phase === "bound") {
          record.phase = "ending";
          settle(record.owner, record.identity, record.scanSlot);
        }
      }
      participants.clear();
      boundFacts = new WeakMap();
      ledger.endOwner(owner);
    }

    async function run<T>(work: () => T | Promise<T>): Promise<T> {
      if (state.phase !== "created") throw new Error("capability turn can only run once");
      if (getCurrentCapabilityTurn()) {
        end();
        throw new Error("nested capability turn");
      }
      state.phase = "running";
      try {
        return await turnContext.run(state, work);
      } finally {
        end();
      }
    }

    function bindIdentity(identity: CapabilityIdentity, host: OnebotResolvedEvent): Promise<TurnIdentity | null> {
      const participant = participants.get(identity);
      if (!isCurrent() || !participant || participant.binding || participant.bound
        || participant.registration.host.deref() !== host || !readOnebotMessageAssociation(host)
        || (pendingOptions && participant.registration.pending?.phase !== "pending")) return Promise.resolve(null);
      participant.binding = true;
      return finishBinding(identity, participant);
    }

    // Only the weak locator crosses the database wait, so closure and ledger release agree about the host.
    async function finishBinding(identity: CapabilityIdentity, participant: Participant): Promise<TurnIdentity | null> {
      try {
        let facts;
        try { facts = await readBindingFacts(identity.association); } catch { return null; }
        if (!facts || !isCurrent()
          || (pendingOptions && participant.registration.pending?.phase !== "pending")) return null;
        const host = participant.registration.host.deref();
        if (!host || !readOnebotMessageAssociation(host)) return null;
        // A new bind refreshes its principal. The first verified bind fixes the switches for the whole turn.
        state.switches ??= snapshotSwitches(facts.modelConfig);
        const bound = Object.freeze({ association: identity.association, ...facts.principal }) as TurnIdentity;
        boundFacts.set(bound, facts.principal);
        participant.bound = true;
        const record = participant.registration.pending;
        if (record) {
          record.phase = "bound";
          settle(record.owner, record.scanSlot);
        }
        return bound;
      } finally {
        participant.binding = false;
      }
    }

    function authorize(identity: TurnIdentity, family: CapabilityFamily): Eligibility {
      if (!isCurrent()) return "inactive_turn";
      const principal = boundFacts.get(identity);
      if (!principal || !state.switches) return "unbound_identity";
      if (principal.kind === "AI" || (!principal.isOwner && (!principal.kindConfirmed || family === "tts"))) {
        return "identity_denied";
      }
      if (!Object.hasOwn(switchKeys, family)) return "switch_disabled";
      const switches = state.switches[family];
      return switches.master && (principal.isOwner || switches.nonOwner) ? "eligible" : "switch_disabled";
    }

    let published = false;
    try {
      published = ledger.publish(owner, handles, () => {
        ownedResources.set(turnKey, { owner });
        let index = 0;
        for (const [identity, { registration }] of participants) {
          if (!pendingOptions) {
            ownedResources.set(identityKeys[index++]!, { owner, identity: new WeakRef(identity), registrations: weakRegistrations });
          }
          registration.assigned = true;
        }
        for (const key of claimKeys) runningSources.add(key);
        claimed = true;
        return true;
      });
      return published ? control : null;
    } finally {
      if (!published) end();
    }
  }

  function releasePending(identity: CapabilityIdentity, host: OnebotResolvedEvent, releasePayload = false): void {
    if (hosts.get(host) !== identity) return;
    const record = pendingRecords.get(identity);
    if (record) finishPending(record, releasePayload);
  }

  return Object.freeze({
    deriveIdentity, deriveIdentityWithStatus, beginTurn, releasePending,
    reserveQueueSlot: () => reserveStandaloneResource(ledger, "queue-reaction"),
    reservePokePayload: () => reserveOnebotPokePayload(ledger),
    repairPendingScan: () => scan?.repair(),
    pendingSlots: () => scan?.size() ?? 0,
  });
}

export type OnebotCapabilityRuntime = ReturnType<typeof createOnebotCapabilityRuntime>;
