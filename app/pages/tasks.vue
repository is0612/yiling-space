<script setup lang="ts">
/**
 * 任务监控（后台任务）。
 *
 * 内容排序：① 有没有事要处理（失败/卡住）② 任务清单 ③ 维护动作（扫描 / Worker）。
 * 一屏只有一个筛选入口：带计数的 chips（原来 KPI 四卡 + 状态下拉各筛一遍，两套控件说同一件事）。
 * 表格不用 el-table：七个字段用 CSS grid 排，行就是按钮 —— 点整行开详情，省掉「操作」列。
 *
 * 版面沿用聊天 / 日记手账的桌面工作台：整页是一块定高画布，页头与筛选常驻，
 * 只有列表区自己纵向滚动，分页始终在视野内；宽屏多出来的宽度留给「角色」列，
 * 不再把任务名和周期拉成两片空白。
 */
import type { Component } from "vue";
import {
  ArrowRight, CircleCheck, CircleClose, Clock, Cpu, Files, Loading,
  MagicStick, Refresh, RefreshRight, Remove, Search, Timer, Warning,
} from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { createSystemApi } from "~/api/system";
import { confirmDanger } from "~/utils/confirm-danger";
import { readApiErrorMessage } from "~/utils/api-error";

// 标题与面包屑放顶栏（AppShell 读 route.meta.topbar），正文页头只留说明和动作。
definePageMeta({
  topbar: {
    title: "后台任务",
    crumbs: [{ label: "系统管理" }],
  },
});

const api = createSystemApi(useApiRequest());

type MemoryTask = {
  id: string;
  type: "GENERATE_SNAPSHOT" | "REGENERATE_SNAPSHOT" | "UPDATE_LONG_TERM_MEMORY" | "CLEAN_EXPIRED_MESSAGES" | "EXTRACT_EVENTS" | "GENERATE_JOURNAL";
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "SKIPPED" | "RETRY_WAIT" | "CANCELLED";
  attemptCount: number;
  maxAttempts: number;
  runAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  lastError: string | null;
  startedAt: string | null;
  /** 领取时间（租约起点）。运行中才有值。 */
  lockedAt: string | null;
  /** 服务端按 5 分钟租约算好的结论：运行中 + 已过期 = 没人在回收它。 */
  leaseExpired: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  characterId: string;
  characterName: string;
  cleanupResult: { deletedMessageCount: number | null; cutoff: string | null; recordedAt: string } | null;
};
const tasks = ref<MemoryTask[]>([]);
const totalTasks = ref(0);
const allTasksTotal = ref(0);
const currentPage = ref(1);
const pageSize = ref(20);
const totalPages = ref(1);
const stuckCount = ref(0);
const oldestStuckAt = ref<string | null>(null);
const requestVersion = ref(0);
const statusCounts = ref<Record<MemoryTask["status"], number>>({
  QUEUED: 0, RUNNING: 0, SUCCEEDED: 0, FAILED: 0, SKIPPED: 0, RETRY_WAIT: 0, CANCELLED: 0,
});
const query = ref("");
const statusFilter = ref("ALL");
const loading = ref(true);
/** 至少成功读过一次：用来区分「首次读取失败」和「刷新失败但手里还有旧数据」。 */
const tasksLoaded = ref(false);
const schedulerRunning = ref(false);
const workerRunning = ref(false);
const loadError = ref("");
const detailsOpen = ref(false);
const selectedTask = ref<MemoryTask | null>(null);
const taskActionLoading = ref(false);

const failedCount = computed(() => statusCounts.value.FAILED + statusCounts.value.RETRY_WAIT);
/** 一次都没读成功时，计数是未知而不是 0：chip 上写「—」，别让人以为队列真的是空的。 */
const countsUnknown = computed(() => !tasksLoaded.value && Boolean(loadError.value));
const hasFilters = computed(() => Boolean(query.value) || statusFilter.value !== "ALL");

/**
 * 「运行中」不等于「在跑」：租约 5 分钟没人续，就说明领走它的进程已经退出。
 * 这类任务没人会回收（回收要有人领任务），页面上必须单独指出来，否则只能靠看日志发现。
 */
function isStuck(task: MemoryTask) {
  return task.status === "RUNNING" && task.leaseExpired;
}


/** 计数和筛选合成一行：状态分布就是筛选条件，不需要再排一张 KPI。 */
const statusChips = computed(() => [
  { value: "ALL", label: "全部", count: allTasksTotal.value },
  { value: "QUEUED", label: "待执行", count: statusCounts.value.QUEUED },
  { value: "RUNNING", label: "运行中", count: statusCounts.value.RUNNING },
  { value: "SUCCEEDED", label: "成功", count: statusCounts.value.SUCCEEDED },
  { value: "ISSUES", label: "失败 / 待重试", count: failedCount.value, alert: failedCount.value > 0 },
  { value: "SKIPPED", label: "已跳过", count: statusCounts.value.SKIPPED },
  { value: "CANCELLED", label: "已取消", count: statusCounts.value.CANCELLED },
]);

function resetFilters() {
  query.value = "";
  statusFilter.value = "ALL";
  currentPage.value = 1;
  void loadTasks();
}

function setStatusFilter(value: string) {
  if (statusFilter.value === value && currentPage.value === 1) return;
  statusFilter.value = value;
  currentPage.value = 1;
  void loadTasks();
}

function changePage(value: number) {
  currentPage.value = value;
  void loadTasks();
}

function changePageSize(value: number) {
  pageSize.value = value;
  currentPage.value = 1;
  void loadTasks();
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(query, () => {
  currentPage.value = 1;
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void loadTasks(), 300);
});


function taskTypeText(type: MemoryTask["type"]) {
  const names: Record<MemoryTask["type"], string> = {
    GENERATE_SNAPSHOT: "生成阶段总结",
    REGENERATE_SNAPSHOT: "重新生成总结",
    UPDATE_LONG_TERM_MEMORY: "长期记忆更新",
    CLEAN_EXPIRED_MESSAGES: "清理过期消息",
    EXTRACT_EVENTS: "整理忆泡",
    GENERATE_JOURNAL: "生成日记/手账",
  };
  return names[type] || type;
}

function statusText(status: MemoryTask["status"]) {
  const labels: Record<MemoryTask["status"], string> = {
    QUEUED: "等待执行",
    RUNNING: "运行中",
    SUCCEEDED: "执行成功",
    FAILED: "执行失败",
    SKIPPED: "已跳过",
    RETRY_WAIT: "等待重试",
    CANCELLED: "已取消",
  };
  return labels[status];
}

/** 卡住的运行中任务不写成「运行中」：那个词会让人以为有人正在处理。 */
function statusLabel(task: MemoryTask) {
  return isStuck(task) ? "运行中·卡住" : statusText(task.status);
}

function tone(task: MemoryTask) {
  if (isStuck(task)) return "pill-rose";
  if (task.status === "SUCCEEDED") return "pill-green";
  if (task.status === "FAILED") return "pill-rose";
  // 正常排队是中性色，只有「等待重试」才用琥珀：待执行不是异常，别让它在列表里发黄。
  if (task.status === "RETRY_WAIT") return "pill-amber";
  if (task.status === "RUNNING") return "pill-blue";
  return "pill-gray";
}

/** 每个状态一个固定图标：颜色之外还有形状差异，扫一眼不必逐字读标签。 */
const STATUS_ICONS: Record<MemoryTask["status"], Component> = {
  QUEUED: Clock,
  RUNNING: Loading,
  SUCCEEDED: CircleCheck,
  FAILED: Warning,
  SKIPPED: Remove,
  RETRY_WAIT: RefreshRight,
  CANCELLED: CircleClose,
};
function statusIcon(task: MemoryTask) {
  return isStuck(task) ? Timer : STATUS_ICONS[task.status];
}
/** 只有真正在跑的那个状态转；卡住的转起来像还在干活，与事实相反。 */
function statusIconSpin(task: MemoryTask) {
  return task.status === "RUNNING" && !isStuck(task);
}

/** 「3 小时前领走」这种人话；精确到分钟就够，卡住是按小时算的。 */
function sinceText(value: string | null) {
  if (!value) return "—";
  const started = new Date(value).getTime();
  if (Number.isNaN(started)) return "—";
  const minutes = Math.floor((Date.now() - started) / 60000);
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} 天`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)} 小时`;
  return `${Math.max(1, minutes)} 分钟`;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** 列表里用短格式：任务周期是周级的，年份进不了前 8 个字就别占宽度。 */
function formatShort(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (input: number) => String(input).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function periodText(task: MemoryTask) {
  if (task.type === "CLEAN_EXPIRED_MESSAGES") {
    return task.periodEnd ? `早于 ${formatShort(task.periodEnd)} 的原始消息` : "未指定清理截止时间";
  }
  if (!task.periodStart || !task.periodEnd) return "未指定周期范围";
  return `${formatShort(task.periodStart)} → ${formatShort(task.periodEnd)}`;
}

/** 详情里给完整时间，列表里给短格式 —— 同一份数据两种精度。 */
function periodFull(task: MemoryTask) {
  if (task.type === "CLEAN_EXPIRED_MESSAGES") {
    return task.periodEnd ? `${formatDate(task.periodEnd)} 之前的原始消息` : "未指定清理截止时间";
  }
  if (!task.periodStart || !task.periodEnd) return "未指定周期范围";
  return `${formatDate(task.periodStart)} → ${formatDate(task.periodEnd)}`;
}

/** 只有清理任务有执行结果，单独成列时其余六行都是「—」，所以并进处理范围那一格。 */
function cleanupText(task: MemoryTask) {
  if (task.type !== "CLEAN_EXPIRED_MESSAGES") return "";
  if (task.cleanupResult) return `已删除 ${task.cleanupResult.deletedMessageCount ?? "未知"} 条`;
  return task.status === "SUCCEEDED" ? "审计记录暂不可用" : "";
}

function taskIssueTitle(task: MemoryTask) {
  if (task.status === "SKIPPED") return "跳过原因";
  if (task.status === "RETRY_WAIT") return "最近失败原因";
  if (task.status === "FAILED") return "失败原因";
  return "任务信息";
}

function taskStatusHint(task: MemoryTask) {
  if (task.status === "QUEUED") return "任务已进入持久化队列，等待 Worker 执行。";
  if (task.status === "RUNNING") return "Worker 正在执行该任务；较长的忆泡任务会在每次模型请求前续租，连续 5 分钟没有续期才算卡住。";
  if (task.status === "SUCCEEDED") return "任务已完成，没有记录错误。";
  if (task.status === "SKIPPED") return "该任务没有需要处理的活动，已按规则跳过。";
  if (task.status === "RETRY_WAIT") return "任务执行未成功，系统会在计划时间再次尝试。";
  if (task.status === "CANCELLED") return "任务已取消，历史记录与审计信息会保留。";
  return "该任务已失败，请查看失败原因并在必要时重新入队。";
}

async function loadTasks(allowPageCorrection = true) {
  const version = ++requestVersion.value;
  loading.value = true;
  loadError.value = "";
  try {
    const keyword = query.value.trim();
    const result = await api.listTasks({
      page: currentPage.value,
      pageSize: pageSize.value,
      ...(statusFilter.value !== "ALL" ? { status: statusFilter.value } : {}),
      ...(keyword ? { keyword } : {}),
    });
    if (version !== requestVersion.value) return;
    // 操作任务后筛选结果可能缩小，当前页随之越界；只回退重查一次，避免空页锁死。
    if (allowPageCorrection && result.page > result.totalPages) {
      currentPage.value = result.totalPages;
      await loadTasks(false);
      return;
    }
    tasks.value = result.items;
    totalTasks.value = result.total;
    allTasksTotal.value = result.allTotal;
    currentPage.value = result.page;
    pageSize.value = result.pageSize;
    totalPages.value = result.totalPages;
    stuckCount.value = result.stuckCount;
    oldestStuckAt.value = result.oldestStuckAt;
    statusCounts.value = result.statusCounts;
    tasksLoaded.value = true;
    loadError.value = "";
  } catch (error) {
    if (version !== requestVersion.value) return;
    // 读取失败不清空列表：刷新失败时停在上一份成功结果上，并由模板标出「这次没刷新成功」。
    // 只有从来没读成功过时，统计才归零，避免把上一页的数字留在首屏。
    if (!tasksLoaded.value) {
      totalTasks.value = 0;
      totalPages.value = 1;
      stuckCount.value = 0;
      oldestStuckAt.value = null;
      statusCounts.value = { QUEUED: 0, RUNNING: 0, SUCCEEDED: 0, FAILED: 0, SKIPPED: 0, RETRY_WAIT: 0, CANCELLED: 0 };
    }
    // 服务端的 statusMessage 在 data 里（$fetch 会把响应体包一层），别只看顶层字段。
    loadError.value = readApiErrorMessage(error, "任务列表读取失败。");
    ElMessage.error("真实任务列表读取失败，请确认开发 API 已启用。");
  } finally {
    if (version === requestVersion.value) loading.value = false;
  }
}

async function runScheduler() {
  if (schedulerRunning.value) return;
  schedulerRunning.value = true;
  try {
    const report = await api.runTaskScheduler();
    await loadTasks();
    if (report.jobsQueued > 0) {
      ElMessage.success(`扫描完成：排入 ${report.jobsQueued} 个周期任务，处理 ${report.periodsConsidered} 个到期周期。`);
    } else {
      ElMessage.info("扫描完成，目前没有新的到期周期任务。");
    }
  } catch (error) {
    const message = error && typeof error === "object" && "statusMessage" in error
      ? String(error.statusMessage)
      : error instanceof Error ? error.message : "扫描周期失败。";
    ElMessage.error(message);
  } finally {
    schedulerRunning.value = false;
  }
}

async function runWorker() {
  if (workerRunning.value) return;
  workerRunning.value = true;
  try {
    const result = await api.runTaskWorker();
    await loadTasks();
    if (!result.processed) {
      ElMessage.info(result.message);
    } else if (result.status === "SUCCEEDED") {
      ElMessage.success(result.message || "任务执行完成。");
    } else if (result.status === "SKIPPED") {
      ElMessage.info(result.message || "该周期没有已保存活动，任务已跳过。");
    } else if (result.status === "CANCELLED") {
      ElMessage.info(result.message || "任务已取消。");
    } else {
      ElMessage.warning(result.message);
    }
  } catch (error) {
    const message = error && typeof error === "object" && "statusMessage" in error
      ? String(error.statusMessage)
      : error instanceof Error ? error.message : "执行任务失败。";
    ElMessage.error(message);
  } finally {
    workerRunning.value = false;
  }
}

/** 能不能重新入队 / 取消：模板里原来写了两串长条件，页脚那句提示也就跟着对不上了 */
const canRetry = computed(() => {
  const task = selectedTask.value;
  if (!task) return false;
  // 运行中的任务只在租约过期时放行 —— 没过期就抢，等于和还在写的 Worker 抢同一段数据。
  const statusOk = ["FAILED", "RETRY_WAIT", "CANCELLED"].includes(task.status) || isStuck(task);
  return statusOk
    && ["GENERATE_SNAPSHOT", "REGENERATE_SNAPSHOT", "CLEAN_EXPIRED_MESSAGES", "GENERATE_JOURNAL", "EXTRACT_EVENTS"].includes(task.type);
});
const canCancel = computed(() => !!selectedTask.value && ["QUEUED", "RETRY_WAIT"].includes(selectedTask.value.status));

async function copyTaskId(id: string) {
  try {
    await navigator.clipboard.writeText(id);
    ElMessage.success("已复制完整任务编号。");
  } catch {
    ElMessage.error("复制失败，请手动选择编号复制。");
  }
}

function openDetails(task: MemoryTask) {
  selectedTask.value = task;
  detailsOpen.value = true;
}

function getErrorMessage(error: unknown, fallback: string) {
  return error && typeof error === "object" && "statusMessage" in error
    ? String(error.statusMessage)
    : error instanceof Error ? error.message : fallback;
}

async function retrySelectedTask() {
  const task = selectedTask.value;
  if (!task || taskActionLoading.value) return;
  const stuck = isStuck(task);
  try {
    await ElMessageBox.confirm(
      stuck
        ? `这条任务最后一次续租已是 ${sinceText(task.lockedAt)}前，租约早已过期。放回队列会重置尝试计数，接下来由 Worker 重新执行；审计记录会保留。`
        : "系统会清除本次任务的错误状态和尝试计数，并立即重新排队。历史审计记录会保留。",
      stuck ? "回收卡住的任务" : "重新入队任务",
      { confirmButtonText: stuck ? "回收并重新入队" : "重新入队", cancelButtonText: "取消", type: "warning" },
    );
  } catch {
    return;
  }

  taskActionLoading.value = true;
  try {
    await api.retryTask(task.id);
    await loadTasks();
    selectedTask.value = tasks.value.find((item) => item.id === task.id) ?? null;
    if (!selectedTask.value) {
      detailsOpen.value = false;
      ElMessage.info("任务已更新，并从当前筛选结果移出。");
    } else {
      ElMessage.success(stuck ? "任务已放回队列，等 Worker 跑一次就会执行。" : "任务已重新排队。");
    }
  } catch (error) {
    ElMessage.error(getErrorMessage(error, "任务重新入队失败。"));
  } finally {
    taskActionLoading.value = false;
  }
}

async function cancelSelectedTask() {
  const task = selectedTask.value;
  if (!task || taskActionLoading.value) return;
  // 取消任务不可撤销：焦点默认落在「保留任务」上，确认键用危险色。
  const confirmed = await confirmDanger({
    title: "取消任务",
    message: "这会取消尚未开始执行的任务。运行中的任务不能被强制终止，已完成的历史记录不会删除。",
    confirmText: "确认取消",
    cancelText: "保留任务",
  });
  if (!confirmed) return;

  taskActionLoading.value = true;
  try {
    await api.cancelTask(task.id);
    await loadTasks();
    selectedTask.value = tasks.value.find((item) => item.id === task.id) ?? null;
    if (!selectedTask.value) {
      detailsOpen.value = false;
      ElMessage.info("任务已取消，并从当前筛选结果移出。");
    } else {
      ElMessage.success("任务已取消，审计记录已保留。");
    }
  } catch (error) {
    ElMessage.error(getErrorMessage(error, "取消任务失败。"));
  } finally {
    taskActionLoading.value = false;
  }
}

onMounted(() => void loadTasks());
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
});
</script>

<template>
  <div class="page-wrap tasks-page">
    <PageHeader
      description="持久化任务队列：扫描到期周期、手动跑一次 Worker，处理失败与待重试的任务。"
    >
      <template #actions>
        <button
          type="button"
          class="btn"
          :disabled="loading"
          @click="loadTasks()"
        >
          <el-icon><Refresh /></el-icon>刷新
        </button>
        <button
          type="button"
          class="btn"
          :disabled="workerRunning"
          @click="runWorker"
        >
          <el-icon><Cpu /></el-icon>运行一次 Worker
        </button>
        <button
          type="button"
          class="btn primary"
          :disabled="schedulerRunning"
          @click="runScheduler"
        >
          <el-icon><MagicStick /></el-icon>扫描到期周期
        </button>
      </template>
    </PageHeader>

    <!-- 刷新失败：列表还停在上一份成功结果上，这里只补充说明 + 重试入口 -->
    <div
      v-if="loadError && tasks.length"
      class="notice err"
      role="status"
    >
      <el-icon><Warning /></el-icon>
      <span><strong>这次刷新没成功：</strong>{{ loadError }}下面显示的是上次成功读取的结果。</span>
      <button
        type="button"
        class="notice-retry"
        :disabled="loading"
        @click="loadTasks()"
      >
        重新读取
      </button>
    </div>

    <!-- 两种坏法分开提示：失败有记录可查，卡住则是「没人在跑」—— 都只在真的发生时才出现 -->
    <div
      v-if="(failedCount > 0 && statusFilter !== 'ISSUES') || (stuckCount > 0 && statusFilter !== 'RUNNING')"
      class="alerts"
    >
      <button
        v-if="failedCount > 0 && statusFilter !== 'ISSUES'"
        type="button"
        class="alert-row is-danger"
        @click="setStatusFilter('ISSUES')"
      >
        <el-icon><Warning /></el-icon>
        <span><strong>{{ failedCount }} 项失败或待重试</strong>，点这里只看它们。</span>
        <el-icon class="go">
          <ArrowRight />
        </el-icon>
      </button>

      <button
        v-if="stuckCount > 0 && statusFilter !== 'RUNNING'"
        type="button"
        class="alert-row is-warn"
        @click="setStatusFilter('RUNNING')"
      >
        <el-icon><Warning /></el-icon>
        <span>
          <strong>{{ stuckCount }} 条任务卡在「运行中」</strong>，租约已过期且尚未回收<template v-if="oldestStuckAt">，最早一次租约续期在 {{ sinceText(oldestStuckAt) }}前</template> —— 点这里只看它们。
        </span>
        <el-icon class="go">
          <ArrowRight />
        </el-icon>
      </button>
    </div>

    <section
      class="list-panel"
      aria-label="任务列表"
    >
      <!-- 筛选条：计数 + 状态 + 搜索，一屏只有这一个入口 -->
      <div class="toolbar">
        <div
          class="chips"
          role="group"
          aria-label="按状态筛选"
        >
          <button
            v-for="chip in statusChips"
            :key="chip.value"
            type="button"
            class="chip"
            :aria-pressed="statusFilter === chip.value"
            @click="setStatusFilter(chip.value)"
          >
            {{ chip.label }}<el-icon
              v-if="chip.alert"
              aria-hidden="true"
            >
              <Warning />
            </el-icon>
            <span class="n">{{ countsUnknown ? "—" : chip.count }}</span>
          </button>
        </div>
        <div class="tools">
          <el-input
            v-model="query"
            class="search"
            clearable
            placeholder="搜索角色、类型或编号"
            aria-label="搜索任务"
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
          <button
            v-if="hasFilters"
            type="button"
            class="reset"
            @click="resetFilters"
          >
            重置
          </button>
        </div>
      </div>

      <div class="tbl">
        <div
          class="tbl-head"
          aria-hidden="true"
        >
          <span>任务</span>
          <span>角色</span>
          <span>处理范围</span>
          <span>状态</span>
          <span class="num">尝试</span>
          <span>最近活动</span>
          <span />
        </div>

        <div
          class="tbl-body"
          :aria-busy="loading"
        >
          <template v-if="loading && !tasks.length">
            <div
              v-for="i in 7"
              :key="'sk-' + i"
              class="tbl-row is-skeleton"
            >
              <span class="sk sk-a" />
              <span class="sk sk-b" />
              <span class="sk sk-c" />
              <span class="sk sk-d" />
              <span class="sk sk-e" />
              <span class="sk sk-f" />
              <span />
            </div>
          </template>

          <!-- 首次读取失败：明确说「没读出来」，不给空状态文案，也不留假统计 -->
          <div
            v-else-if="loadError && !tasks.length"
            class="tbl-empty"
            role="status"
          >
            <span class="empty-icon is-error"><el-icon><Warning /></el-icon></span>
            <h3>任务列表读取失败</h3>
            <p>{{ loadError }}</p>
            <p class="empty-hint">
              这不是「没有任务」—— 列表没能读出来。重新读取会再请求一次当前筛选条件。
            </p>
            <button
              type="button"
              class="abtn"
              :disabled="loading"
              @click="loadTasks()"
            >
              重新读取
            </button>
          </div>

          <div
            v-else-if="!tasks.length"
            class="tbl-empty"
          >
            <span class="empty-icon"><el-icon><Files /></el-icon></span>
            <h3>{{ hasFilters ? "没有匹配的任务" : "还没有任务记录" }}</h3>
            <p>
              {{ hasFilters
                ? "换个关键词，或者把状态筛选切回「全部」。"
                : "启用角色的自动归档并到达周期边界后，「扫描到期周期」会在这里排入任务。" }}
            </p>
            <button
              v-if="hasFilters"
              type="button"
              class="abtn"
              @click="resetFilters"
            >
              重置筛选
            </button>
          </div>

          <template v-else>
            <button
              v-for="task in tasks"
              :key="task.id"
              type="button"
              class="tbl-row"
              :aria-label="`${taskTypeText(task.type)}，${task.characterName}，${statusLabel(task)}`"
              @click="openDetails(task)"
            >
              <span class="cell-task">
                <b>{{ taskTypeText(task.type) }}</b>
                <em :title="task.id">#{{ task.id.slice(0, 8) }}</em>
              </span>
              <span class="cell-role">{{ task.characterName }}</span>
              <span class="cell-period">
                {{ periodText(task) }}
                <em v-if="cleanupText(task)">{{ cleanupText(task) }}</em>
              </span>
              <span class="cell-status">
                <span
                  class="pill"
                  :class="tone(task)"
                  :title="isStuck(task) ? `最后一次续租在 ${sinceText(task.lockedAt)}前，租约已过期` : ''"
                >
                  <el-icon
                    class="pill-icon"
                    :class="{ 'is-spin': statusIconSpin(task) }"
                  ><component :is="statusIcon(task)" /></el-icon>{{ statusLabel(task) }}
                </span>
              </span>
              <span class="num">{{ task.attemptCount }} / {{ task.maxAttempts }}</span>
              <span class="time">{{ formatShort(task.updatedAt) }}</span>
              <span class="chev"><el-icon><ArrowRight /></el-icon></span>
            </button>
          </template>
        </div>
      </div>

      <div
        v-if="totalTasks > 0"
        class="pager-bar"
      >
        <span class="pager-summary">
          第 {{ (currentPage - 1) * pageSize + 1 }}–{{ Math.min(currentPage * pageSize, totalTasks) }} 条，共 {{ totalTasks }} 条
          <template v-if="hasFilters">（当前为筛选结果）</template>
        </span>
        <el-pagination
          :current-page="currentPage"
          :page-size="pageSize"
          :page-sizes="[20, 50, 100]"
          :total="totalTasks"
          :disabled="loading"
          background
          layout="sizes, prev, pager, next"
          @current-change="changePage"
          @size-change="changePageSize"
        />
      </div>
    </section>

    <p class="footer-note">
      任务由独立 Worker 消费（「yarn worker:watch」）——没有它在跑，任务只会停在队列里，卡住的任务也没人回收。
      生成总结与长期记忆会调用服务端配置的模型；重新入队与清理结果都会保留审计记录。
    </p>

    <el-dialog
      v-model="detailsOpen"
      title="任务详情"
      width="min(640px, 94vw)"
    >
      <template v-if="selectedTask">
        <div class="d-head">
          <h3>{{ taskTypeText(selectedTask.type) }}</h3>
          <span
            class="pill"
            :class="tone(selectedTask)"
          >
            <el-icon
              class="pill-icon"
              :class="{ 'is-spin': statusIconSpin(selectedTask) }"
            ><component :is="statusIcon(selectedTask)" /></el-icon>{{ statusLabel(selectedTask) }}
          </span>
        </div>
        <p class="d-sub">
          {{ selectedTask.characterName }}
          <span class="sep">·</span>
          <code :title="selectedTask.id">#{{ selectedTask.id.slice(0, 8) }}</code>
          <button
            type="button"
            class="copy-id"
            @click.stop="copyTaskId(selectedTask.id)"
          >
            复制完整编号
          </button>
        </p>

        <div class="d-period">
          <span class="d-k">周期范围</span>
          <span class="d-v">{{ periodFull(selectedTask) }}</span>
        </div>

        <section class="d-section">
          <h4>执行情况</h4>
          <dl class="d-grid">
            <div>
              <dt>尝试次数</dt>
              <dd>{{ selectedTask.attemptCount }} / {{ selectedTask.maxAttempts }}</dd>
            </div>
            <div>
              <dt>计划执行</dt>
              <dd>{{ formatDate(selectedTask.runAt) }}</dd>
            </div>
            <div>
              <dt>开始时间</dt>
              <dd>{{ formatDate(selectedTask.startedAt) }}</dd>
            </div>
            <div>
              <dt>完成时间</dt>
              <dd>{{ formatDate(selectedTask.completedAt) }}</dd>
            </div>
            <div>
              <dt>创建时间</dt>
              <dd>{{ formatDate(selectedTask.createdAt) }}</dd>
            </div>
            <div v-if="selectedTask.lockedAt">
              <dt>最近租约更新时间</dt>
              <dd>
                {{ formatDate(selectedTask.lockedAt) }}
                <span
                  v-if="selectedTask.leaseExpired"
                  class="lease-expired"
                >已过期</span>
              </dd>
            </div>
          </dl>
        </section>

        <!-- 只有清理任务有审计结果，单独成块；其余类型不出现空栏 -->
        <section
          v-if="selectedTask.type === 'CLEAN_EXPIRED_MESSAGES'"
          class="d-section"
        >
          <h4>清理结果</h4>
          <dl class="d-grid">
            <div>
              <dt>已删除消息</dt>
              <dd>
                {{ selectedTask.cleanupResult
                  ? `${selectedTask.cleanupResult.deletedMessageCount ?? "未知"} 条原始消息`
                  : selectedTask.status === "SUCCEEDED" ? "未找到对应审计记录" : "尚无成功清理记录" }}
              </dd>
            </div>
            <div v-if="selectedTask.cleanupResult">
              <dt>审计记录时间</dt>
              <dd>{{ formatDate(selectedTask.cleanupResult.recordedAt) }}</dd>
            </div>
          </dl>
          <p
            v-if="selectedTask.cleanupResult?.cutoff"
            class="d-note"
          >
            截止时间：{{ formatDate(selectedTask.cleanupResult.cutoff) }}
          </p>
        </section>

        <!-- 卡住的租约解释放在失败原因之前：先说明「为什么没人管」，再看上次报错 -->
        <div
          v-if="isStuck(selectedTask)"
          class="d-callout is-lease"
        >
          <el-icon><Timer /></el-icon>
          <p>
            <strong>租约已过期。</strong>
            <template v-if="selectedTask.lockedAt">
              最后一次续租在 {{ sinceText(selectedTask.lockedAt) }}前，任务已可回收。
            </template>
            <template v-else>
              任务处于运行中但没有记录领取时间，租约视为已过期，可以回收。
            </template>
            回收是「有人领任务时顺带做的」，本机没在跑 Worker 就不会发生 —— 点「回收并重新入队」可以立刻放回队列。
          </p>
        </div>

        <div
          v-if="selectedTask.lastError"
          class="d-callout is-error"
        >
          <strong>{{ taskIssueTitle(selectedTask) }}</strong>
          <p>{{ selectedTask.lastError }}</p>
        </div>
        <!-- 卡住的任务已经在上面说清了，不再重复一遍同样的说明 -->
        <p
          v-else-if="!isStuck(selectedTask)"
          class="d-hint"
        >
          {{ taskStatusHint(selectedTask) }}
        </p>
      </template>

      <template #footer>
        <div class="d-foot">
          <span class="d-foot-note">
            {{ canRetry
              ? (selectedTask && isStuck(selectedTask) ? "回收会把租约过期的那条任务放回队列" : "重新入队会清掉错误状态与尝试计数")
              : canCancel ? "只能取消尚未开始执行的任务" : "" }}
          </span>
          <span class="d-foot-actions">
            <el-button
              v-if="canCancel"
              class="d-cancel"
              :loading="taskActionLoading"
              @click="cancelSelectedTask"
            >
              取消任务
            </el-button>
            <el-button
              v-if="canRetry"
              type="primary"
              :loading="taskActionLoading"
              @click="retrySelectedTask"
            >
              <el-icon><Refresh /></el-icon>{{ selectedTask && isStuck(selectedTask) ? "回收并重新入队" : "重新入队" }}
            </el-button>
            <el-button @click="detailsOpen = false">
              关闭
            </el-button>
          </span>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
/* ══════════════════════════════════════════════════════════════
   桌面工作台：整页定高，页头与筛选常驻，列表自己滚。
   全部规则挂在 .tasks-page 下（作用域 + 压过 main.css 的单类规则）。
   ══════════════════════════════════════════════════════════════ */
.page-wrap.tasks-page {
  display: flex;
  height: calc(100dvh - var(--topbar-h));
  min-height: 560px;
  flex-direction: column;
  padding-bottom: var(--sp-4);
}

/* 页头动作：一个主操作（扫描）＋两个中性动作，不并排三个高强调按钮 */
.tasks-page .btn { height: var(--ctl-h); }
.tasks-page .btn.primary { box-shadow: none; }

/* 读取失败条：只在真的失败时出现，不占常态高度 */
.tasks-page .notice { flex: none; }
.notice-retry {
  margin-left: auto;
  align-self: center;
  border: 0;
  border-radius: var(--radius-xs);
  background: var(--surface);
  padding: 4px 10px;
  color: var(--red-text);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.notice-retry:hover { background: var(--surface-2); }
.notice-retry:disabled { color: var(--dim); cursor: default; }

/* ── 告警：失败红、卡住琥珀，两条都是整行按钮 ───────────── */
.alerts {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--sp-2);
  margin-bottom: var(--sp-3);
}
.alert-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: var(--sp-2);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  padding: 9px var(--sp-3);
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
  transition: border-color .14s var(--ease);
}
.alert-row .el-icon { flex: none; font-size: 14px; }
.alert-row strong { font-weight: 700; }
.alert-row.is-danger { background: var(--red-soft); color: var(--red-text); }
.alert-row.is-warn { background: var(--amber-soft); color: var(--amber); }
.alert-row:hover { border-color: currentColor; }
.alert-row:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: 2px; }
.alert-row .go { margin-left: auto; }

/* ── 列表面板：筛选 / 表头 / 滚动区 / 分页四段 ─────────── */
.list-panel {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  border-radius: var(--radius);
  background: var(--surface);
}

.toolbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--sp-3);
  border-bottom: 1px solid var(--line);
  padding: var(--sp-3);
}
.chips { display: flex; min-width: 0; flex: 1; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
.chips .chip { flex: none; }
.chips .el-icon { color: var(--red-text); }
.chips .chip[aria-pressed="true"] .el-icon { color: inherit; }
.tools { display: flex; flex: none; align-items: center; gap: var(--sp-2); }
.search { width: min(280px, 28vw); }
.reset {
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  padding: 4px 6px;
  color: var(--brand-strong);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.reset:hover { background: var(--brand-soft); }

/* 列宽：任务 1.5、范围 1.3、角色按比例给（120px 起，不再把定宽上限写在宽屏前）。
   状态列留 116px：「运行中·卡住」带图标，压到 100px 就会被挤成两行。 */
.tbl {
  --cols: minmax(0, 1.5fr) minmax(120px, 0.65fr) minmax(0, 1.3fr) 116px 58px 100px 16px;
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}
.tbl-head {
  display: grid;
  height: 34px;
  flex: none;
  grid-template-columns: var(--cols);
  align-items: center;
  gap: var(--sp-3);
  border-bottom: 1px solid var(--line);
  padding: 0 var(--sp-3);
  color: var(--dim);
  font-size: 12px;
  font-weight: 600;
}

.tbl-body {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--sp-1) var(--sp-2) var(--sp-2);
}

/* 行是按钮：键盘可达，hover 用软底，不加分隔线（间距已足够分块） */
.tbl-row {
  display: grid;
  width: 100%;
  min-height: 52px;
  grid-template-columns: var(--cols);
  align-items: center;
  gap: var(--sp-3);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  padding: 6px var(--sp-2);
  color: var(--text-2);
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition: background .13s var(--ease);
}
.tbl-row + .tbl-row { margin-top: 2px; }
.tbl-row:hover { background: var(--surface-2); }
.tbl-row:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: -2px; }

.cell-task { display: grid; min-width: 0; gap: 2px; }
.cell-task b {
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 编号是二级信息：12px 静音，不跟任务名抢 */
.cell-task em {
  color: var(--dim);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
  line-height: 18px;
}
.cell-role {
  overflow: hidden;
  color: var(--text-2);
  font-size: 14px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cell-period { min-width: 0; line-height: 20px; overflow-wrap: anywhere; }
.cell-period em {
  display: block;
  margin-top: 2px;
  color: var(--dim);
  font-size: 12px;
  font-style: normal;
  line-height: 18px;
}
.cell-status { min-width: 0; }
.num { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }
.time { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.chev { display: flex; justify-content: flex-end; color: var(--faint); font-size: 14px; }
.tbl-row:hover .chev { color: var(--brand); }

/* 状态药丸：图标 + 文字，颜色之外还有形状差异 */
.pill-icon { flex: none; font-size: 12px; }
.pill-icon.is-spin { animation: pill-spin 2s linear infinite; }
@keyframes pill-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .pill-icon.is-spin { animation: none; }
}

/* ── 骨架 / 空态 ─────────────────────────────────── */
.tbl-row.is-skeleton { cursor: default; }
.tbl-row.is-skeleton:hover { background: transparent; }
.tbl-row.is-skeleton .sk { height: 12px; }
.sk-a { width: 72%; }
.sk-b { width: 56%; }
.sk-c { width: 84%; }
.sk-d { width: 64%; }
.sk-e { width: 40%; }
.sk-f { width: 52%; }

.tbl-empty {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--sp-6) var(--sp-5);
  text-align: center;
}
.tbl-empty .empty-icon.is-error { background: var(--red-soft); color: var(--red); }
.tbl-empty .empty-icon {
  display: grid;
  width: 44px;
  height: 44px;
  margin-bottom: var(--sp-3);
  place-items: center;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 20px;
}
.tbl-empty h3 { margin: 0; color: var(--text); font-size: 16px; font-weight: 700; }
.tbl-empty p { max-width: 440px; margin: var(--sp-2) 0 var(--sp-4); color: var(--dim); font-size: 14px; line-height: 1.75; }
.tbl-empty p.empty-hint { margin-top: calc(var(--sp-2) * -1); color: var(--faint); font-size: 12px; }

.abtn {
  display: inline-flex;
  height: var(--ctl-h);
  align-items: center;
  gap: var(--sp-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: 0 var(--sp-3);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background .14s var(--ease), color .14s var(--ease);
}
.abtn:hover { background: var(--brand-soft); color: var(--brand-strong); }
.abtn:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: 2px; }

/* ── 分页：常驻面板底部，列表滚动时不动 ───────────────── */
.pager-bar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  border-top: 1px solid var(--line);
  padding: var(--sp-2) var(--sp-3);
}
.pager-summary { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }
.pager-bar :deep(.el-pagination) { justify-content: flex-end; }

.tasks-page .footer-note { flex: none; margin-top: var(--sp-3); }

/* ── 详情弹窗 ─────────────────────────────────────── */
.d-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); }
.d-head h3 { margin: 0; color: var(--text); font-size: 18px; font-weight: 700; line-height: 26px; overflow-wrap: anywhere; }
.d-sub { margin: 5px 0 0; color: var(--dim); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.d-sub .sep { margin: 0 5px; color: var(--faint); }
.d-sub code {
  border-radius: var(--radius-xs);
  background: var(--surface-3);
  padding: 1px 5px;
  color: var(--text-2);
  font-family: ui-monospace, Consolas, monospace;
  font-size: 12px;
  user-select: all;
}
/* 「复制完整编号」：和编号同行的轻量文字按钮 —— 浏览器默认按钮（灰底 + outset 边框）
   会在这行里凸出来一块，所以边框/底色全部清掉，只在 hover 时给下划线。 */
.copy-id {
  margin-left: 6px;
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  padding: 0 2px;
  color: var(--brand-strong);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
  cursor: pointer;
}
.copy-id:hover { text-decoration: underline; text-underline-offset: 3px; }
.copy-id:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: 2px; }

.d-period {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-1) var(--sp-3);
  margin-top: var(--sp-4);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: 9px var(--sp-3);
  font-size: 14px;
  line-height: 22px;
}
.d-k { flex: none; color: var(--dim); font-size: 12px; }
.d-v { color: var(--text-2); overflow-wrap: anywhere; }

.d-section { margin-top: var(--sp-4); }
.d-section h4 { margin: 0 0 var(--sp-2); color: var(--text-2); font-size: 12px; font-weight: 700; line-height: 18px; }
.d-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3) var(--sp-5); margin: 0; }
.d-grid dt { color: var(--dim); font-size: 12px; line-height: 18px; }
.d-grid dd {
  margin: 3px 0 0;
  color: var(--text-2);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
/* 租约过期是这一格唯一需要红的信息：它解释「为什么这条任务没人管」 */
.d-grid dd .lease-expired { margin-left: 6px; color: var(--red); font-size: 12px; font-weight: 700; }
.d-note { margin: var(--sp-2) 0 0; color: var(--dim); font-size: 12px; line-height: 18px; }

/* 详情里的两种块：租约琥珀、错误红；正文都比列表大一号，错误要读得下去 */
.d-callout {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-2);
  margin-top: var(--sp-4);
  border-radius: var(--radius-sm);
  padding: var(--sp-3) var(--sp-4);
  font-size: 14px;
  line-height: 1.75;
}
.d-callout .el-icon { margin-top: 3px; flex: none; font-size: 14px; }
.d-callout p { margin: 0; overflow-wrap: anywhere; }
.d-callout.is-lease { background: var(--amber-soft); color: var(--amber); }
.d-callout.is-error { display: block; background: var(--red-soft); color: var(--red-text); }
.d-callout.is-error strong { display: block; margin-bottom: var(--sp-1); font-size: 14px; font-weight: 700; }
.d-callout.is-error p { white-space: pre-wrap; }

.d-hint { margin: var(--sp-4) 0 0; color: var(--dim); font-size: 14px; line-height: 1.75; }

.d-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); }
.d-foot-note { color: var(--dim); font-size: 12px; text-align: left; }
.d-foot-actions { display: flex; flex: none; align-items: center; }
/* 取消是低强调的危险动作：文字红、底透明，最终确认仍在 MessageBox 里 */
.d-foot-actions .d-cancel {
  --el-button-text-color: var(--red-text);
  --el-button-hover-text-color: var(--red);
  --el-button-hover-bg-color: var(--red-soft);
}

/* ── 自适应：只服务桌面窄窗，不做手机布局 ───────────── */
@media (max-width: 1360px) {
  /* 1280 宽度放不下「七个计数 chip + 搜索」一行：chip 独占一行，搜索落到第二行，
     比让 chip 折成「已取消」孤零零一行更好认 */
  .toolbar { flex-wrap: wrap; row-gap: var(--sp-2); }
  .chips { flex: 1 1 100%; }
  /* 搜索落到第二行时靠右，与宽屏那一行里搜索的位置对齐 */
  .tools { flex: 1 1 100%; justify-content: flex-end; }
  .search { width: auto; max-width: 420px; flex: 1 1 auto; }
}
@media (max-width: 1180px) {
  /* 少掉「最近活动」和箭头，其余六列按比例收，任务名仍完整 */
  .tbl { --cols: minmax(0, 1.4fr) minmax(110px, 160px) minmax(0, 1.2fr) 112px 54px 92px; }
  .tbl-head > span:last-child,
  .tbl-row .chev { display: none; }
}
@media (max-width: 960px) {
  .tbl-head > span:last-child,
  .tbl-head > span:nth-child(6),
  .tbl-row .chev,
  .tbl-row .time { display: none; }
  .tbl { --cols: minmax(0, 1.4fr) minmax(100px, 150px) minmax(0, 1.2fr) 104px 52px; }
  .d-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
