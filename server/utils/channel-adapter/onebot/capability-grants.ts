import type { CapabilityTtl } from "../../capability-ttl";
import { createResourceKey, type ResourceDriver, type ResourceHandle, type ResourceLedger, type ResourceOwner } from "./resource-ledger";

const families = {
  "image.generate": "image", "vision.attachment": "vision", "vision.quoted": "vision",
  "vision.latest_generated": "vision", "vision.sticker_label": "vision", "asr.transcribe": "asr",
  "tts.synthesize": "tts",
} as const;
export type CapabilityFamily = typeof families[keyof typeof families];
type DirectCapability = keyof typeof families;
export type CapabilityName = DirectCapability | "vision.generated_self_check";
export type CapabilityTrigger = "explicit_command" | "legacy_natural_language" | "offer_confirmation"
  | "autonomous" | "conversation_understanding" | "derived";
const triggers: Readonly<Record<DirectCapability, readonly CapabilityTrigger[]>> = {
  "image.generate": ["explicit_command", "legacy_natural_language", "offer_confirmation", "autonomous"],
  "tts.synthesize": ["explicit_command", "legacy_natural_language", "autonomous"],
  "vision.attachment": ["conversation_understanding"],
  "vision.quoted": ["explicit_command", "conversation_understanding"],
  "vision.latest_generated": ["conversation_understanding"],
  "vision.sticker_label": ["autonomous"],
  "asr.transcribe": ["conversation_understanding"],
};

declare const grantBrand: unique symbol;
type Basis = "owner" | "group_member";
export type CapabilityGrant = Readonly<{
  [grantBrand]: true; allowed: true; capability: CapabilityName; trigger: CapabilityTrigger; basis: Basis;
}>;
type Denial = "ttl_unconfigured" | "turn_ended" | "turn_invalid" | "not_authorized" | "grant_invalid";
type DirectRequest<I> = Readonly<{ identity: I; capability: DirectCapability; trigger: Exclude<CapabilityTrigger, "derived">; addressedToSelf: boolean }>;
type Expected = Readonly<{ characterId: string; authorKey: string; capability: CapabilityName; sourceMessageId: string; trigger: CapabilityTrigger }>;
export type CapabilityGrantMethods<I> = Readonly<{
  authorize(input: DirectRequest<I>): CapabilityGrant | Readonly<{ allowed: false; reason: Denial }>;
  consume(candidate: unknown, expected: Expected): CapabilityGrant | null;
  deriveSelfCheck(parent: unknown): CapabilityGrant | null;
}>;

type Entry = Expected & {
  owner: ResourceOwner; basis: Basis; parent?: CapabilityGrant; issuedAt: number; expiresAt: number;
  active: boolean; consumed: boolean; selfCheck: boolean; timer?: ReturnType<typeof setTimeout>; handle?: ResourceHandle;
  selfCheckRollback?: { grant: CapabilityGrant; handle?: ResourceHandle };
};
type Index = { entries: Map<object, Entry>; keys: Set<object> };
type Location = { owner: ResourceOwner; index: WeakRef<Index>; grant: CapabilityGrant };
// The ledger retains only a minimal exact locator, never the active turn or its identity facts.
const locations = new WeakMap<object, Location>();
function indexesClear(index: Index, grant: CapabilityGrant): boolean {
  try { return !index.entries.has(grant) && !index.keys.has(grant); } catch { return false; }
}
function remove(index: Index, grant: CapabilityGrant): boolean {
  let confirmed = true;
  try { index.entries.delete(grant); } catch { confirmed = false; }
  try { index.keys.delete(grant); } catch { confirmed = false; }
  return confirmed && indexesClear(index, grant);
}
export const capabilityGrantResourceDriver: ResourceDriver = Object.freeze<ResourceDriver>({
  inspect({ key, owner }) {
    const locator = locations.get(key);
    if (!locator) return "complete";
    if (locator.owner !== owner) return "other-owner";
    return "owned";
  },
  clear({ key, owner }) {
    const locator = locations.get(key);
    if (!locator || locator.owner !== owner) return "attempted";
    const index = locator.index.deref();
    if (index && !remove(index, locator.grant)) return "attempted";
    locations.delete(key);
    return "attempted";
  },
});

function scheduleExpiry(index: WeakRef<Index>, grant: CapabilityGrant, entry: WeakRef<Entry>,
  owner: ResourceOwner, ledger: ResourceLedger, handle: ResourceHandle, clock: () => number,
  expiresAt: number, issuedAt: number, remaining: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => {
    const liveIndex = index.deref(), liveEntry = entry.deref();
    let now = Number.NaN;
    try { now = clock(); } catch { /* An unreadable clock cannot keep a grant alive. */ }
    if (liveIndex && liveEntry?.active && Number.isFinite(now) && now >= issuedAt && now < expiresAt) {
      liveEntry.timer = scheduleExpiry(index, grant, entry, owner, ledger, handle, clock, expiresAt, issuedAt, expiresAt - now);
      return;
    }
    if (liveEntry) {
      liveEntry.active = false;
      clearTimeout(liveEntry.timer);
    }
    if (liveIndex) remove(liveIndex, grant);
    try { ledger.end(owner, handle); } catch { /* The original descriptor remains with the ledger. */ }
  }, Math.min(2 ** 31 - 1, remaining));
  timer.unref();
  return timer;
}

type Principal = { characterId: string; authorKey: string; sourceMessageId: string; channel: string; isOwner: boolean };
export function createCapabilityGrants<I>(options: {
  ttl: CapabilityTtl; owner: ResourceOwner; turnId: string; characterId: string; ledger?: ResourceLedger;
  phase: () => "running" | "ended" | "invalid"; now: () => number;
  outsideTurn: <T>(work: () => T) => T;
  eligible: (identity: I, family: CapabilityFamily, capability: DirectCapability) => Principal | null;
}): CapabilityGrantMethods<I> & { revoke(): void } {
  const { ttl, owner, ledger, phase } = options;
  const index: Index = { entries: new Map(), keys: new Set() };
  const weakIndex = new WeakRef(index);
  let highWater = -1;
  const deny = (reason: Denial) => ({ allowed: false as const, reason });
  const diagnostic = (event: string) => {
    try { console.warn("[capability]", event, options.turnId); } catch { /* Diagnostics cannot change the decision. */ }
  };
  function readNow(): number | null {
    try {
      const now = options.now();
      if (!Number.isFinite(now) || now < 0 || now < highWater) return null;
      highWater = now;
      return now;
    } catch { return null; }
  }
  function prepare(facts: Expected & { basis: Basis; parent?: CapabilityGrant }, now: number, duration: number) {
    const expiresAt = now + duration;
    if (!Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > Number.MAX_SAFE_INTEGER) return null;
    const { capability, trigger, basis } = facts;
    const grant = Object.freeze({ allowed: true, capability, trigger, basis }) as CapabilityGrant;
    const entry: Entry = { ...facts, owner, issuedAt: now, expiresAt, active: false, consumed: false, selfCheck: false };
    return { grant, entry };
  }
  function retire(grant: CapabilityGrant, entry: Entry): boolean {
    entry.active = false;
    clearTimeout(entry.timer);
    const clean = remove(index, grant);
    if (!entry.handle) return clean;
    try {
      const completed = ledger?.end(owner, entry.handle) === "complete";
      return clean && completed;
    } catch { diagnostic("grant_cleanup_pending"); return false; }
  }
  function publish({ grant, entry }: { grant: CapabilityGrant; entry: Entry }): boolean {
    if (!ledger) return false;
    const key = createResourceKey();
    const handles = ledger.reserve(owner, [{ key, kind: "grant", units: 1 }]);
    if (!handles) return false;
    const handle = handles[0]!;
    entry.handle = handle;
    if (!ledger.publish(owner, handles, () => {
      locations.set(key, { owner, index: weakIndex, grant });
      index.entries.set(grant, entry);
      index.keys.add(grant);
      // Do not let the timer inherit the AsyncLocalStorage turn via Node's async resource.
      entry.timer = options.outsideTurn(() => scheduleExpiry(weakIndex, grant, new WeakRef(entry), owner, ledger, handle, options.now,
        entry.expiresAt, entry.issuedAt, entry.expiresAt - entry.issuedAt));
      return true;
    }) || phase() !== "running") return false;
    entry.active = true;
    return true;
  }
  function find(candidate: unknown) {
    if (!candidate || typeof candidate !== "object") return;
    const entry = index.entries.get(candidate);
    if (entry?.active && entry.owner === owner && index.keys.has(candidate)) return entry;
  }
  function selfCheckBlocked(entry: Entry): boolean {
    if (!entry.selfCheck) return false;
    const rollback = entry.selfCheckRollback;
    if (!rollback || (rollback.handle && ledger?.isCleanupComplete(owner, rollback.handle) !== true)
      || !indexesClear(index, rollback.grant)) return true;
    // Observe the completed receipt only; repeated derivation never drives or releases cleanup.
    entry.selfCheckRollback = undefined;
    entry.selfCheck = false;
    return false;
  }
  function validAt(entry: Entry, now: number | null) {
    return now !== null && now >= entry.issuedAt && now < entry.expiresAt;
  }
  return {
    authorize(input) {
      if (ttl.state === "disabled") return deny("ttl_unconfigured");
      const current = phase();
      if (current !== "running") return deny(current === "ended" ? "turn_ended" : "turn_invalid");
      let prepared: ReturnType<typeof prepare> = null;
      try {
        const { identity, capability, trigger, addressedToSelf } = input;
        if (!Object.hasOwn(families, capability) || !triggers[capability].includes(trigger)) return deny("not_authorized");
        const principal = options.eligible(identity, families[capability], capability);
        if (!principal || principal.characterId !== options.characterId || !principal.authorKey || !principal.sourceMessageId
          || (principal.channel === "qq-group" && trigger !== "autonomous" && trigger !== "conversation_understanding" && addressedToSelf !== true)) return deny("not_authorized");
        const now = readNow();
        if (now === null) return deny("grant_invalid");
        const { characterId, authorKey, sourceMessageId, isOwner } = principal;
        prepared = prepare({ characterId, authorKey, sourceMessageId, capability, trigger, basis: isOwner ? "owner" : "group_member" }, now, ttl.grantMs);
        if (prepared && publish(prepared)) return prepared.grant;
      } catch { /* A partial entry must never become usable. */ }
      if (prepared) retire(prepared.grant, prepared.entry);
      return deny("grant_invalid");
    },
    consume(candidate, expected) {
      if (ttl.state === "disabled") return null;
      try {
        const entry = find(candidate);
        if (!entry || phase() !== "running") return null;
        const { characterId, authorKey, capability, sourceMessageId, trigger } = expected;
        if (entry.characterId !== characterId || entry.authorKey !== authorKey || entry.capability !== capability
          || !sourceMessageId || entry.sourceMessageId !== sourceMessageId || !trigger || entry.trigger !== trigger) return null;
        if (!validAt(entry, readNow()) || phase() !== "running" || !entry.active || entry.consumed) return null;
        entry.consumed = true;
        return candidate as CapabilityGrant;
      } catch { return null; }
    },
    deriveSelfCheck(parent) {
      if (ttl.state === "disabled") return null;
      // A: read only. The parent's consumed flag deliberately does not participate.
      let entry: Entry | undefined;
      let child: ReturnType<typeof prepare> = null;
      try {
        entry = find(parent);
        if (!entry || phase() !== "running" || entry.capability !== "image.generate" || selfCheckBlocked(entry)) return null;
        const now = readNow();
        if (now === null || !validAt(entry, now) || phase() !== "running" || !entry.active || entry.selfCheck) return null;
        // B: prepare a new expiry and frozen shell before any write.
        const { characterId, authorKey, sourceMessageId, basis } = entry;
        child = prepare({ characterId, authorKey, sourceMessageId, basis, parent: parent as CapabilityGrant,
          capability: "vision.generated_self_check", trigger: "derived" }, now, ttl.selfCheckMs);
        if (!child) return null;
        // C: mark parent. D: publish both indexes. E: expose the child only after commit.
        entry.selfCheck = true;
        if (publish(child)) return child.grant;
      } catch { /* Rollback below remains fail closed. */ }
      if (child && entry) {
        if (retire(child.grant, child.entry)) entry.selfCheck = false;
        else entry.selfCheckRollback = { grant: child.grant, handle: child.entry.handle };
        diagnostic(entry.selfCheck ? "self_check_rollback_unconfirmed" : "self_check_rolled_back");
      }
      return null;
    },
    revoke() {
      for (const [grant, entry] of index.entries) retire(grant as CapabilityGrant, entry);
    },
  };
}
