/**
 * 读取失败不能变成空状态。
 *
 * 覆盖五个状态里的四个（首载失败 / 刷新失败保留旧数据 / 成功无数据 / 重试恢复），
 * 以及用户管理页登录审计单独读取失败的情况。
 * 这里驱动页面脚本，模板条件由同一个状态量决定（listError / *Loaded / rows.length）。
 *
 * C3-a 收尾：本地观察的四个弹窗、网页操作审批弹窗、扮演页对话区。
 * 弹窗开着且没有数据时显示持久错误态，同一错误不再弹 toast；弹窗没开或还有旧数据时照常提示。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse as parseSfc } from "@vue/compiler-sfc";
import { createSystemApi } from "../app/api/system";
import { createRoleplayApi, ROLEPLAY_QQ_COMMANDS } from "../app/api/roleplay";
import { buildPageHarness, flushMicrotasks } from "./lib/page-harness";

const usersPath = "/api/admin/users";
const auditPath = "/api/admin/audit";
const tasksPath = "/api/tasks";

function userPage(total = 20) {
  return {
    items: [{ id: "user-1", username: "u1" }],
    page: 1, pageSize: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)), hasMore: total > 20,
    stats: { total, adminCount: 1, disabledCount: 0 },
  };
}
function auditPage() {
  return { items: [{ id: "audit-1" }], page: 1, pageSize: 10, total: 1, totalPages: 1 };
}
function taskPage() {
  return {
    items: [{ id: "task-1" }],
    page: 1, pageSize: 20, total: 1, totalPages: 1,
    allTotal: 1, stuckCount: 0, oldestStuckAt: null,
    statusCounts: { QUEUED: 1, RUNNING: 0, SUCCEEDED: 0, FAILED: 0, SKIPPED: 0, RETRY_WAIT: 0, CANCELLED: 0 },
  };
}
const failure = (message: string) => ({ data: { statusMessage: message } });

/**
 * 任务页把状态图标放在模块级常量里；harness 会剥掉 import，
 * 这些组件名在沙箱里就是未定义标识符。这里给空对象占位 —— 本测试不校验图标。
 */
const iconStubs = {
  ArrowRight: {}, CircleCheck: {}, CircleClose: {}, Clock: {}, Cpu: {}, Files: {}, Loading: {},
  MagicStick: {}, Refresh: {}, RefreshRight: {}, Remove: {}, Search: {}, Timer: {}, Warning: {},
};

// ── 用户管理：首载失败 ────────────────────────────────────────────
{
  const page = buildPageHarness("../app/pages/users.vue", { globals: { createSystemApi } });
  page.take(usersPath).reject(failure("服务暂时不可用"));
  page.take(auditPath).resolve(auditPage());
  await flushMicrotasks();
  assert.equal(page.read("usersLoaded"), false, "首载失败不能标成已读取");
  assert.equal(page.read<unknown[]>("users").length, 0, "首载失败时列表本来就该是空的");
  assert.match(page.read<string>("usersError"), /服务暂时不可用/, "首载失败要留下错误说明，模板据此给错误块");
  assert.ok(page.read<string>("usersError").length > 0, "错误说明不能是空串");
  page.finish({ allowErrors: true });
}

// ── 用户管理：首载失败后重试成功 ──────────────────────────────────
{
  const page = buildPageHarness("../app/pages/users.vue", { globals: { createSystemApi } });
  page.take(usersPath).reject(failure("服务暂时不可用"));
  page.take(auditPath).resolve(auditPage());
  await flushMicrotasks();
  assert.match(page.read<string>("usersError"), /服务暂时不可用/);

  const retry = page.call("loadUsers");
  page.take(usersPath).resolve(userPage());
  await retry;
  assert.equal(page.read<string>("usersError"), "", "重试成功后错误说明要清掉");
  assert.equal(page.read("usersLoaded"), true, "重试成功后才有资格显示空状态文案");
  assert.equal(page.read<Array<{ id: string }>>("users").length, 1);
  assert.equal(page.read<{ total: number }>("stats").total, 20, "成功读取后统计要更新");
  page.finish({ allowErrors: true });
}

// ── 用户管理：已有数据后刷新失败 ──────────────────────────────────
{
  const page = buildPageHarness("../app/pages/users.vue", { globals: { createSystemApi } });
  page.take(usersPath).resolve(userPage());
  page.take(auditPath).resolve(auditPage());
  await flushMicrotasks();
  assert.equal(page.read<Array<{ id: string }>>("users").length, 1);

  const refresh = page.call("loadUsers");
  page.take(usersPath).reject(failure("刷新失败"));
  await refresh;
  assert.equal(page.read<Array<{ id: string }>>("users").length, 1, "刷新失败必须保留上一次的成功数据");
  assert.equal(page.read<{ total: number }>("stats").total, 20, "刷新失败不能把统计清零");
  assert.match(page.read<string>("usersError"), /刷新失败/, "刷新失败要能标注出来");
  assert.equal(page.read("usersLoaded"), true);
  page.finish({ allowErrors: true });
}

// ── 用户管理：登录审计读取失败（不能显示「还没有登录记录」）───────
{
  const page = buildPageHarness("../app/pages/users.vue", { globals: { createSystemApi } });
  page.take(usersPath).resolve(userPage());
  page.take(auditPath).reject(failure("审计表查询超时"));
  await flushMicrotasks();
  assert.equal(page.read<unknown[]>("auditItems").length, 0);
  assert.equal(page.read("auditLoaded"), false, "审计没读成功，不能当「没有记录」");
  assert.match(page.read<string>("auditError"), /审计表查询超时/, "审计失败要留下错误说明");
  page.finish({ allowErrors: true });
}

// ── 用户管理：审计已有数据后刷新失败，旧记录要留下 ────────────────
{
  const page = buildPageHarness("../app/pages/users.vue", { globals: { createSystemApi } });
  page.take(usersPath).resolve(userPage());
  page.take(auditPath).resolve(auditPage());
  await flushMicrotasks();
  assert.equal(page.read<Array<{ id: string }>>("auditItems").length, 1);

  const refresh = page.call("loadAudit");
  page.take(auditPath).reject(failure("审计刷新失败"));
  await refresh;
  assert.equal(page.read<Array<{ id: string }>>("auditItems").length, 1, "审计刷新失败不能清空已有记录");
  assert.match(page.read<string>("auditError"), /审计刷新失败/);
  page.finish({ allowErrors: true });
}

// ── 任务监控：首载失败 / 刷新失败 / 重试恢复 ──────────────────────
{
  const page = buildPageHarness("../app/pages/tasks.vue", { globals: { createSystemApi, ...iconStubs } });
  page.take(tasksPath).reject(failure("任务接口 503"));
  await flushMicrotasks();
  assert.equal(page.read<unknown[]>("tasks").length, 0, "首载失败时没有任务可显示");
  assert.equal(page.read("tasksLoaded"), false);
  assert.match(page.read<string>("loadError"), /任务接口 503/, "首载失败要给出错误说明");

  const retry = page.call("loadTasks");
  page.take(tasksPath).resolve(taskPage());
  await retry;
  assert.equal(page.read<string>("loadError"), "", "重试成功后错误要清掉");
  assert.equal(page.read("tasksLoaded"), true);
  assert.equal(page.read<Array<{ id: string }>>("tasks").length, 1);
  assert.equal(page.read<{ QUEUED: number }>("statusCounts").QUEUED, 1);

  const refresh = page.call("loadTasks");
  page.take(tasksPath).reject(failure("刷新 503"));
  await refresh;
  assert.equal(page.read<Array<{ id: string }>>("tasks").length, 1, "刷新失败要保留列表");
  assert.equal(page.read<{ QUEUED: number }>("statusCounts").QUEUED, 1, "刷新失败不能把计数清零");
  assert.match(page.read<string>("loadError"), /刷新 503/);
  page.finish({ allowErrors: true });
}

// ── 任务监控：成功读取但没有数据 ─────────────────────────────────
{
  const page = buildPageHarness("../app/pages/tasks.vue", { globals: { createSystemApi, ...iconStubs } });
  page.take(tasksPath).resolve({
    items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, allTotal: 0, stuckCount: 0, oldestStuckAt: null,
    statusCounts: { QUEUED: 0, RUNNING: 0, SUCCEEDED: 0, FAILED: 0, SKIPPED: 0, RETRY_WAIT: 0, CANCELLED: 0 },
  });
  await flushMicrotasks();
  assert.equal(page.read("tasksLoaded"), true, "成功读到空列表才算「没有任务」");
  assert.equal(page.read<string>("loadError"), "", "空列表不是错误");
  assert.equal(page.read<unknown[]>("tasks").length, 0);
  page.finish();
}

{
  const page = buildPageHarness("../app/pages/tasks.vue", { globals: { createSystemApi, ...iconStubs } });
  page.take(tasksPath).resolve({ ...taskPage(), total: 21, totalPages: 2 });
  await flushMicrotasks();
  page.call("changePage", 2);
  page.take(tasksPath).reject(failure("下一页 503"));
  await flushMicrotasks();
  assert.equal(page.read("currentPage"), 1);
  assert.equal(page.read("totalTasks"), 21);
  const retry = page.call("loadTasks");
  const request = page.take(tasksPath);
  assert.equal(request.options?.query?.page, 2);
  request.resolve({ ...taskPage(), total: 21, totalPages: 2, page: 2 });
  await retry;
  assert.equal(page.read("currentPage"), 2);

  page.set("query", "找不到的任务");
  const search = page.call("loadTasks", true, 1);
  const filtered = page.take(tasksPath);
  assert.equal(filtered.options?.query?.q, "找不到的任务");
  filtered.resolve({ ...taskPage(), items: [], total: 0, allTotal: 21 });
  await search;
  assert.equal(page.read("hasFilters"), true);
  assert.equal(page.read("loadError"), "");
  assert.equal(page.read("totalTasks"), 0);
  assert.equal(page.read("allTasksTotal"), 21);
  page.finish();
}

// ── 本地观察：四个弹窗的读取失败 / 重试 / 旧数据 / 关闭时的 toast ─────────
// 页面把状态图标放在模块级 import 里，harness 剥掉 import 后给空对象占位 —— 本测试不校验图标。
const localObserveGlobals = { Document: {}, Folder: {}, Refresh: {}, Search: {} };
const emptyLocalList = { roots: [], entries: [], requests: [], tasks: [] };
/** 初始化链逐环放行：root → roots → list → 待审批 → 网页操作计数 */
async function readyLocalObserve() {
  const page = buildPageHarness("../app/pages/local-observe.vue", { globals: localObserveGlobals });
  page.take("/api/local/observe/root").resolve({ root: "D:/probe", name: "probe", readOnly: false });
  for (const pathname of ["/api/local/observe/roots", "/api/local/observe/list", "/api/local/write-requests", "/api/local/command-requests", "/api/local/browser-requests"]) {
    await flushMicrotasks();
    page.take(pathname).resolve(emptyLocalList);
  }
  await flushMicrotasks();
  assert.deepEqual(page.errors, [], "初始化全部成功时不该有错误提示");
  return page;
}
const localWriteRow = { id: "write-1", status: "PENDING" };
const localCommandRow = { id: "command-1", status: "PENDING" };
const localTaskRow = { id: "task-1" };
const localRootRow = { id: "root-1" };
type LocalPanel = {
  name: string; path: string; open: string; error: string; rows: string; loading: string; visible: string;
  /** 重试 / 列表读取成功时的空响应 */
  empty: Record<string, unknown[]>;
  /** 带一条数据的响应 */
  one: () => Record<string, unknown[]>;
  /** 读取成功一条后，页面会顺着再发的请求（任务档案会读详情）；在等加载函数结束之前放行 */
  followUp?: (page: ReturnType<typeof buildPageHarness>) => Promise<void>;
  /** 加载函数是否会在弹窗没开时被调用（入口徽标）；授权目录和任务档案只会从弹窗打开 */
  hasClosedCall?: boolean;
};
const localPanels: LocalPanel[] = [
  { name: "写审批", path: "/api/local/write-requests", open: "loadWriteRequests", error: "writeError", rows: "writeRequests", loading: "writeLoading", visible: "writeVisible",
    empty: { requests: [] }, one: () => ({ requests: [localWriteRow] }), hasClosedCall: true },
  { name: "命令审批", path: "/api/local/command-requests", open: "loadCommandRequests", error: "commandError", rows: "commandRequests", loading: "commandLoading", visible: "commandVisible",
    empty: { requests: [] }, one: () => ({ requests: [localCommandRow] }), hasClosedCall: true },
  { name: "任务档案", path: "/api/local/tasks", open: "openTasks", error: "tasksError", rows: "tasks", loading: "tasksLoading", visible: "tasksVisible",
    empty: { tasks: [] }, one: () => ({ tasks: [localTaskRow] }),
    followUp: async (page) => {
      await flushMicrotasks();
      page.take("/api/local/tasks/task-1").resolve({ task: { ...localTaskRow, writeRequests: [], evidence: [], steps: [] } });
    } },
  { name: "授权目录", path: "/api/local/roots", open: "openManage", error: "manageError", rows: "manageRoots", loading: "manageLoading", visible: "manageVisible",
    empty: { roots: [] }, one: () => ({ roots: [localRootRow] }) },
];
for (const panel of localPanels) {
  const page = await readyLocalObserve();
  const open = (...args: unknown[]) => page.call(panel.open, ...args);

  // 首次读取失败（弹窗打开）：错误状态落下，loading 收起，同一错误不弹 toast
  let pending = open(...(panel.hasClosedCall ? [true] : []));
  page.take(panel.path).reject(failure(`${panel.name}接口 503`));
  await pending;
  assert.equal(page.read<string>(panel.error), `${panel.name}接口 503`, `${panel.name}：首载失败要留下错误说明`);
  assert.equal(page.read(panel.loading), false, `${panel.name}：失败后 loading 要收起`);
  assert.equal(page.read(panel.visible), true, `${panel.name}：弹窗已打开`);
  assert.deepEqual(page.errors, [], `${panel.name}：弹窗开着且显示错误态时，不重复弹 toast`);

  // 重试成功、数据为空：错误清掉，回到正常空态（空列表不是错误）
  pending = open();
  page.take(panel.path).resolve(panel.empty);
  await pending;
  assert.equal(page.read<string>(panel.error), "", `${panel.name}：重试成功后错误要清掉`);
  assert.equal(page.read<unknown[]>(panel.rows).length, 0, `${panel.name}：成功读到空列表`);
  assert.equal(page.read(panel.loading), false);

  // 有旧数据时刷新失败：列表保留，错误留下，这时弹窗没有错误态可看，照常 toast
  pending = open();
  page.take(panel.path).resolve(panel.one());
  // 任务档案读到一条后会接着读详情；先放行详情，加载函数才会结束
  await panel.followUp?.(page);
  await pending;
  assert.equal(page.read<unknown[]>(panel.rows).length, 1, `${panel.name}：先读到一条`);
  const toastsBefore = page.errors.length;
  pending = open();
  page.take(panel.path).reject(failure(`${panel.name}刷新 503`));
  await pending;
  assert.equal(page.read<unknown[]>(panel.rows).length, 1, `${panel.name}：刷新失败要保留列表`);
  assert.equal(page.read<string>(panel.error), `${panel.name}刷新 503`);
  assert.equal(page.errors.length, toastsBefore + 1, `${panel.name}：有旧数据时没有错误态，刷新失败仍要 toast`);

  // 弹窗没开时读取失败（入口徽标）：没有错误态可看，照常 toast；下次打开会先清空再重读
  if (panel.hasClosedCall) {
    page.set(panel.visible, false);
    pending = open();
    page.take(panel.path).reject(failure(`${panel.name}徽标 503`));
    await pending;
    assert.equal(page.read<string>(panel.error), `${panel.name}徽标 503`);
    assert.equal(page.errors.length, toastsBefore + 2, `${panel.name}：弹窗没开时读取失败仍要 toast`);
    page.set(panel.visible, true);
    pending = open(true);
    assert.equal(page.read<string>(panel.error), "", `${panel.name}：重新打开时先清空旧错误`);
    page.take(panel.path).resolve(panel.empty);
    await pending;
  }
  page.finish({ allowErrors: true });
}

// ── 网页操作审批：列表错误与操作错误相互独立 ─────────────────────────
{
  const page = buildPageHarness("../app/components/BrowserActionDialog.vue", { globals: { defineModel: () => ({ value: true }) } });
  const browserRow = { id: "browser-1", url: "https://example.com/", actions: [], reason: "探针", status: "PENDING", error: null, createdAt: "2026-01-01T00:00:00.000Z" };
  const takeBrowser = (status: string) => page.takeMatching((request) => request.options?.query?.status === status, `browser-requests?status=${status}`);

  let pending = page.call("load");
  takeBrowser("PENDING").reject(failure("网页操作 503"));
  takeBrowser("FILLED").resolve({ requests: [] });
  await pending;
  assert.match(page.read<string>("loadError"), /网页操作 503/, "列表读取失败要落在 loadError");
  assert.equal(page.read<string>("errorText"), "", "列表失败不能写进操作错误");
  assert.equal(page.read("busy"), false);
  assert.equal(page.read<unknown[]>("rows").length, 0);

  pending = page.call("load");
  takeBrowser("PENDING").resolve({ requests: [] });
  takeBrowser("FILLED").resolve({ requests: [] });
  await pending;
  assert.equal(page.read<string>("loadError"), "", "重试成功后错误要清掉");

  // 有旧数据时刷新失败：列表保留
  pending = page.call("load");
  takeBrowser("PENDING").resolve({ requests: [browserRow] });
  takeBrowser("FILLED").resolve({ requests: [] });
  await pending;
  assert.equal(page.read<unknown[]>("rows").length, 1);
  pending = page.call("load");
  takeBrowser("PENDING").reject(failure("网页操作刷新 503"));
  takeBrowser("FILLED").resolve({ requests: [] });
  await pending;
  assert.equal(page.read<unknown[]>("rows").length, 1, "刷新失败要保留列表");
  assert.match(page.read<string>("loadError"), /网页操作刷新 503/);

  // 操作失败只写 errorText，不动列表错误
  pending = page.call("load");
  takeBrowser("PENDING").resolve({ requests: [browserRow] });
  takeBrowser("FILLED").resolve({ requests: [] });
  await pending;
  assert.equal(page.read<string>("loadError"), "");
  pending = page.call("preview", browserRow);
  page.take("/api/local/browser/observe", "POST").reject(failure("预览 503"));
  await pending;
  assert.match(page.read<string>("errorText"), /预览 503/, "预览失败写进操作错误");
  assert.equal(page.read<string>("loadError"), "", "操作失败不能写进列表错误");
  assert.equal(page.read("previewBusy"), "");
  page.finish({ allowErrors: true });
}

// ── 扮演页对话区：读取失败 / 重试 / 过期响应 / 其他操作的顶部提示 ───────────
{
  const page = buildPageHarness("../app/pages/roleplay.vue", {
    globals: {
      createRoleplayApi, ROLEPLAY_QQ_COMMANDS, ElMessageBox: {},
      // 沙箱里没有 Vue 响应式、渲染周期和 Web 全局；这里只验证状态量
      reactive: (value: unknown) => value, nextTick: async () => {}, crypto: globalThis.crypto,
    },
  });
  page.take("/api/roleplay/personas").resolve([{ id: "persona-1", name: "人设" }]);
  await flushMicrotasks();
  page.take("/api/roleplay/sessions").resolve([]);
  await flushMicrotasks();
  const session = (id: string) => ({ id, personaId: "persona-1", title: `存档 ${id}`, messageCount: 0 });
  const detailOf = (id: string) => ({ ...session(id), personaSnapshot: { name: "人设" }, messages: [] });
  page.call("selectPersona", "persona-1");
  page.take("/api/roleplay/sessions").resolve([session("session-1"), session("session-2")]);
  await flushMicrotasks();

  // 首次读取失败：错误留在对话区，不写顶部 alert
  let pending = page.call("openSession", "session-1");
  page.take("/api/roleplay/sessions/session-1").reject(failure("存档接口 503"));
  await pending;
  assert.match(page.read<string>("detailError"), /存档接口 503/, "读取失败要落在对话区");
  assert.equal(page.read("failedSessionId"), "session-1", "记住是哪份存档没读出来");
  assert.equal(page.read<string>("error"), "", "读取失败不重复写顶部 alert");
  assert.equal(page.read("detail"), null);
  assert.equal(page.read("detailLoading"), false);

  // 重试成功：错误清掉，对话读出来（retryDetail 不返回 promise，等一轮微任务再看状态）
  page.call("retryDetail");
  page.take("/api/roleplay/sessions/session-1").resolve(detailOf("session-1"));
  await flushMicrotasks();
  assert.equal(page.read<{ id: string } | null>("detail")?.id, "session-1", "重试要重读原来那份存档");
  assert.equal(page.read<string>("detailError"), "");
  assert.equal(page.read("failedSessionId"), "");

  // 其他操作失败仍然走顶部提示
  page.set("draft", "你好");
  pending = page.call("send");
  page.take("/api/roleplay/sessions/session-1/messages", "POST").reject(failure("模型 503"));
  await pending;
  assert.match(page.read<string>("error"), /模型 503/, "发送失败的提示留在顶部");
  assert.equal(page.read<string>("detailError"), "", "操作失败不写进对话区错误");

  // 过期响应：先点存档一、紧接着点存档二，存档二失败；存档一迟到的成功不能盖掉它
  const first = page.call("openSession", "session-1");
  const second = page.call("openSession", "session-2");
  page.take("/api/roleplay/sessions/session-2").reject(failure("存档二 503"));
  await second;
  page.take("/api/roleplay/sessions/session-1").resolve(detailOf("session-1"));
  await first;
  assert.equal(page.read("detail"), null, "迟到的成功不能顶替当前存档");
  assert.equal(page.read<string>("detailError"), "存档二 503", "迟到的成功不能清掉当前错误");
  assert.equal(page.read("failedSessionId"), "session-2");

  // 过期响应：反过来，存档二成功后，存档一迟到的失败不能污染
  const third = page.call("openSession", "session-1");
  const fourth = page.call("openSession", "session-2");
  page.take("/api/roleplay/sessions/session-2").resolve(detailOf("session-2"));
  await fourth;
  page.take("/api/roleplay/sessions/session-1").reject(failure("迟到的失败"));
  await third;
  assert.equal(page.read<{ id: string } | null>("detail")?.id, "session-2");
  assert.equal(page.read<string>("detailError"), "", "迟到的失败不能盖掉已打开的对话");
  assert.equal(page.read("failedSessionId"), "");

  // 切换存档会清掉上一份的错误；切换人设也清
  pending = page.call("openSession", "session-1");
  page.take("/api/roleplay/sessions/session-1").reject(failure("存档一又失败"));
  await pending;
  assert.equal(page.read("failedSessionId"), "session-1");
  pending = page.call("openSession", "session-2");
  page.take("/api/roleplay/sessions/session-2").resolve(detailOf("session-2"));
  await pending;
  assert.equal(page.read<string>("detailError"), "");
  assert.equal(page.read("failedSessionId"), "");
  page.call("selectPersona", "persona-2");
  page.take("/api/roleplay/sessions").resolve([session("session-3")]);
  await flushMicrotasks();
  pending = page.call("openSession", "session-3");
  page.take("/api/roleplay/sessions/session-3").reject(failure("存档三 503"));
  await pending;
  assert.equal(page.read<string>("detailError"), "存档三 503");
  page.call("selectPersona", "persona-1");
  page.take("/api/roleplay/sessions").resolve([]);
  await flushMicrotasks();
  assert.equal(page.read<string>("detailError"), "", "切换人设要清掉对话区错误");
  assert.equal(page.read("failedSessionId"), "");
  page.unmount();
  page.finish({ allowErrors: true });
}

// ── 首屏骨架的结构（B5-2a）：骨架被删、少画一行、少画入口、写死高度都要能被发现 ─────
/**
 * 这组断言看的是模板结构，不是脚本状态：骨架是纯模板产物，脚本级测试（上面那些）
 * 永远不会因为它被删或画漏而失败。用 Vue 自己的模板解析器读 AST，按类名/标签取值，
 * 不依赖行号，也不断言像素（除了页脚按钮 32px —— 那是 Element Plus 的按钮默认高度，
 * 属于明确的设计约束）。
 */

type Node = { type: number; tag?: string; props?: Array<{ type: number; name?: string; value?: { content?: string }; exp?: { content?: string } }>; children?: Node[]; content?: { content?: string } };
const staticSource = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
function templateAst(relative: string): Node {
  const { descriptor } = parseSfc(staticSource(relative), { filename: relative });
  assert.ok(descriptor.template?.ast, `${relative} 必须有 template`);
  return descriptor.template!.ast as unknown as Node;
}
function elements(node: Node): Node[] {
  const out: Node[] = [];
  const visit = (item: Node) => { for (const child of item.children ?? []) { if (child.type === 1) { out.push(child); visit(child); } else if (child.type === 0) visit(child); } };
  visit(node);
  return out;
}
const nodeClass = (node: Node) => {
  const attr = (node.props ?? []).find((prop) => prop.type === 6 && prop.name === "class");
  return attr?.value?.content ?? "";
};
const hasClass = (node: Node, name: string) => nodeClass(node).split(/\s+/).includes(name);
const directive = (node: Node, name: string) => (node.props ?? []).find((prop) => prop.type === 7 && prop.name === name);
const withClass = (node: Node, name: string) => elements(node).filter((el) => hasClass(el, name));
/** 骨架分支必须是「加载中」那个分支，且条件与预期一字不差 —— 子串匹配会放过 `false && loading` 这种被摘掉的写法 */
function assertLoadingBranch(node: Node, expected: string, label: string) {
  const branch = elements(node).find((el) => [directive(el, "if"), directive(el, "else-if")].some((d) => d?.exp?.content === expected));
  assert.ok(branch, `${label}：找不到条件为 "${expected}" 的骨架分支（骨架被删或被别的条件挡住时首屏不会出现）`);
  return branch!;
}

{
  // goals：骨架是 loading 分支；两张卡；每卡四行文字 + 页脚三个按钮
  const goals = templateAst("../app/pages/growth/goals.vue");
  const list = withClass(goals, "goal-list")[0];
  assert.ok(list, "goals：缺少 .goal-list");
  const skeleton = assertLoadingBranch(list!, "loading", "goals");
  const cardLoop = elements(skeleton).find((el) => directive(el, "for") && hasClass(el, "is-skeleton"));
  assert.ok(cardLoop, "goals：骨架卡必须用 v-for 画");
  assert.equal(directive(cardLoop!, "for")!.exp!.content, "n in 2", "goals：骨架卡张数（补齐四行后取 2，三张会把空结果的落差拉到 460px）");
  const textRows = elements(cardLoop!).filter((el) => hasClass(el, "sk-line"));
  assert.ok(textRows.length >= 4, `goals：骨架卡少画了文字行（当前 ${textRows.length}，真实卡片至少四行：说明 / 原因 / 人工记录 / 进展数）`);
  assert.equal(withClass(cardLoop!, "sk-button").length, 3, "goals：页脚要留三个按钮位");
  assert.equal(withClass(cardLoop!, "sk-stamp").length, 1, "goals：页脚要留版本 / 时间位");
  assert.match(staticSource("../app/pages/growth/goals.vue"), /\.sk-button \{[^}]*height: 32px/, "goals：页脚按钮按默认 32px 对齐");
  const itemLoop = elements(list!).find((el) => directive(el, "for") && !hasClass(el, "is-skeleton") && hasClass(el, "goal-card"));
  assert.ok(itemLoop, "goals：真实卡片列表还在");
  assert.ok(directive(itemLoop!, "else"), "goals：真实卡片必须是骨架的 else 分支（同一时刻只出现一套）");
  assert.equal(elements(skeleton).filter((el) => directive(el, "for")).length, 1, "goals：loading 分支只画卡片骨架，不要混进别的循环");
}

{
  // growth：四个领域入口（等于 domains 的真实条数）、页脚占位、骨架标题不能被 ≤540 的规则藏掉
  const growth = templateAst("../app/pages/growth/index.vue");
  const skeleton = withClass(growth, "overview-loading")[0];
  assert.ok(skeleton, "growth：缺少 .overview-loading 骨架");
  assert.equal(directive(skeleton!, "if")?.exp?.content, "loading", "growth：骨架必须挂在 v-if=\"loading\" 上");
  const domainLoop = withClass(skeleton!, "overview-domain").find((el) => directive(el, "for"));
  assert.ok(domainLoop, "growth：领域入口要用 v-for 画");
  const domainsBlock = staticSource("../app/pages/growth/index.vue").match(/const domains = \[([\s\S]*?)\n\];/)![1];
  const realDomains = (domainsBlock.match(/title:/g) ?? []).length;
  assert.equal(directive(domainLoop!, "for")!.exp!.content, `n in ${realDomains}`, `growth：骨架领域入口数（${realDomains}）必须与真实 domains 一致，少画会漏掉一整排`);
  const footer = withClass(skeleton!, "overview-footer")[0];
  assert.ok(footer, "growth：骨架缺少页脚占位");
  assert.equal(withClass(footer!, "sk-footer-line").length, 2, "growth：页脚占位要左右两段，跟真实页脚一致");
  const heads = withClass(skeleton!, "overview-section-head");
  assert.ok(heads.length >= 4, "growth：骨架的四个分区标题都在");
  for (const head of heads) for (const child of head.children ?? []) assert.notEqual(child.tag, "span", "growth：骨架分区标题不能用 span —— ≤540 的 .overview-section-head>span{display:none} 会把它连标题一起藏掉");
  assert.match(staticSource("../app/pages/growth/index.vue"), /\.overview-section-head>span\{display:none\}/, "growth：那条窄屏隐藏规则本身还在（否则这条断言失去意义）");
  const statNote = withClass(skeleton!, "sk-stat-note")[0];
  assert.equal(statNote?.tag, "p", "growth：数字注释用 <p>，跟真实 .overview-stat p 一起在 ≤540 收掉");
}

{
  // snaps：骨架行必须复用真实行的类和行盒，三枚标签，且不许写死行高
  const snaps = templateAst("../app/components/SnapshotsWorkspace.vue");
  const list = withClass(snaps, "snap-list")[0];
  const skeleton = assertLoadingBranch(list!, "loading && !items.length", "snaps");
  const row = elements(skeleton).find((el) => hasClass(el, "snap-row") && hasClass(el, "is-skeleton"));
  assert.ok(row, "snaps：骨架行要用 .snap-row.is-skeleton（内边距 / 间距都来自真实行）");
  for (const lineBox of ["snap-row-top", "snap-row-period", "snap-row-sum", "snap-row-meta"]) {
    assert.equal(withClass(row!, lineBox).length, 1, `snaps：骨架行缺少真实行盒 .${lineBox}`);
  }
  assert.equal(withClass(row!, "sk-chip").length, 3, "snaps：骨架行要画三枚标签（自动 / 待审核 / 状态），少画就不会像真实行那样换行");
  const css = staticSource("../app/components/SnapshotsWorkspace.vue");
  assert.match(css, /\.snap-row\.is-skeleton\{[^}]*pointer-events/, "snaps：骨架行不可点");
  const skeletonRule = css.match(/\.snap-row\.is-skeleton\{([^}]*)\}/)![1];
  assert.doesNotMatch(skeletonRule, /height:/, "snaps：骨架行不许写死高度——行高由真实行盒和换行决定");
  assert.doesNotMatch(css, /\.sk-row\{height:74px/, "snaps：旧的 74px 灰条规则不能回来");
}

{
  // users：骨架的时间和操作格要带真实类名，窄屏断点才会同时作用于真假两套行
  const users = templateAst("../app/pages/users.vue");
  const skeleton = withClass(users, "tbl-body").find((el) => directive(el, "if")?.exp?.content === "loading && !users.length");
  assert.ok(skeleton, "users：骨架必须挂在 loading && !users.length 上，别的条件会让它不出现在首屏");
  const row = withClass(skeleton!, "tbl-row")[0];
  assert.ok(row && hasClass(row, "is-skeleton"), "users：骨架行仍走 .tbl-row 的五列网格");
  assert.equal(withClass(row!, "time").length, 2, "users：骨架的两个时间格必须带 .time，否则 ≤820 的隐藏规则匹配不到");
  const actions = withClass(row!, "row-actions")[0];
  assert.ok(actions, "users：骨架操作格要包在 .row-actions 里，≤820 才会整行下移");
  assert.ok(withClass(actions!, "sk-actions").length === 1, "users：操作格里要有占位块");
  const css = staticSource("../app/pages/users.vue");
  assert.match(css, /\.tbl-row > \.time \{ display: none; \}/, "users：≤820 隐藏时间列的规则还在（否则上一条断言失去意义）");
  assert.match(css, /\.row-actions \{ grid-column: 1 \/ -1/, "users：≤820 操作格整行的规则还在");
}

console.log("✓ 读取失败状态：首载失败 / 刷新保留 / 分页重试 / 审计失败 / 成功空列表 / 筛选无匹配 / 本地观察四个弹窗 / 网页操作审批 / 扮演页对话区，全部通过");
console.log("✓ 首屏骨架结构：goals 四行文字 + 32px 页脚 / growth 四个领域入口 + 页脚 + 窄屏标题可见 / snaps 真实行盒且不写死高度 / users 时间与操作格带真实类名，全部通过");
