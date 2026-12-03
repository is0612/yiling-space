import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, createContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";
import ts from "typescript";
import { computed, effectScope, nextTick, reactive, ref, shallowRef, watch } from "vue";
import { createJournalApi } from "../app/api/journal";
import { createRequestClient, type RawFetch } from "../app/utils/request";
import { readApiErrorMessage } from "../app/utils/api-error";

/** Run the actual journal.vue script with deferred network and confirmation promises. */
const sfc = readFileSync(new URL("../app/pages/journal.vue", import.meta.url), "utf8");
const match = sfc.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
assert.ok(match, "journal.vue must contain a script block");
const source = ts.createSourceFile("journal-page.ts", match[1]!, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const statements = source.statements.filter((node) => !ts.isImportDeclaration(node)
  && !(ts.isExpressionStatement(node) && ts.isAwaitExpression(node.expression)));
const names = statements.flatMap((node) => {
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.flatMap((d) => ts.isIdentifier(d.name) ? [d.name.text] : []);
  }
  return ts.isFunctionDeclaration(node) && node.name ? [node.name.text] : [];
});
const program = `${statements.map((node) => node.getText(source)).join("\n")}
return { id, ${names.map((name) => `get ${name}() { return ${name}; }`).join(", ")} };
`;
const compiled = ts.transpileModule(`(function () {\n${program}\n})()`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics?.filter((d) => d.category === ts.DiagnosticCategory.Error).length, 0);
const executable = new Script(compiled.outputText, { filename: "journal.vue.actual-script.js" });

type Ref = { value: unknown };
type Request = {
  url: string;
  options?: { method?: string; body?: unknown; query?: Record<string, unknown> };
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};
type Confirmation = { resolve: (value?: unknown) => void; reject: (reason?: unknown) => void };

function harness() {
  const requests: Request[] = [];
  const confirmations: Confirmation[] = [];
  const messages: string[] = [];
  const role = ref("role-a");
  const scope = effectScope();
  let unmount: (() => void) | null = null;

  const context = createContext({
    /** Nuxt 编译期宏：只在构建时注册路由元信息，运行时被抹掉，沙盒里桩掉即可。 */
    definePageMeta: () => {},
    useRoute: () => ({ query: {} }),
    ref,
    shallowRef,
    reactive,
    computed,
    watch,
    onBeforeUnmount: (callback: () => void) => { unmount = callback; },
    useCharacterListData: async () => {},
    useCharacterSelection: () => ({ id: role }),
    useCharacterList: () => ({ value: [{ id: "role-a", name: "角色 A" }, { id: "role-b", name: "角色 B" }] }),
    createJournalApi,
    readApiErrorMessage,
    useApiRequest: () => createRequestClient(((url: string, options?: Request["options"]) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }))) as RawFetch),
    ElMessage: {
      error: (message: string) => messages.push(`error:${message}`),
      success: (message: string) => messages.push(`success:${message}`),
      warning: (message: string) => messages.push(`warning:${message}`),
      info: (message: string) => messages.push(`info:${message}`),
    },
    ElMessageBox: {
      confirm: () => new Promise((resolve, reject) => confirmations.push({ resolve, reject })),
    },
  });
  const bindings = scope.run(() => executable.runInContext(context)) as Record<string, unknown>;

  function read<T = unknown>(name: string): T {
    assert.ok(name in bindings, `missing page binding: ${name}`);
    return (bindings[name] as Ref).value as T;
  }
  function set(name: string, value: unknown) {
    const target = bindings[name] as Ref;
    target.value = value;
  }
  function sequence(name: "listRequestSeq" | "detailRequestSeq" | "historyRequestSeq" | "restoreRequestSeq"): number {
    const value = bindings[name];
    assert.equal(typeof value, "number", name);
    return value as number;
  }
  function call(name: string, ...args: unknown[]) {
    assert.equal(typeof bindings[name], "function", `missing page handler: ${name}`);
    return (bindings[name] as (...values: unknown[]) => Promise<unknown>)(...args);
  }
  function take(path: string, method = "GET") {
    const index = requests.findIndex((request) => request.url === path && (request.options?.method ?? "GET") === method);
    assert.ok(index >= 0, `missing ${method} ${path}; pending: ${requests.map((request) => request.url).join(", ")}`);
    return requests.splice(index, 1)[0]!;
  }
  function confirm() {
    assert.ok(confirmations.length, "no pending confirmation");
    confirmations.shift()!.resolve();
  }
  function cancelConfirmation() {
    assert.ok(confirmations.length, "no pending confirmation");
    confirmations.shift()!.reject("cancel");
  }
  function finish(expectedErrors = 0) {
    scope.stop();
    assert.equal(requests.length, 0, `unsettled requests: ${requests.map((request) => request.url).join(", ")}`);
    assert.equal(confirmations.length, 0, "unsettled confirmations");
    assert.equal(messages.filter((m) => m.startsWith("error:")).length, expectedErrors, messages.join("; "));
  }
  function unmountPage() {
    unmount?.();
    scope.stop();
  }
  return { read, set, sequence, call, take, confirm, cancelConfirmation, finish, unmountPage, requests, messages, confirmations };
}

const DAY_A = "2026-11-04";
const DAY_B = "2026-11-05";
function listResult(dayKey: string) {
  return {
    items: [{
      id: `journal-${dayKey}`, dayKey, status: "ACTIVE", diaryTitle: "一天",
      diaryFirstLine: "今天发生了一些事。", handbookQuote: null,
      diaryVersion: 1, handbookVersion: 0, updatedAt: "2026-11-05T10:00:00.000Z",
    }],
    total: 1, page: 1, pageSize: 20, totalPages: 1, hasMore: false,
    timeZone: "Asia/Kuala_Lumpur", todayKey: DAY_B, yesterdayKey: DAY_A,
  };
}
function revision(kind: "DIARY" | "HANDBOOK" = "DIARY") {
  return {
    id: "revision-a", kind, version: 1, title: "一天", content: "今天经历了重要的事情。".repeat(8),
    thought: null, quote: null, tags: [], sourceDiaryRevisionId: null, sourceDiaryVersion: null,
    revisionType: "USER_EDITED", promptVersion: null, model: null, editedByUserId: "user-a",
    createdAt: "2026-11-05T10:00:00.000Z", sources: { messages: 1, events: 0 },
  };
}
function detailResult(dayKey: string, withHandbook = false) {
  return {
    id: `journal-${dayKey}`, dayKey, status: "ACTIVE", skipReason: null,
    createdAt: "2026-11-05T10:00:00.000Z", updatedAt: "2026-11-05T10:00:00.000Z",
    diaryState: "GENERATED", handbookState: "PENDING", diaryDecidedAt: null, handbookDecidedAt: null,
    revisionCounts: { diary: 1, handbook: withHandbook ? 1 : 0 },
    diary: revision(), handbook: withHandbook ? revision("HANDBOOK") : null,
  };
}
async function flushMicrotasks() { await flush(); await flush(); }

async function openFixtureHistory(
  page: ReturnType<typeof harness>, characterId: string, dayKey: string, kind: "DIARY" | "HANDBOOK" = "DIARY",
) {
  page.set("selectedDay", dayKey);
  page.set("detailCharacterId", characterId);
  page.set("detail", detailResult(dayKey, true));
  await loadFixtureHistory(page, characterId, dayKey, kind);
}

async function loadFixtureHistory(
  page: ReturnType<typeof harness>, characterId: string, dayKey: string, kind: "DIARY" | "HANDBOOK",
) {
  page.set("activeTab", kind);
  const open = page.call("openHistory", kind);
  const request = page.take(`/api/characters/${characterId}/journals/${dayKey}/revisions`);
  assert.equal(request.options?.query?.kind, kind);
  request.resolve({ items: [{ ...revision(kind), id: `${characterId}-${kind}` }] });
  await open;
}

async function staleListAfterRoleSwitch() {
  const page = harness();
  const oldLoad = page.call("loadList");
  const oldRequest = page.take("/api/characters/role-a/journals");
  page.set("id", "role-b");
  await nextTick();
  const newRequest = page.take("/api/characters/role-b/journals");
  oldRequest.resolve(listResult(DAY_A));
  await oldLoad;
  assert.equal(page.read<unknown[]>("items").length, 0);
  assert.equal(page.read("loading"), true);
  newRequest.resolve(listResult(DAY_B));
  await flushMicrotasks();
  const detail = page.take(`/api/characters/role-b/journals/${DAY_B}`);
  detail.resolve(detailResult(DAY_B));
  await flushMicrotasks();
  assert.equal(page.read<{ dayKey: string }>("detail").dayKey, DAY_B);
  assert.equal(page.read("detailCharacterId"), "role-b");
  assert.equal(page.read("loading"), false);
  page.finish();
}

async function staleDetailAfterDaySwitch() {
  const page = harness();
  page.set("selectedDay", DAY_A);
  const oldLoad = page.call("loadDetail", DAY_A);
  const oldRequest = page.take(`/api/characters/role-a/journals/${DAY_A}`);
  page.set("selectedDay", DAY_B);
  const newLoad = page.call("loadDetail", DAY_B);
  const newRequest = page.take(`/api/characters/role-a/journals/${DAY_B}`);
  oldRequest.resolve(detailResult(DAY_A));
  await oldLoad;
  assert.equal(page.read("detail"), null);
  assert.equal(page.read("detailLoading"), true);
  newRequest.resolve(detailResult(DAY_B));
  await newLoad;
  assert.equal(page.read<{ dayKey: string }>("detail").dayKey, DAY_B);
  page.finish();
}

async function staleHistoryAfterRoleSwitch() {
  const page = harness();
  page.set("selectedDay", DAY_A);
  page.set("detailCharacterId", "role-a");
  page.set("detail", detailResult(DAY_A));
  const oldLoad = page.call("openHistory", "DIARY");
  const oldRequest = page.take(`/api/characters/role-a/journals/${DAY_A}/revisions`);
  page.set("id", "role-b");
  await nextTick();
  const newList = page.take("/api/characters/role-b/journals");
  oldRequest.resolve({ items: [revision()] });
  await oldLoad;
  assert.equal(page.read<unknown[]>("revisions").length, 0);
  assert.equal(page.read("historyOpen"), false);
  newList.resolve({ ...listResult(DAY_B), items: [] });
  await flushMicrotasks();
  page.finish();
}

async function regenerateConfirmationCannotCrossRole() {
  const page = harness();
  page.set("selectedDay", DAY_A);
  page.set("detailCharacterId", "role-a");
  const pending = page.call("regenerate", "DIARY");
  await flushMicrotasks();
  assert.equal(page.requests.length, 0);
  page.set("id", "role-b");
  await nextTick();
  const newList = page.take("/api/characters/role-b/journals");
  page.confirm();
  await pending;
  assert.equal(page.requests.length, 0, "confirmation for the old role must not create a regeneration request");
  newList.resolve({ ...listResult(DAY_B), items: [] });
  await flushMicrotasks();
  page.finish();
}

async function editUsesCapturedRoleAndDoesNotRefreshNewRole() {
  const page = harness();
  page.set("selectedDay", DAY_A);
  page.set("detailCharacterId", "role-a");
  page.set("detail", detailResult(DAY_A));
  page.call("openEdit", "DIARY");
  assert.equal(page.read<{ characterId: string; dayKey: string } | null>("editTarget")?.characterId, "role-a");
  const pending = page.call("saveEdit");
  const patch = page.take(`/api/characters/role-a/journals/${DAY_A}`, "PATCH");
  page.set("id", "role-b");
  await nextTick();
  const newList = page.take("/api/characters/role-b/journals");
  patch.resolve({ ok: true, revision: revision() });
  await pending;
  assert.equal(page.read("editOpen"), false);
  assert.equal(page.messages.length, 0, "an old role's edit must not display a success toast on the new role");
  newList.resolve({ ...listResult(DAY_B), items: [] });
  await flushMicrotasks();
  page.finish();
}

async function restoreConfirmationCannotCrossDay() {
  const page = harness();
  await openFixtureHistory(page, "role-a", DAY_A);
  const pending = page.call("restoreRevision", 1);
  await openFixtureHistory(page, "role-a", DAY_B);
  page.confirm();
  await pending;
  assert.equal(page.requests.length, 0, "restore confirmation must be invalidated after the history target changes");
  page.finish();
}

async function roleSwitchFromLaterPageKeepsFreshSelection() {
  const page = harness();
  page.set("page", 2);
  await nextTick();
  const oldPage = page.take("/api/characters/role-a/journals");
  oldPage.resolve({
    ...listResult(DAY_A),
    page: 2,
    total: 21,
    totalPages: 2,
    hasMore: true,
  });
  await flushMicrotasks();

  page.call("selectDay", DAY_A);
  const oldDetail = page.take(`/api/characters/role-a/journals/${DAY_A}`);
  oldDetail.resolve(detailResult(DAY_A));
  await flushMicrotasks();

  page.set("id", "role-b");
  await nextTick();
  const newList = page.take("/api/characters/role-b/journals");
  assert.equal(newList.options?.query?.page, 1, "切角色后应回到第一页");
  assert.equal(page.requests.length, 0, "角色切换不能再被 page watcher 重复请求");
  newList.resolve(listResult(DAY_B));
  await flushMicrotasks();

  const newDetail = page.take(`/api/characters/role-b/journals/${DAY_B}`);
  newDetail.resolve(detailResult(DAY_B));
  await flushMicrotasks();
  assert.equal(page.read("selectedDay"), DAY_B);
  assert.equal(page.read("detailCharacterId"), "role-b");
  assert.equal(page.read<{ dayKey: string }>("detail").dayKey, DAY_B);
  page.finish();
}

async function monthFilterResetsPaginationAndSelection() {
  const page = harness();
  page.set("page", 2);
  await nextTick();
  const secondPage = page.take("/api/characters/role-a/journals");
  assert.equal(secondPage.options?.query?.page, 2);
  secondPage.resolve({
    ...listResult("2026-10-20"),
    page: 2,
    total: 21,
    totalPages: 2,
    hasMore: true,
  });
  await flushMicrotasks();

  page.call("selectDay", "2026-10-20");
  const oldDetail = page.take("/api/characters/role-a/journals/2026-10-20");
  oldDetail.resolve(detailResult("2026-10-20"));
  await flushMicrotasks();
  assert.equal(page.read("selectedDay"), "2026-10-20");

  page.set("month", "2026-11");
  await nextTick();
  const filtered = page.take("/api/characters/role-a/journals");
  assert.equal(filtered.options?.query?.page, 1, "切换月份必须回到第一页");
  assert.equal(filtered.options?.query?.month, "2026-11");
  filtered.resolve(listResult(DAY_B));
  await flushMicrotasks();

  const newDetail = page.take(`/api/characters/role-a/journals/${DAY_B}`);
  newDetail.resolve(detailResult(DAY_B));
  await flushMicrotasks();
  assert.equal(page.read("selectedDay"), DAY_B, "月份过滤后应自动选中该月份最新的一天");
  assert.equal(page.read<{ dayKey: string }>("detail").dayKey, DAY_B);
  page.finish();
}

async function unmountInvalidatesListRequest() {
  const page = harness();
  const pending = page.call("loadList");
  const request = page.take("/api/characters/role-a/journals");
  page.unmountPage();
  request.resolve(listResult(DAY_A));
  await pending;
  // `items` 是 VM 内部 `ref([])` 建的数组，和宿主的 `[]` 原型不同，deepStrictEqual 会误报；
  // 这里要断言的是「没留下条目」，比长度即可。
  assert.equal((page.read<unknown[]>("items")).length, 0, "过期请求/卸载后不能留下旧条目");
  page.finish();
}

async function restoreHistoryRefreshCannotInvalidateNewRole() {
  for (const oldHistoryFirst of [true, false]) {
    const page = harness();
    page.set("page", 2);
    await nextTick();
    page.take("/api/characters/role-a/journals").resolve({
      ...listResult(DAY_A), page: 2, total: 21, totalPages: 2,
    });
    await flushMicrotasks();
    await openFixtureHistory(page, "role-a", DAY_A);
    const pending = page.call("restoreRevision", 1);
    page.confirm();
    await flushMicrotasks();
    page.take(`/api/characters/role-a/journals/${DAY_A}/restore`, "POST").resolve({ ok: true });
    await flushMicrotasks();
    const oldHistory = page.take(`/api/characters/role-a/journals/${DAY_A}/revisions`);
    assert.equal(page.read("historyLoading"), true);

    page.set("id", "role-b");
    await nextTick();
    assert.equal(page.read("page"), 1);
    assert.equal(page.read("total"), 0);
    assert.equal(page.read("totalPages"), 1);
    assert.equal(page.read("todayKey"), "");
    assert.equal(page.read("selectedDay"), "");
    assert.equal(page.read("detail"), null);
    assert.equal(page.read("historyOpen"), false);
    const newList = page.take("/api/characters/role-b/journals");
    const listSeq = page.sequence("listRequestSeq");
    assert.equal(newList.options?.query?.page, 1);

    if (oldHistoryFirst) {
      oldHistory.resolve({ items: [revision()] });
      await pending;
      assert.equal(page.sequence("listRequestSeq"), listSeq);
      assert.equal(page.read("loading"), true);
    }
    newList.resolve({ ...listResult(DAY_B), total: 43, totalPages: 3 });
    await flushMicrotasks();
    page.take(`/api/characters/role-b/journals/${DAY_B}`).resolve(detailResult(DAY_B, true));
    await flushMicrotasks();
    await loadFixtureHistory(page, "role-b", DAY_B, "HANDBOOK");
    const newTarget = page.read("historyTarget");
    const newHistorySeq = page.sequence("historyRequestSeq");
    const newDetailSeq = page.sequence("detailRequestSeq");

    if (!oldHistoryFirst) {
      oldHistory.reject(new Error("迟到的 A 历史请求失败"));
      await pending;
    }
    assert.equal(page.sequence("listRequestSeq"), listSeq);
    assert.equal(page.sequence("historyRequestSeq"), newHistorySeq);
    assert.equal(page.sequence("detailRequestSeq"), newDetailSeq);
    assert.equal(page.read("total"), 43);
    assert.equal(page.read("totalPages"), 3);
    assert.equal(page.read("page"), 1);
    assert.equal(page.read<{ dayKey: string }[]>("items")[0]?.dayKey, DAY_B);
    assert.equal(page.read<{ dayKey: string }>("detail").dayKey, DAY_B);
    assert.equal(page.read("detailCharacterId"), "role-b");
    assert.equal(page.read("loading"), false);
    assert.equal(page.read("historyOpen"), true);
    assert.equal(page.read("historyTarget"), newTarget);
    assert.equal(page.read<{ id: string }[]>("revisions")[0]?.id, "role-b-HANDBOOK");

    await page.call("loadList", true, "role-a");
    await page.call("loadDetail", DAY_A, "role-a");
    assert.equal(page.sequence("listRequestSeq"), listSeq);
    assert.equal(page.sequence("detailRequestSeq"), newDetailSeq);
    page.finish();
  }
}

async function restoreOnlyRefreshesOriginalHistoryContext() {
  for (const replacement of ["closed", "same-kind", "other-kind", "other-day"] as const) {
    const page = harness();
    await openFixtureHistory(page, "role-a", DAY_A);
    const originalTarget = page.read("historyTarget");
    const pending = page.call("restoreRevision", 1);
    page.confirm();
    await flushMicrotasks();
    const restore = page.take(`/api/characters/role-a/journals/${DAY_A}/restore`, "POST");
    page.set("historyOpen", false);
    const dayKey = replacement === "other-day" ? DAY_B : DAY_A;
    if (replacement !== "closed") {
      await openFixtureHistory(page, "role-a", dayKey, replacement === "other-kind" ? "HANDBOOK" : "DIARY");
    }
    const currentTarget = page.read("historyTarget");
    assert.notEqual(currentTarget, originalTarget);
    const historySeq = page.sequence("historyRequestSeq");
    restore.resolve({ ok: true });
    await flushMicrotasks();
    page.take("/api/characters/role-a/journals").resolve(listResult(dayKey));
    await flushMicrotasks();
    page.take(`/api/characters/role-a/journals/${dayKey}`).resolve(detailResult(dayKey, true));
    await pending;
    assert.equal(page.sequence("historyRequestSeq"), historySeq);
    assert.equal(page.read("historyTarget"), currentTarget);
    assert.equal(page.read("historyOpen"), replacement !== "closed");
    assert.equal(page.read("historyKind"), replacement === "other-kind" ? "HANDBOOK" : "DIARY");
    assert.equal(page.read<{ dayKey: string }>("detail").dayKey, dayKey);
    page.finish();
  }
}

async function staleRestorePostCannotTouchNewRoleHistory() {
  const page = harness();
  await openFixtureHistory(page, "role-a", DAY_A);
  const pending = page.call("restoreRevision", 1);
  page.confirm();
  await flushMicrotasks();
  const oldRestore = page.take(`/api/characters/role-a/journals/${DAY_A}/restore`, "POST");

  page.set("id", "role-b");
  await nextTick();
  page.take("/api/characters/role-b/journals").resolve(listResult(DAY_B));
  await flushMicrotasks();
  page.take(`/api/characters/role-b/journals/${DAY_B}`).resolve(detailResult(DAY_B, true));
  await flushMicrotasks();
  await loadFixtureHistory(page, "role-b", DAY_B, "HANDBOOK");
  const newTarget = page.read("historyTarget");
  const newListSeq = page.sequence("listRequestSeq");
  const newHistorySeq = page.sequence("historyRequestSeq");
  const newRestore = page.call("restoreRevision", 1);

  oldRestore.resolve({ ok: true });
  await pending;
  assert.equal(page.read("restoring"), newTarget);
  assert.equal(page.read("historyTarget"), newTarget);
  assert.equal(page.read("historyOpen"), true);
  assert.equal(page.sequence("listRequestSeq"), newListSeq);
  assert.equal(page.sequence("historyRequestSeq"), newHistorySeq);
  assert.equal(page.messages.length, 0);
  page.cancelConfirmation();
  await newRestore;
  page.finish();
}

async function restoreConfirmationIsSingleFlight() {
  const page = harness();
  await openFixtureHistory(page, "role-a", DAY_A);
  const canceled = page.call("restoreRevision", 1);
  const cancelSeq = page.sequence("restoreRequestSeq");
  assert.equal(page.read("restoring"), page.read("historyTarget"));
  await page.call("restoreRevision", 2);
  assert.equal(page.confirmations.length, 1);
  assert.equal(page.sequence("restoreRequestSeq"), cancelSeq);
  assert.equal(page.requests.length, 0);
  page.cancelConfirmation();
  await canceled;
  assert.equal(page.read("restoring"), null);

  const pending = page.call("restoreRevision", 1);
  const restoreSeq = page.sequence("restoreRequestSeq");
  await page.call("restoreRevision", 2);
  assert.equal(page.confirmations.length, 1);
  page.confirm();
  await flushMicrotasks();
  const restore = page.take(`/api/characters/role-a/journals/${DAY_A}/restore`, "POST");
  assert.deepEqual(restore.options?.body, { kind: "DIARY", version: 1 });
  await page.call("restoreRevision", 2);
  assert.equal(page.sequence("restoreRequestSeq"), restoreSeq);
  assert.equal(page.requests.length, 0);
  assert.equal(page.confirmations.length, 0);

  const target = page.read("historyTarget");
  restore.resolve({ ok: true });
  await flushMicrotasks();
  page.take(`/api/characters/role-a/journals/${DAY_A}/revisions`).resolve({
    items: [{ ...revision(), version: 2 }],
  });
  await flushMicrotasks();
  page.take("/api/characters/role-a/journals").resolve(listResult(DAY_A));
  await flushMicrotasks();
  page.take(`/api/characters/role-a/journals/${DAY_A}`).resolve(detailResult(DAY_A, true));
  await pending;
  assert.equal(page.read("restoring"), null);
  assert.equal(page.read("historyOpen"), true);
  assert.equal(page.read("historyTarget"), target);
  assert.equal(page.read<{ version: number }[]>("revisions")[0]?.version, 2);
  page.finish();
}

async function missingCharacterAndEmptyDayHaveDistinctStates() {
  const page = harness();
  page.set("selectedDay", DAY_A);
  const path = `/api/characters/role-a/journals/${DAY_A}`;
  const response404 = (message: string) => ({
    statusCode: 404, statusMessage: "Not Found", data: { statusCode: 404, statusMessage: message, message },
  });
  for (const [message, unavailable, failed] of [
    ["这一天还没有日记或手账。", false, false],
    ["Not Found", false, true],
    ["角色不存在。", true, false],
  ] as const) {
    const pending = page.call("loadDetail", DAY_A);
    page.take(path).reject(response404(message));
    await pending;
    assert.equal(page.read("detail"), null);
    assert.equal(page.read("characterUnavailable"), unavailable);
    assert.equal(page.read("detailFailed"), failed);
    assert.equal(page.read("detailLoading"), false);
  }
  page.set("id", "role-b");
  await nextTick();
  assert.equal(page.read("characterUnavailable"), false);
  page.take("/api/characters/role-b/journals").reject(response404("角色不存在。"));
  await flushMicrotasks();
  assert.equal(page.read("characterUnavailable"), true);
  assert.equal(page.read("listFailed"), false);
  page.finish(1);
}

for (const test of [
  staleListAfterRoleSwitch,
  staleDetailAfterDaySwitch,
  staleHistoryAfterRoleSwitch,
  regenerateConfirmationCannotCrossRole,
  editUsesCapturedRoleAndDoesNotRefreshNewRole,
  restoreConfirmationCannotCrossDay,
  roleSwitchFromLaterPageKeepsFreshSelection,
  monthFilterResetsPaginationAndSelection,
  unmountInvalidatesListRequest,
  restoreHistoryRefreshCannotInvalidateNewRole,
  restoreOnlyRefreshesOriginalHistoryContext,
  staleRestorePostCannotTouchNewRoleHistory,
  restoreConfirmationIsSingleFlight,
  missingCharacterAndEmptyDayHaveDistinctStates,
]) {
  await test();
  console.log(`PASS ${test.name}`);
}
console.log("journal page async race regressions passed (actual journal.vue handlers and watchers)");
