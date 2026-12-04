import { ResourceLedger, type ResourceLifecyclePolicy, validateResourceLimits } from "./resource-ledger";
import { onebotBackoffMs, waitOnebot } from "./supervise";

type Timer = { unref(): unknown; cancel(): void };
export type ResourceTimers = {
  wake(callback: () => void, ms: number): Timer;
  patrol(callback: () => void, ms: number): Timer;
};

const nodeTimers: ResourceTimers = {
  wake(callback, ms) {
    const handle = setTimeout(callback, ms);
    return { unref: () => handle.unref(), cancel: () => clearTimeout(handle) };
  },
  patrol(callback, ms) {
    const handle = setInterval(callback, ms);
    return { unref: () => handle.unref(), cancel: () => clearInterval(handle) };
  },
};

const maxTimerMs = 2 ** 31 - 1;

function isTimerDuration(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= maxTimerMs;
}

export function readResourceLifecyclePolicy(raw: string | undefined): ResourceLifecyclePolicy | undefined {
  if (raw === undefined) return undefined;
  const policy: ResourceLifecyclePolicy = JSON.parse(raw);
  if (!policy || typeof policy !== "object") throw new RangeError("invalid resource lifecycle policy");
  validateResourceLimits(policy);
  if (!isTimerDuration(policy.patrolMs) || !isTimerDuration(policy.finalPassMs)) {
    throw new RangeError("invalid resource lifecycle duration");
  }
  return policy;
}

type Wake = { token: symbol; timer: Timer; due: number };

export class ResourceCleanupScheduler {
  private readonly timers: ResourceTimers;
  private readonly wait: typeof waitOnebot;
  private readonly now: () => number;
  private readonly repairPending: () => void;
  private phase: "unready" | "starting" | "ready" | "draining" | "finished" = "unready";
  private patrol?: { token: symbol; timer: Timer };
  private uncancelledPatrol?: Timer;
  private wake?: Wake;
  private uncancelledWake?: Wake;
  private wakeFailed = false;
  private patrolFailed = false;
  private lastPatrolAt: number | null = null;
  private adjustingWake = false;

  constructor(readonly ledger: ResourceLedger, private readonly policy: Pick<ResourceLifecyclePolicy, "patrolMs" | "finalPassMs">, runtime: {
    timers?: ResourceTimers;
    wait?: typeof waitOnebot;
    now?: () => number;
    repairPending?: () => void;
  } = {}) {
    if (!isTimerDuration(policy.patrolMs) || !isTimerDuration(policy.finalPassMs)) {
      throw new RangeError("invalid resource lifecycle duration");
    }
    this.timers = runtime.timers ?? nodeTimers;
    this.wait = runtime.wait ?? waitOnebot;
    this.now = runtime.now ?? (() => performance.now());
    this.repairPending = runtime.repairPending ?? (() => {});
    this.ledger.observeWork(() => this.adjustWake());
  }

  async start(signal: AbortSignal): Promise<boolean> {
    if (this.phase !== "unready") return this.phase === "ready" && !signal.aborted;
    this.phase = "starting";
    try {
      for (let attempt = 0; this.canStart(signal); attempt = Math.min(attempt + 1, 5)) {
        if (this.installPatrol(signal)) return true;
        if (this.canStart(signal)) await this.wait(onebotBackoffMs(attempt), signal);
      }
      return false;
    } finally {
      if (this.phase === "starting") this.stopAdmission();
    }
  }

  private canStart(signal: AbortSignal): boolean {
    return this.phase === "starting" && !signal.aborted;
  }

  private installPatrol(signal: AbortSignal): boolean {
    const token = Symbol("resource patrol");
    let timer: Timer | undefined;
    try {
      timer = this.timers.patrol(() => this.patrolOnce(token), this.policy.patrolMs);
      timer.unref();
      if (!this.canStart(signal)) return false;
      this.patrol = { token, timer };
      this.phase = "ready";
      this.ledger.markReady();
      return true;
    } catch {
      return false;
    } finally {
      // A return handle is published only after unref and the final shutdown check.
      if (timer && this.patrol?.token !== token) this.cancelPatrol(timer);
    }
  }

  private cancelPatrol(timer: Timer): void {
    this.uncancelledPatrol = timer;
    try {
      timer.cancel();
      this.uncancelledPatrol = undefined;
    } catch (error) {
      this.patrolFailed = true;
      this.updateHealth();
      throw error;
    }
  }

  private patrolOnce(token: symbol): void {
    if (this.patrol?.token !== token) return;
    let repairFailed = false;
    try { this.repairPending(); } catch { repairFailed = true; }
    try {
      this.ledger.poll();
      this.lastPatrolAt = this.now();
      this.patrolFailed = repairFailed;
    } catch {
      this.patrolFailed = true;
    }
    this.adjustWake();
  }

  private onWake(token: symbol): void {
    if (this.uncancelledWake?.token === token) this.uncancelledWake = undefined;
    if (this.wake?.token !== token) return;
    this.wake = undefined;
    try { this.ledger.poll(); } catch {
      this.wakeFailed = true;
      this.updateHealth();
      // The separately registered patrol owns recovery from a failed wake.
    }
  }

  private updateHealth(): void { this.ledger.setWakeupFailure(this.wakeFailed || this.patrolFailed); }

  private cancelWake(): void {
    const wake = this.uncancelledWake ?? this.wake;
    this.wake = undefined;
    if (!wake) return;
    this.uncancelledWake = wake;
    wake.timer.cancel();
    this.uncancelledWake = undefined;
  }

  private adjustWake(): void {
    if (!this.patrol || this.adjustingWake) return;
    this.adjustingWake = true;
    try {
      const due = this.ledger.nextDue();
      if (this.uncancelledWake || (this.wake && this.wake.due !== due)) this.cancelWake();
      if (due !== undefined && !this.wake) {
        const token = Symbol("resource wake");
        const delay = Math.min(maxTimerMs, Math.max(1, Math.ceil(due - this.now())));
        const timer = this.timers.wake(() => this.onWake(token), delay);
        this.uncancelledWake = { token, timer, due };
        timer.unref();
        this.wake = this.uncancelledWake;
        this.uncancelledWake = undefined;
      }
      this.wakeFailed = false;
    } catch {
      this.wakeFailed = true;
    } finally {
      this.adjustingWake = false;
      this.updateHealth();
    }
  }

  stopAdmission(): void {
    if (this.phase !== "finished") this.phase = "draining";
    this.ledger.stopAdmission();
  }

  /** One bounded final pass. Active or still-pending records retain their owners and usage. */
  finish() {
    if (this.phase !== "finished") {
      this.phase = "finished";
      this.ledger.seal();
      const patrol = this.uncancelledPatrol ?? this.patrol?.timer;
      this.patrol = undefined;
      try { if (patrol) this.cancelPatrol(patrol); } catch { /* Preserve unconfirmed cancellation in the summary. */ }
      try { this.cancelWake(); } catch { this.wakeFailed = true; }
      this.updateHealth();
      try { this.ledger.poll(this.now() + this.policy.finalPassMs); } catch { this.patrolFailed = true; }
      this.updateHealth();
    }
    return {
      ...this.ledger.snapshot(), lastPatrolAt: this.lastPatrolAt,
      patrolCancellationUnconfirmed: this.uncancelledPatrol !== undefined,
      wakeCancellationUnconfirmed: this.uncancelledWake !== undefined,
    };
  }
}
