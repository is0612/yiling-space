type Job = {
  scope: object;
  run(): Promise<void>;
  cancel(): void;
};

type Lane = { running?: symbol; jobs: Job[] };

/** Pending tasks live in detachable slots, never in a predecessor's Promise reactions. */
export function createOnebotConversationQueue() {
  const lanes = new Map<string, Lane>();

  function getLane(key: string): Lane {
    let lane = lanes.get(key);
    if (!lane) {
      lane = { jobs: [] };
      lanes.set(key, lane);
    }
    return lane;
  }

  function advance(key: string): void {
    const lane = lanes.get(key);
    if (!lane || lane.running) return;
    const job = lane.jobs.shift();
    if (!job) {
      lanes.delete(key);
      return;
    }
    const token = Symbol("active conversation job");
    lane.running = token;
    void job.run().then(finishLane(key, token));
  }

  function finishLane(key: string, token: symbol) {
    return () => {
      const lane = lanes.get(key);
      if (lane?.running !== token) return;
      lane.running = undefined;
      advance(key);
    };
  }

  return {
    openScope(reserve?: () => (() => void) | null) {
      const scope = {};
      let closed = false;
      return {
        enqueue<T>(key: string, task: () => Promise<T>, settle: () => void = () => {}): Promise<T> {
          if (closed) {
            settle();
            return Promise.reject(new Error("onebot conversation queue stopped"));
          }
          let release: (() => void) | null | undefined;
          try { release = reserve?.(); }
          catch {
            settle();
            return Promise.reject(new Error("onebot conversation queue reservation failed"));
          }
          if (release === null) {
            settle();
            return Promise.reject(new Error("onebot conversation queue at capacity"));
          }
          const finish = () => {
            try { settle(); } finally { release?.(); }
          };
          const lane = getLane(key);
          const { promise, resolve, reject } = Promise.withResolvers<T>();
          lane.jobs.push({
            scope,
            async run() {
              try {
                const result = await runAndSettle(task, finish);
                resolve(result);
              } catch {
                reject(new Error("onebot conversation task failed"));
              }
            },
            cancel() {
              try { finish(); } catch { /* The resource ledger retains incomplete cleanup. */ }
              reject(new Error("onebot conversation queue stopped"));
            },
          });
          // Delaying execution also lets the group buffer finish its synchronous handoff.
          if (!lane.running && lane.jobs.length === 1) queueMicrotask(startLane(key));
          return promise;
        },
        close() {
          if (closed) return;
          closed = true;
          for (const [key, lane] of lanes) {
            const removed = lane.jobs.filter(job => job.scope === scope);
            lane.jobs = lane.jobs.filter(job => job.scope !== scope);
            if (!lane.running && !lane.jobs.length) lanes.delete(key);
            for (const job of removed) job.cancel();
          }
        },
      };
    },
  };

  // Do not close over the enqueue caller's scope, arguments or payload.
  function startLane(key: string) {
    return () => advance(key);
  }
}

async function runAndSettle<T>(task: () => Promise<T>, settle: () => void): Promise<T> {
  try { return await task(); }
  finally { settle(); }
}
