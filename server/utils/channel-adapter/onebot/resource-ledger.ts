export type ResourceKind = "identity" | "grant" | "delivery" | "scan-slot" | "reservation" | "payload" | "queue-reaction";
declare const resourceKeyBrand: unique symbol;
export type ResourceKey = Readonly<{ [resourceKeyBrand]: true }>;
export type ResourceRequest = Readonly<
  { kind: "delivery"; key: object; units: number }
  | { kind: Exclude<ResourceKind, "delivery">; key: ResourceKey; units: number }
>;
export type ResourceHandle = Readonly<{ id: symbol }>;
export type ResourceOwner = symbol;
export type CleanupResult = "complete" | "transferred" | "pending" | "not-owner";
export type ResourceVisibility = "never-published" | "preparing" | "published" | "ended";

const issuedKeys = new WeakSet<object>();

/** Opaque identity with no host references. Weak tombstones can follow it after retirement. */
export function createResourceKey(): ResourceKey {
  const key = Object.freeze({}) as ResourceKey;
  issuedKeys.add(key);
  return key;
}

export type ResourceLocation = Readonly<{
  kind: ResourceKind;
  key: object;
  owner: ResourceOwner;
  handle: ResourceHandle;
  published: boolean;
}>;

export type ResourceDriver = {
  inspect(location: ResourceLocation): "owned" | "complete" | "absent" | "other-owner" | "unknown";
  clear(location: ResourceLocation): "attempted";
};

export type ResourceLimits = Readonly<{
  capacity: number;
  usageHigh: number;
  usageLow: number;
  cleanupHigh: number;
  cleanupLow: number;
  batchSize: number;
  retryMinMs: number;
  retryMaxMs: number;
}>;

export type ResourceLifecyclePolicy = ResourceLimits & Readonly<{ patrolMs: number; finalPassMs: number }>;

export function validateResourceLimits(limits: ResourceLimits): void {
  for (const value of [limits.capacity, limits.usageHigh, limits.cleanupHigh, limits.batchSize, limits.retryMinMs, limits.retryMaxMs]) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("invalid resource limits");
  }
  for (const value of [limits.usageLow, limits.cleanupLow]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("invalid resource low water mark");
  }
  if (limits.usageHigh > limits.capacity || limits.cleanupHigh > limits.capacity
    || limits.usageLow >= limits.usageHigh || limits.cleanupLow >= limits.cleanupHigh
    || limits.retryMinMs > limits.retryMaxMs) throw new RangeError("inconsistent resource limits");
}

type Record = {
  handle: ResourceHandle;
  kind: ResourceKind;
  locator: { weak: WeakRef<object> } | { opaque: ResourceKey };
  owner: ResourceOwner;
  units: number;
  phase: "reserved" | "preparing" | "active" | "ending";
  writing: boolean;
  published: boolean;
  unused: boolean;
  responsibility: "original" | "compensation";
  processing: boolean;
  endedAt?: number;
  dueAt: number;
  retryMs: number;
};

type KeyIndex = { live: WeakMap<object, Record>; published: WeakSet<object> };

/** Authority for bounded in-memory OneBot resources. Drivers are per kind and use only the precise location. */
export class ResourceLedger {
  private readonly records = new Map<ResourceHandle, Record>();
  private readonly ending = new Map<ResourceHandle, Record>();
  private readonly completed = new WeakMap<ResourceHandle, ResourceOwner>();
  private readonly completing = new WeakSet<ResourceHandle>();
  private readonly keys = new Map<ResourceKind, KeyIndex>();
  private readonly limits: ResourceLimits;
  private readonly compensation: Map<ResourceHandle, ResourceOwner>;
  private units = 0;
  private endingUnits = 0;
  private completedCount = 0;
  private admissions: "unready" | "open" | "draining" | "sealed" = "unready";
  private degraded = false;
  private wakeupFailed = false;
  private polling = false;
  private onChange: () => void = () => {};

  constructor(private readonly options: {
    limits: ResourceLimits;
    now: () => number;
    drivers: Readonly<Partial<{ [K in ResourceKind]: ResourceDriver }>>;
    compensationIndex?: Map<ResourceHandle, ResourceOwner>;
  }) {
    validateResourceLimits(options.limits);
    this.limits = { ...options.limits };
    this.compensation = options.compensationIndex ?? new Map();
  }

  observeWork(listener: () => void): void { this.onChange = listener; }

  markReady(): void {
    if (this.admissions === "unready") this.admissions = "open";
  }

  stopAdmission(): void {
    if (this.admissions !== "sealed") this.admissions = "draining";
  }

  seal(): void { this.admissions = "sealed"; }

  setWakeupFailure(failed: boolean): void {
    this.wakeupFailed = failed;
    this.updatePressure();
  }

  private updatePressure(): void {
    if (this.wakeupFailed || this.units >= this.limits.usageHigh || this.endingUnits >= this.limits.cleanupHigh) {
      this.degraded = true;
    } else if (this.units <= this.limits.usageLow && this.endingUnits <= this.limits.cleanupLow) {
      this.degraded = false;
    }
  }

  private keyIndex(kind: ResourceKind): KeyIndex {
    let index = this.keys.get(kind);
    if (!index) {
      index = { live: new WeakMap(), published: new WeakSet() };
      this.keys.set(kind, index);
    }
    return index;
  }

  inspect(kind: ResourceKind, key: object): ResourceVisibility {
    const index = this.keys.get(kind);
    const record = index?.live.get(key);
    if (record?.phase === "active") return "published";
    if (record?.phase === "ending") return "ended";
    if (record) return "preparing";
    if (index?.published.has(key)) return "ended";
    return "never-published";
  }

  reserve(owner: ResourceOwner, requests: readonly ResourceRequest[]): readonly ResourceHandle[] | null {
    if (this.admissions !== "open" || this.degraded || requests.length === 0) return null;
    if (requests.length > this.limits.capacity - this.units) return null;
    const seen = new Map<ResourceKind, Set<object>>();
    let requestedUnits = 0;
    for (const { kind, key, units } of requests) {
      if (!this.options.drivers[kind] || !Number.isSafeInteger(units) || units <= 0
        || (kind !== "delivery" && !issuedKeys.has(key))
        || units > this.limits.capacity - this.units - requestedUnits
        || this.inspect(kind, key) !== "never-published") return null;
      let keys = seen.get(kind);
      if (!keys) { keys = new Set(); seen.set(kind, keys); }
      if (keys.has(key)) return null;
      keys.add(key);
      requestedUnits += units;
    }

    const handles = requests.map((request) => {
      const { kind, key, units } = request;
      const handle = Object.freeze({ id: Symbol(kind) });
      const record: Record = {
        handle, kind, owner, units,
        locator: request.kind === "delivery" ? { weak: new WeakRef(request.key) } : { opaque: request.key },
        phase: "reserved", writing: false, published: false, unused: false, responsibility: "original",
        processing: false, dueAt: Number.NEGATIVE_INFINITY, retryMs: 0,
      };
      const index = this.keyIndex(kind);
      index.live.set(key, record);
      this.records.set(handle, record);
      return handle;
    });
    this.units += requestedUnits;
    this.updatePressure();
    return handles;
  }

  /** The synchronous write can throw after a partial publication. Its descriptors already exist. */
  publish(owner: ResourceOwner, handles: readonly ResourceHandle[], write: () => true): boolean {
    if (this.admissions === "sealed" || handles.length === 0 || new Set(handles).size !== handles.length) return false;
    const entries: Array<{ record: Record; key: object }> = [];
    for (const handle of handles) {
      const record = this.records.get(handle);
      if (!record || record.owner !== owner || record.phase !== "reserved") return false;
      const key = this.deref(record);
      if (key === undefined) return false;
      entries.push({ record, key });
    }
    for (const { record } of entries) {
      record.phase = "preparing";
      record.writing = true;
    }
    let committed = false;
    try {
      if (write() !== true || !this.canCommit(entries)) return false;
      for (const { record, key } of entries) {
        this.keyIndex(record.kind).published.add(key);
        record.published = true;
        record.phase = "active";
      }
      committed = true;
      return true;
    } finally {
      for (const { record } of entries) record.writing = false;
      if (!committed) this.finishEntries(entries.map(({ record }) => record));
    }
  }

  private canCommit(entries: readonly { record: Record }[]): boolean {
    return this.admissions !== "sealed" && entries.every(({ record }) => record.phase === "preparing");
  }

  end(owner: ResourceOwner, handle: ResourceHandle): CleanupResult {
    const record = this.records.get(handle);
    if (!record) return this.isCleanupComplete(owner, handle) ? "complete" : "not-owner";
    if (record.owner !== owner) return "not-owner";
    this.finishEntries([record]);
    if (this.isCleanupComplete(owner, handle)) return "complete";
    return record.responsibility === "compensation" ? "transferred" : "pending";
  }

  /** Read the terminal receipt for this exact owner and descriptor without advancing cleanup. */
  isCleanupComplete(owner: ResourceOwner, handle: ResourceHandle): boolean {
    return !this.completing.has(handle) && this.completed.get(handle) === owner;
  }

  endOwner(owner: ResourceOwner): void {
    this.finishEntries([...this.records.values()].filter((record) => record.owner === owner));
  }

  private finishEntries(entries: readonly Record[]): void {
    // Record the original owner's cleanup responsibility before consulting a fallible clock.
    for (const record of entries) {
      if (record.phase === "ending") continue;
      record.unused = record.phase === "reserved";
      record.phase = "ending";
      this.ending.set(record.handle, record);
      this.endingUnits += record.units;
    }
    this.updatePressure();
    try {
      const now = this.options.now();
      for (const record of entries) this.tryDue(record, now);
    } finally {
      this.onChange();
    }
  }

  private deref(record: Record): object | undefined {
    return "opaque" in record.locator ? record.locator.opaque : record.locator.weak.deref();
  }

  private isComplete(record: Record, state: ReturnType<ResourceDriver["inspect"]>): boolean {
    return state === "complete" || state === "other-owner"
      || (state === "absent" && !(record.kind === "delivery" && record.published));
  }

  private clearResource(record: Record): boolean {
    const key = this.deref(record);
    if (key === undefined) return true;
    const driver = this.options.drivers[record.kind]!;
    const location = { kind: record.kind, key, owner: record.owner, handle: record.handle, published: record.published };
    const state = driver.inspect(location);
    if (this.isComplete(record, state)) return true;
    if (state === "unknown") return false;
    try { driver.clear(location); } catch { /* The write may have completed before failing. */ }
    return this.isComplete(record, driver.inspect(location));
  }

  private complete(record: Record): void {
    const { handle, owner, kind, units } = record;
    const index = this.keyIndex(kind);
    const key = this.deref(record);
    const live = key !== undefined && index.live.get(key) === record;
    const compensationOwner = this.compensation.get(handle);
    const checkpoint = { used: this.units, pending: this.endingUnits, completed: this.completedCount, degraded: this.degraded };
    this.completing.add(handle);
    try {
      // Keep the authoritative record if the auxiliary index cannot be retired.
      try { this.compensation.delete(handle); } catch {
        if (this.compensation.has(handle)) throw new Error("resource compensation index still occupied");
      }
      if (live) index.live.delete(key!);
      this.records.delete(handle);
      this.ending.delete(handle);
      this.units -= units;
      this.endingUnits -= units;
      this.completedCount = Math.min(Number.MAX_SAFE_INTEGER, this.completedCount + 1);
      this.updatePressure();
      this.completed.set(handle, owner);
    } catch (error) {
      // A delete (or receipt write) may mutate before throwing. Restore all authoritative state
      // before tryDue hands the original descriptor back to the retry path.
      WeakMap.prototype.delete.call(this.completed, handle);
      Map.prototype.set.call(this.records, handle, record);
      Map.prototype.set.call(this.ending, handle, record);
      if (live) WeakMap.prototype.set.call(index.live, key!, record);
      if (compensationOwner !== undefined && !this.compensation.has(handle)) {
        try { this.compensation.set(handle, compensationOwner); } catch {
          if (this.compensation.get(handle) !== owner) record.responsibility = "original";
        }
      }
      this.units = checkpoint.used;
      this.endingUnits = checkpoint.pending;
      this.completedCount = checkpoint.completed;
      this.degraded = checkpoint.degraded;
      throw error;
    } finally {
      this.completing.delete(handle);
    }
  }

  private attachCompensation(record: Record): void {
    if (this.compensation.get(record.handle) !== record.owner) {
      this.compensation.set(record.handle, record.owner);
    }
    if (this.compensation.get(record.handle) === record.owner) record.responsibility = "compensation";
  }

  private tryAttach(record: Record): void {
    try { this.attachCompensation(record); } catch { /* The authoritative original retains responsibility. */ }
  }

  private tryDue(record: Record, now: number): void {
    if (this.ending.get(record.handle) !== record || record.processing || record.writing || record.dueAt > now) return;
    record.endedAt ??= now;
    record.processing = true;
    try {
      if (record.retryMs > 0) this.tryAttach(record);
      if (record.unused || this.clearResource(record)) {
        this.complete(record);
        return;
      }
    } catch { /* A single failure leaves its original descriptor discoverable. */ }
    finally { record.processing = false; }

    record.retryMs = record.retryMs === 0 ? this.limits.retryMinMs : Math.min(this.limits.retryMaxMs, record.retryMs * 2);
    record.dueAt = this.options.now() + record.retryMs;
    this.tryAttach(record);
  }

  /** Both wakeups rotate the same bounded index. A descriptor stays authoritative during cleanup. */
  poll(deadline = Number.POSITIVE_INFINITY): void {
    if (this.polling) return;
    this.polling = true;
    try {
      const budget = Math.min(this.limits.batchSize, this.ending.size);
      for (let n = 0; n < budget; n += 1) {
        const now = this.options.now();
        const record = this.ending.values().next().value;
        if (!record || now >= deadline) break;
        // Rotation is not settlement and must not strand a descriptor on a partial delete.
        Map.prototype.delete.call(this.ending, record.handle);
        this.ending.set(record.handle, record);
        this.tryDue(record, now);
      }
    } finally {
      this.polling = false;
      this.onChange();
    }
  }

  nextDue(): number | undefined {
    let due = Number.POSITIVE_INFINITY;
    for (const record of this.ending.values()) {
      if (!record.writing && !record.processing) due = Math.min(due, record.dueAt);
    }
    return due === Number.POSITIVE_INFINITY ? undefined : due;
  }

  snapshot() {
    let active = 0;
    let untransferred = 0;
    let queued = 0;
    let processing = 0;
    let oldest = Number.POSITIVE_INFINITY;
    let longestRetryMs = 0;
    for (const record of this.records.values()) {
      if (record.phase !== "ending") { active += 1; continue; }
      if (record.endedAt !== undefined) oldest = Math.min(oldest, record.endedAt);
      longestRetryMs = Math.max(longestRetryMs, record.retryMs);
      if (record.processing) processing += 1;
      else if (record.responsibility === "compensation") queued += 1;
      else untransferred += 1;
    }
    return {
      phase: this.admissions, used: this.units, pendingUnits: this.endingUnits,
      active, untransferred, queued, processing, completed: this.completedCount,
      degraded: this.degraded, wakeupFailed: this.wakeupFailed,
      oldestPendingMs: Number.isFinite(oldest) ? this.options.now() - oldest : 0,
      longestRetryMs, nextDue: this.nextDue(),
    };
  }
}
