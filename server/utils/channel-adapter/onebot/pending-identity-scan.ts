export type PendingIdentityPolicy = Readonly<{ ttlMs: number; batchSize: number; intervalMs: number }>;

type ScanSlot = { expiresAt: number; hostReachable(): boolean; pending(): boolean; reclaim(): void };
type ScanTimer = { cancel(): void; unref(): void };

export function readPendingIdentityPolicy(raw: string | undefined): PendingIdentityPolicy | undefined {
  if (!raw?.trim()) return;
  const policy: PendingIdentityPolicy = JSON.parse(raw);
  if (!policy || ![policy.ttlMs, policy.batchSize, policy.intervalMs].every(value =>
    Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647)) {
    throw new RangeError("invalid OneBot pending identity scan policy");
  }
  return policy;
}

export function createPendingIdentityScan(policy: PendingIdentityPolicy, runtime: {
  now: () => number;
  schedule?: (work: () => void, delay: number) => ScanTimer;
}) {
  const slots = new Map<object, ScanSlot>();
  let running = false;
  let timer: { token: symbol; handle: ScanTimer } | undefined;
  const schedule = runtime.schedule ?? ((work, delay) => {
    const handle = setTimeout(work, delay);
    return { cancel: () => clearTimeout(handle), unref: () => handle.unref() };
  });

  function repair(): void {
    if (!slots.size) {
      const old = timer;
      timer = undefined;
      old?.handle.cancel();
      return;
    }
    if (timer) return;
    const token = Symbol("pending identity scan");
    const handle = schedule(() => {
      if (timer?.token !== token) return;
      timer = undefined;
      scan();
    }, policy.intervalMs);
    try { handle.unref(); } catch (error) { handle.cancel(); throw error; }
    timer = { token, handle };
  }

  function scan(): void {
    if (running) return;
    running = true;
    try {
      const budget = Math.min(slots.size, policy.batchSize);
      for (let count = 0; count < budget; count++) {
        const next = slots.entries().next().value;
        if (!next) break;
        const [key, slot] = next;
        slots.delete(key);
        slots.set(key, slot);
        try {
          if (slot.pending() && slot.expiresAt <= runtime.now() && !slot.hostReachable()) slot.reclaim();
        } catch { /* The same charged slot stays discoverable for the next scan or cleanup patrol. */ }
      }
    } finally {
      running = false;
      repairBestEffort();
    }
  }

  function repairBestEffort() {
    try { repair(); } catch { /* The already registered process patrol repairs the wakeup. */ }
  }

  return {
    add(key: object, slot: ScanSlot) { slots.set(key, slot); },
    remove(key: object) { slots.delete(key); repairBestEffort(); },
    scan,
    repair,
    size: () => slots.size,
  };
}
