/**
 * 读取失败不能变成空状态。
 *
 * 覆盖五个状态里的四个（首载失败 / 刷新失败保留旧数据 / 成功无数据 / 重试恢复），
 * 以及用户管理页登录审计单独读取失败的情况。
 * 这里驱动页面脚本，模板条件由同一个状态量决定（listError / *Loaded / rows.length）。
 */
import assert from "node:assert/strict";
import { createSystemApi } from "../app/api/system";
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

console.log("✓ 读取失败状态：首载失败 / 刷新保留 / 分页重试 / 审计失败 / 成功空列表 / 筛选无匹配，全部通过");
