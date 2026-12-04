import { readFileSync, unlinkSync } from "node:fs";
import type { ResourceCleanupScheduler } from "./resource-cleanup-scheduler";

type CleanupFailure = { step: string; cause: unknown };

export class OnebotAdapterCleanupError extends AggregateError {
  readonly steps: readonly string[];

  constructor(failures: readonly CleanupFailure[]) {
    const steps = failures.map(({ step }) => step);
    super(failures.map(({ cause }) => cause), `OneBot adapter cleanup failed: ${steps.join(", ")}`);
    this.name = "OnebotAdapterCleanupError";
    this.steps = steps;
  }
}

type ResourceSummary = Pick<ReturnType<ResourceCleanupScheduler["finish"]>,
  "used" | "patrolCancellationUnconfirmed" | "wakeCancellationUnconfirmed">;

export function createOnebotAdapterCleanup(options: {
  stopAdmission(): void;
  stopRunner(): Promise<void>;
  finishResources(): ResourceSummary | undefined;
  disconnect(): Promise<void>;
  removeSignalListener(signal: "SIGINT" | "SIGTERM"): void;
  markStopped(): void;
}) {
  const failures: CleanupFailure[] = [];
  let admissionStopped = false;
  let stopping: Promise<void> | undefined;
  let finishing: Promise<void> | undefined;

  function requestStop(): Promise<void> {
    if (!admissionStopped) {
      admissionStopped = true;
      try { options.stopAdmission(); } catch (cause) { failures.push({ step: "stop-admission", cause }); }
    }
    if (!stopping) {
      stopping = Promise.resolve().then(() => options.stopRunner());
      // Signals may start this before main reaches finally. Keep the original rejection for finish().
      void stopping.catch(() => {});
    }
    return stopping;
  }

  async function attempt(step: string, action: () => void | Promise<void>): Promise<void> {
    try { await action(); } catch (cause) { failures.push({ step, cause }); }
  }

  async function finishOnce(allowMarkerRemoval: boolean): Promise<void> {
    await attempt("runner-stop", requestStop);
    await attempt("resource-finish", () => {
      const summary = options.finishResources();
      if (summary && (summary.used > 0 || summary.patrolCancellationUnconfirmed || summary.wakeCancellationUnconfirmed)) {
        throw new Error("OneBot resource cleanup is unconfirmed");
      }
    });
    await attempt("database-disconnect", () => options.disconnect());
    await attempt("remove-SIGINT", () => options.removeSignalListener("SIGINT"));
    await attempt("remove-SIGTERM", () => options.removeSignalListener("SIGTERM"));
    if (allowMarkerRemoval && failures.length === 0) {
      await attempt("mark-stopped", () => options.markStopped());
    }
    if (failures.length) throw new OnebotAdapterCleanupError(failures);
  }

  return {
    requestStop,
    finish(allowMarkerRemoval = true): Promise<void> {
      finishing ??= Promise.resolve().then(() => finishOnce(allowMarkerRemoval));
      return finishing;
    },
  };
}

/** Cooperating claimants keep a live owner's marker in place. Verify the exact claim before unlinking. */
export function removeOwnedOnebotAdapterMarker(file: string, claim: string | undefined): void {
  if (claim === undefined) return;
  try {
    if (readFileSync(file, "utf8") === claim) unlinkSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
