import { createHash } from "node:crypto";
import type { OnebotConnectionRecord } from "./configure";
import type { ResourceCleanupScheduler } from "./resource-cleanup-scheduler";
import { superviseOnebotConnection, waitOnebot, type OnebotSuperviseOptions } from "./supervise";

export type OnebotRun = { stop: () => void; done: Promise<void> };

/** Closing the socket ends ingress; the handler and its queue can still own database work. */
export function startSupervisedOnebotRun(options: Omit<OnebotSuperviseOptions, "signal" | "shouldStop" | "handleEvent"> & {
  controller: AbortController;
  handleEvent: OnebotSuperviseOptions["handleEvent"] & { stop(): Promise<void> };
  finish?: () => Promise<void>;
}): OnebotRun {
  const { controller, handleEvent, finish, ...transport } = options;
  let ingress = 0;
  let finishIngress: (() => void) | undefined;
  let draining: Promise<void> | undefined;
  const closeHandler = () => draining ??= handleEvent.stop();
  const done = superviseOnebotConnection({
    ...transport,
    signal: controller.signal,
    async handleEvent(event) {
      ingress++;
      try { return await handleEvent(event); } finally {
        if (--ingress === 0) finishIngress?.();
      }
    },
  }).finally(async () => {
    try { await closeHandler(); } finally {
      if (ingress) await new Promise<void>(resolve => { finishIngress = resolve; });
      await finish?.();
    }
  });
  // The supervisor can fail before the runner next observes done.
  void done.catch(() => {});
  return { done, stop() {
    try { void closeHandler().catch(() => {}); } finally { controller.abort(); }
  } };
}

/** Called once by the adapter's main, after claiming the process and preparing its log. */
export async function runOnebotAdapterLoop(options: {
  signal: AbortSignal;
  reconcile: () => Promise<void>;
  onReconcileError: () => void;
  resources?: Pick<ResourceCleanupScheduler, "start">;
  wait?: typeof waitOnebot;
}): Promise<void> {
  if (options.resources && !await options.resources.start(options.signal)) return;
  const wait = options.wait ?? waitOnebot;
  while (!options.signal.aborted) {
    try { await options.reconcile(); } catch { options.onReconcileError(); }
    await wait(1000, options.signal);
  }
}

// Exclude runtime metadata/status; sort bindings so DB row order cannot trigger a reload.
function revision(record: OnebotConnectionRecord): string {
  return createHash("sha256").update(JSON.stringify({
    config: record.config,
    platform: record.platform,
    accountQq: record.accountQq,
    // 连接级默认值 + 群管理门；binding 里各自的覆盖值已经随 bindings 一起进了下面那份 JSON，
    // 任一变化都要让 runner 重载，否则页面保存了、进程还在用旧值。
    replyOnlyWhenMentioned: record.replyOnlyWhenMentioned,
    groupAnnouncementEnabled: record.groupAnnouncementEnabled,
    ownerQq: record.ownerQq,
    ownerName: record.ownerName,
    bindings: [...record.bindings].sort((a, b) => a.id.localeCompare(b.id)),
    reloadRequestedAt: record.reloadRequestedAt,
  })).digest("hex");
}

/** Caller serializes reconcile calls. Stop and await every replaced socket before re-reading. */
export function createOnebotRunner(options: {
  load: () => Promise<OnebotConnectionRecord[]>;
  start: (record: OnebotConnectionRecord) => OnebotRun;
  shouldStop: () => boolean;
}) {
  type Entry = { revision: string; run: OnebotRun; stopping?: Promise<void> };
  const active = new Map<string, Entry>();
  let stopping: Promise<void> | undefined;

  async function stopEntries(entries: [string, Entry][]) {
    const results = await Promise.allSettled(entries.map(async ([id, entry]) => {
      entry.stopping ??= stopRun(entry.run);
      await entry.stopping;
      if (active.get(id) === entry) active.delete(id);
    }));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  async function stopRun(run: OnebotRun): Promise<void> {
    try { run.stop(); } finally { await run.done; }
  }

  return {
    async reconcile() {
      if (stopping || options.shouldStop()) return;
      const records = await options.load();
      if (stopping || options.shouldStop()) return;
      const wanted = new Map(records.map((record) => [record.id, revision(record)]));
      const removed = [...active].filter(([id, entry]) => wanted.get(id) !== entry.revision);
      await stopEntries(removed);
      if (stopping || options.shouldStop()) return;
      // A save/reload can arrive while the previous WS is closing. Never start the old snapshot.
      const latest = removed.length ? await options.load() : records;
      for (const record of latest) {
        if (stopping || options.shouldStop()) break;
        if (!active.has(record.id)) {
          active.set(record.id, { revision: revision(record), run: options.start(record) });
        }
      }
    },
    stop() {
      return stopping ??= stopEntries([...active]);
    },
  };
}
