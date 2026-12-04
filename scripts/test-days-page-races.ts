import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, createContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";
import ts from "typescript";
import { createMemoryApi } from "../app/api/memory";
import { createRequestClient, type RawFetch } from "../app/utils/request";

/** Execute the current DaysWorkspace.vue script with controlled requests and watchers. */
const pagePath = new URL("../app/components/DaysWorkspace.vue", import.meta.url);
const sfc = readFileSync(pagePath, "utf8");
const scriptMatch = sfc.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, "DaysWorkspace.vue must contain a script block");
const source = ts.createSourceFile("days-page.ts", scriptMatch[1]!, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const statements = source.statements.filter((node) => !ts.isImportDeclaration(node)
  && !(ts.isExpressionStatement(node) && ts.isAwaitExpression(node.expression)));
const names = statements.flatMap((node) => {
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.flatMap((declaration) => ts.isIdentifier(declaration.name) ? [declaration.name.text] : []);
  }
  return ts.isFunctionDeclaration(node) && node.name ? [node.name.text] : [];
});
const program = `${statements.map((node) => node.getText(source)).join("\n")}
return { id, ${names.join(", ")} };
`;
const compiled = ts.transpileModule(`(function () {\n${program}\n})()`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics?.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error).length, 0);
const executable = new Script(compiled.outputText, { filename: "DaysWorkspace.vue.actual-script.js" });

type Ref = { value: unknown };
type PendingRequest = {
  url: string;
  options?: { method?: string; body?: unknown; query?: Record<string, unknown> };
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

function harness(initialRole = "role-a") {
  /**
   * Vue 的 `watch` 回调签名是 `(新值, 旧值)`，与页面里 `watch(id, …)` / `watch(searchQuery, …)` 一致。
   * 以前的桩调用 `callback()` 不传参，`dayKey` 永远是 `undefined`，于是选日期后从不发详情请求 ——
   * 测试看起来在测竞态，实际测的是一个被桩削掉的分支。
   *
   * 注意：选日期不再走 `watch(selected)`（水合期 SSR/CSR 分支不一致），用户点击改由 `selectDay` 处理，
   * 首屏由 `loadDays` 自己 await 详情。切日相关的用例直接调 `selectDay`。
   */
  type Watcher = { sources: Ref[]; callback: (...args: unknown[]) => void; previous: unknown[] };
  const watchers: Watcher[] = [];
  const timers = new Map<number, () => void>();
  const requests: PendingRequest[] = [];
  const errors: string[] = [];
  const infos: string[] = [];
  const warnings: string[] = [];
  const successes: string[] = [];
  let roleValue = initialRole;
  const role = {} as Ref;
  // 生产端 lastFinished 是「本轮全部完成项」数组，桩的初始值与写入值都必须是数组。
  const lastFinished: Ref = { value: [] };
  function notify(changed: Ref) {
    for (const watcher of watchers) {
      if (!watcher.sources.includes(changed)) continue;
      const current = watcher.sources.map((source) => source.value);
      const previous = watcher.previous;
      watcher.previous = current;
      if (current.length === 1) watcher.callback(current[0], previous[0]);
      else watcher.callback(current, previous);
    }
  }
  Object.defineProperty(role, "value", {
    get: () => roleValue,
    set: (next: unknown) => {
      const previous = roleValue;
      roleValue = String(next);
      if (previous === roleValue) return;
      notify(role);
    },
  });
  let timerId = 0;
  let unmount: (() => void) | null = null;
  const recordingFetch: RawFetch = (url, fetchOptions) => new Promise((resolve, reject) => {
    requests.push({
      url,
      options: {
        method: fetchOptions?.method as string | undefined,
        body: fetchOptions?.body,
        query: fetchOptions?.query as Record<string, unknown> | undefined,
      },
      resolve,
      reject,
    });
  });

  const context = createContext({
    /** Nuxt 编译期宏：只在构建时注册路由元信息，运行时被抹掉，沙盒里桩掉即可。 */
    definePageMeta: () => {},
    ref: (initial: unknown) => {
      let value = initial;
      const result = {} as Ref;
      Object.defineProperty(result, "value", {
        get: () => value,
        set: (next: unknown) => {
          const previous = value;
          value = next;
          if (Object.is(previous, next)) return;
          notify(result);
        },
      });
      return result;
    },
    computed: (get: () => unknown) => ({ get value() { return get(); } }),
    watch: (sources: Ref | Ref[], callback: (...args: unknown[]) => void) => {
      const list = Array.isArray(sources) ? sources : [sources];
      watchers.push({ sources: list, callback, previous: list.map((source) => source.value) });
    },
    onBeforeUnmount: (callback: () => void) => { unmount = callback; },
    useCharacterListData: async () => {},
    useCharacterSelection: () => ({ id: role }),
    useMemoryProgress: () => ({ lastFinished }),
    useCharacterList: () => ({ value: [{ id: "role-a", name: "角色 A" }, { id: "role-b", name: "角色 B" }] }),
    URLSearchParams,
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
    ElMessage: {
      error: (message: string) => errors.push(message),
      warning: (message: string) => warnings.push(message),
      success: (message: string) => successes.push(message),
      info: (message: string) => infos.push(message),
    },
    ElMessageBox: { confirm: async () => true },
    createMemoryApi,
    useApiRequest: () => createRequestClient(recordingFetch),
  });
  const bindings = executable.runInContext(context) as Record<string, Ref | ((...args: unknown[]) => Promise<void>)>;

  function read<T = unknown>(name: string): T {
    assert.ok(name in bindings, `missing page binding: ${name}`);
    return (bindings[name] as Ref).value as T;
  }
  function set(name: string, value: unknown) {
    const target = bindings[name] as Ref;
    target.value = value;
  }
  function call(name: string, ...args: unknown[]) {
    assert.equal(typeof bindings[name], "function", `missing page handler: ${name}`);
    return (bindings[name] as (...args: unknown[]) => Promise<void>)(...args);
  }
  function take(path: string, query?: string, method?: string) {
    const index = requests.findIndex((request) => {
      const parsed = new URL(request.url, "http://test.local");
      const keyword = request.options?.query?.q ?? parsed.searchParams.get("q");
      return parsed.pathname === path
        && (query === undefined || keyword === query)
        && (method === undefined || request.options?.method === method);
    });
    assert.ok(index >= 0, `expected pending request: ${path}`);
    return requests.splice(index, 1)[0]!;
  }
  function tickSearch() {
    const callbacks = [...timers.values()];
    timers.clear();
    for (const callback of callbacks) callback();
  }
  function finish() {
    assert.equal(requests.length, 0, `unsettled requests: ${requests.map((request) => request.url).join(", ")}`);
    assert.equal(errors.length, 0, `unexpected error notifications: ${errors.join(", ")}`);
  }
  /** 完成事件模拟统一写数组：单个角色是单元素数组，同轮多角色是多项数组。 */
  function assignFinishedJobs(characterIds: string[]) {
    lastFinished.value = characterIds.map((characterId) => ({ characterId }));
    notify(lastFinished);
  }
  return { finishJob: (characterId: string) => assignFinishedJobs([characterId]), finishJobs: assignFinishedJobs, read, set, call, take, tickSearch, timers, errors, warnings, successes, infos, finish, unmount: () => unmount?.() };
}

function day(key: string) {
  return { dayKey: key, state: "FINAL", eventCount: 2, extractedAt: "2026-11-05T16:00:00.000Z" };
}
function daysResult(key: string, timeZone = "Asia/Shanghai") {
  return { today: key, timeZone, days: [day(key)], page: 1, pageSize: 20, total: 1, totalPages: 1 };
}
function detailResult(key: string, timeZone = "Asia/Shanghai") {
  return {
    day: day(key),
    events: [],
    eventsTotal: 0,
    eventsPage: 1,
    eventsPageSize: 20,
    eventsTotalPages: 1,
    messageGroups: [],
    usage: { calls: 1, tokens: 100 },
    timeZone,
  };
}
async function flushMicrotasks() { await flush(); await flush(); }

async function staleRoleDays() {
  const page = harness();
  const old = page.call("loadDays", "role-a");
  const oldResponse = page.take("/api/characters/role-a/days");
  page.set("id", "role-b");
  const currentResponse = page.take("/api/characters/role-b/days");
  oldResponse.resolve(daysResult("2026-11-04"));
  await old;
  assert.equal((page.read<unknown[]>("days")).length, 0, "过期请求/卸载后不能留下旧日期");
  assert.equal(page.read("loading"), true);
  currentResponse.resolve(daysResult("2026-11-05", "America/Los_Angeles"));
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")]);
  assert.equal(page.read("timeZone"), "America/Los_Angeles");
  page.take("/api/characters/role-b/days/2026-11-05").resolve(detailResult("2026-11-05", "America/Los_Angeles"));
  await flushMicrotasks();
  assert.equal(page.read<{ day: { dayKey: string } }>("detail").day.dayKey, "2026-11-05");
  assert.equal(page.read("loading"), false);
  page.finish();
}

async function lateRoleResponse() {
  const page = harness();
  const old = page.call("loadDays", "role-a");
  const oldResponse = page.take("/api/characters/role-a/days");
  page.set("id", "role-b");
  const currentResponse = page.take("/api/characters/role-b/days");
  // 新角色先返回：页面进入 role-b 的状态，并去取 role-b 当天的详情。
  currentResponse.resolve(daysResult("2026-11-05"));
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")]);
  const detailResponse = page.take("/api/characters/role-b/days/2026-11-05");
  // 旧角色的响应后到：既不能改日期列表，也不能改时区。
  oldResponse.resolve(daysResult("2026-11-01", "Europe/London"));
  await old;
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")], "晚到的旧角色响应不能覆盖新角色数据");
  assert.equal(page.read("timeZone"), "Asia/Shanghai", "晚到的旧角色响应不能改掉新角色的时区");
  detailResponse.resolve(detailResult("2026-11-05"));
  await flushMicrotasks();
  assert.equal(page.read("loading"), false);
  page.finish();
}

async function rapidRoleSwitches() {
  const page = harness();
  const first = page.call("loadDays", "role-a");
  const firstResponse = page.take("/api/characters/role-a/days");
  page.set("id", "role-b");
  const middleResponse = page.take("/api/characters/role-b/days");
  page.set("id", "role-a");
  const lastResponse = page.take("/api/characters/role-a/days");
  middleResponse.resolve(daysResult("2026-11-03"));
  await flushMicrotasks();
  assert.equal((page.read<unknown[]>("days")).length, 0, "中间角色的响应不能落到页面上");
  lastResponse.resolve(daysResult("2026-11-05"));
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")]);
  const detailResponse = page.take("/api/characters/role-a/days/2026-11-05");
  firstResponse.resolve(daysResult("2026-11-01"));
  await first;
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")], "第一次的 role-a 响应也不能覆盖最后一次的结果");
  detailResponse.resolve(detailResult("2026-11-05"));
  await flushMicrotasks();
  assert.equal(page.read("loading"), false);
  page.finish();
}

async function staleSelectedDay() {
  const page = harness();
  page.call("selectDay", "2026-11-04");
  const old = page.take("/api/characters/role-a/days/2026-11-04");
  page.call("selectDay", "2026-11-05");
  const current = page.take("/api/characters/role-a/days/2026-11-05");
  old.resolve(detailResult("2026-11-04"));
  await flushMicrotasks();
  assert.equal(page.read("detail"), null);
  assert.equal(page.read("detailLoading"), true);
  current.resolve(detailResult("2026-11-05"));
  await flushMicrotasks();
  assert.equal(page.read<{ day: { dayKey: string } }>("detail").day.dayKey, "2026-11-05");
  assert.equal(page.read("detailLoading"), false);
  page.finish();
}

async function searchInvalidatesBeforeDebounce() {
  const page = harness();
  page.set("searchQuery", "旧关键词");
  page.tickSearch();
  const old = page.take("/api/characters/role-a/days", "旧关键词");
  page.set("searchQuery", "新关键词");
  old.resolve(daysResult("2026-11-01"));
  await flushMicrotasks();
  assert.equal((page.read<unknown[]>("days")).length, 0, "过期请求/卸载后不能留下旧日期");
  assert.equal(page.read("loading"), true);
  page.tickSearch();
  page.take("/api/characters/role-a/days", "新关键词").resolve(daysResult("2026-11-05"));
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-05")]);
  page.take("/api/characters/role-a/days/2026-11-05").resolve(detailResult("2026-11-05"));
  await flushMicrotasks();
  page.finish();
}

async function selectingFromListLoadsDetailOnce() {
  const page = harness();
  const pending = page.call("loadDays");
  page.take("/api/characters/role-a/days").resolve(daysResult("2026-11-05"));
  await flushMicrotasks();
  assert.equal(page.read("selected"), "2026-11-05");
  const request = page.take("/api/characters/role-a/days/2026-11-05");
  request.resolve(detailResult("2026-11-05"));
  await pending;
  await flushMicrotasks();
  page.finish();
}

async function unmountInvalidatesRequests() {
  const page = harness();
  const pending = page.call("loadDays");
  const response = page.take("/api/characters/role-a/days");
  page.unmount();
  response.resolve(daysResult("2026-11-05"));
  await pending;
  assert.equal((page.read<unknown[]>("days")).length, 0, "过期请求/卸载后不能留下旧日期");
  page.finish();
}

async function finishedJobRefreshesCalendar() {
  const page = harness();
  // 这一轮完成的都是别的角色：没有 role-a 的完成事件，日历不该刷新。
  page.finishJobs(["role-b", "role-c"]);
  page.finish();
  // 换成含 role-a 的完成事件：必须真的触发一次日历重载。
  page.finishJob("role-a");
  const daysRequest = page.take("/api/characters/role-a/days");
  daysRequest.resolve(daysResult("2026-11-08"));
  await flushMicrotasks();
  const detailRequest = page.take("/api/characters/role-a/days/2026-11-08");
  detailRequest.resolve(detailResult("2026-11-08"));
  await flushMicrotasks();
  assert.deepEqual(page.read("days"), [day("2026-11-08")], "整理结束后应刷新忆泡日历");
  page.finish();
}


/** 同一轮里多个角色同时完成：完成事件是数组，每个角色的页面都要各自收到刷新信号。 */
async function multipleFinishedJobsRefreshEachRole() {
  const jobs = ["role-a", "role-b"];
  const a = harness("role-a");
  const b = harness("role-b");
  const c = harness("role-c");
  for (const page of [a, b, c]) page.finishJobs(jobs);

  // 完成事件里没有 role-c，这个页面不该发任何请求。
  c.finish();
  const aDays = a.take("/api/characters/role-a/days");
  const bDays = b.take("/api/characters/role-b/days");
  aDays.resolve(daysResult("2026-11-08"));
  bDays.resolve(daysResult("2026-11-09"));
  await flushMicrotasks();
  a.take("/api/characters/role-a/days/2026-11-08").resolve(detailResult("2026-11-08"));
  b.take("/api/characters/role-b/days/2026-11-09").resolve(detailResult("2026-11-09"));
  await flushMicrotasks();
  assert.deepEqual(a.read("days"), [day("2026-11-08")], "role-a 应收到刷新信号");
  assert.deepEqual(b.read("days"), [day("2026-11-09")], "role-b 应收到刷新信号");
  a.finish();
  b.finish();
  c.finish();
}


/**
 * 「查看当天原文」是独立接口：点开才请求，收起再点开用已经取到的那一份。
 * 以前它跟忆泡一起返回，一天聊得多的时候点开日期就要传几百条原文。
 */
async function originalsLoadedOnDemand() {
  const page = harness();
  const loading = page.call("loadDays", "role-a");
  page.take("/api/characters/role-a/days").resolve(daysResult("2026-11-05"));
  await flushMicrotasks();
  page.take("/api/characters/role-a/days/2026-11-05").resolve(detailResult("2026-11-05"));
  await loading;
  assert.equal(page.read("showMessages"), false);
  assert.equal(page.read<unknown[]>("messageGroups").length, 0, "详情不该再带原文");
  assert.equal(page.read("totalMessages"), 0);

  page.call("toggleMessages");
  const first = page.take("/api/characters/role-a/days/2026-11-05/messages");
  first.resolve({
    dayKey: "2026-11-05",
    timeZone: "Asia/Shanghai",
    messageGroups: [{ id: "c1", title: "私聊", total: 3, messages: [] }],
    totalMessages: 3,
  });
  await flushMicrotasks();
  assert.equal(page.read("showMessages"), true);
  assert.equal(page.read("totalMessages"), 3);
  assert.equal(page.read<unknown[]>("messageGroups").length, 1);
  assert.equal(page.read("messagesLoadedFor"), "2026-11-05");

  page.call("toggleMessages");
  assert.equal(page.read("showMessages"), false);
  page.call("toggleMessages");
  await flushMicrotasks();
  assert.equal(page.read("showMessages"), true);
  page.finish(); // 没有新请求：收起再展开用的是已经取到的那一份。

  // 换一天：清空上一天的原文，重新打开时再请求。
  page.call("selectDay", "2026-11-04");
  page.take("/api/characters/role-a/days/2026-11-04").resolve(detailResult("2026-11-04"));
  await flushMicrotasks();
  assert.equal(page.read("showMessages"), false);
  assert.equal(page.read<unknown[]>("messageGroups").length, 0);
  assert.equal(page.read("messagesLoadedFor"), "");
  page.finish();
}

async function failedSearchRetainsResultsAndRetries() {
  const page = harness();
  const calendar = "/api/characters/role-a/days";
  const date = "2026-11-05";
  const initial = page.call("loadDays");
  page.take(calendar).resolve(daysResult(date));
  await flushMicrotasks();
  page.take(`${calendar}/${date}`).resolve(detailResult(date));
  await initial;

  page.set("searchQuery", "没有匹配的关键词");
  page.tickSearch();
  page.take(calendar, "没有匹配的关键词").reject(new Error("503"));
  await flushMicrotasks();
  assert.equal(page.read("daysLoaded"), true);
  assert.match(page.read<string>("daysError"), /读取失败/);
  assert.deepEqual(page.read("days"), [day(date)]);
  assert.equal(page.read("selected"), date);
  assert.equal(page.read<{ day: { dayKey: string } }>("detail").day.dayKey, date);

  const retry = page.call("loadDays");
  page.take(calendar, "没有匹配的关键词").resolve({ ...daysResult(date), days: [], total: 0 });
  await retry;
  assert.equal(page.read("daysError"), "");
  assert.equal(page.read<unknown[]>("days").length, 0);
  assert.equal(page.read("detail"), null);
  page.set("id", "role-b");
  assert.equal(page.read("daysLoaded"), false);
  page.take("/api/characters/role-b/days").reject(new Error("503"));
  await flushMicrotasks();
  assert.equal(page.read("daysLoaded"), false);
  page.finish();
}

for (const test of [staleRoleDays, lateRoleResponse, rapidRoleSwitches, staleSelectedDay, searchInvalidatesBeforeDebounce, selectingFromListLoadsDetailOnce, unmountInvalidatesRequests, finishedJobRefreshesCalendar, multipleFinishedJobsRefreshEachRole, originalsLoadedOnDemand, failedSearchRetainsResultsAndRetries]) {
  await test();
  console.log(`PASS ${test.name}`);
}
console.log("days page async race regressions passed (actual DaysWorkspace.vue handlers)");
