<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { ArrowRight, Calendar, Check, Clock, EditPen, Plus, Refresh } from "@element-plus/icons-vue";
import type { Character } from "~/utils/mock-data";
import { readApiErrorMessage } from "~/utils/api-error";
import {
  createJournalApi,
  type JournalDetail,
  type JournalKind,
  type JournalListItem,
  type JournalRevision,
} from "~/api/journal";

// 标题归顶栏（AppShell 读 route.meta.topbar）；正文不再重复一遍面包屑和说明行。
definePageMeta({
  topbar: {
    title: "日记手账",
    crumbs: [{ label: "工作空间" }],
  },
});

/**
 * 日记 / 手账：同一天的两份独立文本。
 *
 * - 日记：第一人称叙事，读今天经历了什么。
 * - 手账：结构化记录（片段 / 想法 / 一句 / 灵感 / 待续），读今天留下了什么。
 *
 * 两份各自版本、各自编辑/重写；手账的「一句」摘自某一版日记。
 */
const { getJournalDetail, listJournalRevisions, listJournals, regenerateJournal,
  restoreJournalRevision, saveJournalEntry, writeJournalDay } = createJournalApi(useApiRequest());
await useCharacterListData();
const route = useRoute();
const { id } = useCharacterSelection("/journal");

type HandbookSection = { title: string; lines: string[] };
type HistoryTarget = { characterId: string; dayKey: string; kind: JournalKind };

const PAGE_SIZE = 20;
const characters = useCharacterList();
const currentCharacter = computed<Character | null>(
  () => characters.value.find((item) => item.id === id.value) ?? null,
);

const items = ref<JournalListItem[]>([]);
const page = ref(1);
const total = ref(0);
const totalPages = ref(1);
const loading = ref(false);
const listFailed = ref(false);
const characterUnavailable = ref(false);
const month = ref<string | null>("");
const selectedDay = ref("");
const detail = ref<JournalDetail | null>(null);
const detailLoading = ref(false);
const detailFailed = ref(false);
const activeTab = ref<JournalKind>("DIARY");

const writeDay = ref("");
const writeDayTouched = ref(false);
/** 「写日记」浮层：入口在目录标题行，浮层只放日期与确认。 */
const writeOpen = ref(false);
const writing = ref(false);
const regenerating = ref(false);
const journalTimeZone = ref("Asia/Shanghai");
const todayKey = ref("");
const yesterdayKey = ref("");

const editOpen = ref(false);
const editSaving = ref(false);
const editKind = ref<JournalKind>("DIARY");
const form = reactive({ title: "", content: "", thought: "", quote: "", tags: "" });

const historyOpen = ref(false);
const historyLoading = ref(false);
const historyFailed = ref(false);
const historyKind = ref<JournalKind>("DIARY");
const revisions = ref<JournalRevision[]>([]);
const restoring = shallowRef<HistoryTarget | null>(null);
const detailCharacterId = ref("");
const editTarget = ref<{ characterId: string; dayKey: string } | null>(null);
const historyTarget = shallowRef<HistoryTarget | null>(null);

// 每种异步操作独立序号：旧角色/旧日期/旧弹窗的响应不能覆盖当前页面。
let suppressNextPageReload = false;
let listRequestSeq = 0;
let detailRequestSeq = 0;
let historyRequestSeq = 0;
let writeRequestSeq = 0;
let regenerateRequestSeq = 0;
let editRequestSeq = 0;
let restoreRequestSeq = 0;

function markWriteDayTouched(): void {
  writeDayTouched.value = true;
}

/** 拆日期。星期是日历属性，一律用 UTC 构造，避免浏览器本地时区把日期挪一天。 */
function dayParts(dayKey: string): { year: number; month: number; date: number } | null {
  const [year, month, date] = dayKey.split("-").map(Number);
  if (!year || !month || !date) return null;
  return { year, month, date };
}

function weekdayShort(dayKey: string): string {
  const parts = dayParts(dayKey);
  if (!parts) return "";
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.date)).getUTCDay();
  return `周${["日", "一", "二", "三", "四", "五", "六"][weekday]}`;
}

/** 列表左栏只放「日」这个数字，年月交给分组标题，不在每一行重复。 */
function dayNumber(dayKey: string): string {
  return String(dayParts(dayKey)?.date ?? "");
}

function yearMonthLabel(dayKey: string): string {
  const parts = dayParts(dayKey);
  return parts ? `${parts.year} 年 ${parts.month} 月` : dayKey;
}

/** 今天 / 昨天是辅助标记，不替代正式日期。 */
function relativeFlag(dayKey: string): string {
  if (dayKey === todayKey.value) return "今天";
  if (dayKey === yesterdayKey.value) return "昨天";
  return "";
}

function dayLabel(dayKey: string): string {
  if (relativeFlag(dayKey)) return relativeFlag(dayKey);
  const parts = dayParts(dayKey);
  if (!parts) return dayKey;
  return `${parts.month} 月 ${parts.date} 日 · ${weekdayShort(dayKey)}`;
}

/** 版本时间也按角色时区显示，不跟浏览器走。 */
function clockOf(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: journalTimeZone.value,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("month")}-${read("day")} ${read("hour")}:${read("minute")}`;
}

function revisionTypeLabel(type: string): string {
  return {
    AI_GENERATED: "第一次写的",
    AI_REWRITE: "重新写的",
    USER_EDITED: "我改过的",
    RESTORED: "从旧版恢复的",
  }[type] ?? type;
}

function kindLabel(kind: JournalKind): string {
  return kind === "DIARY" ? "日记" : "手账";
}

const readError = readApiErrorMessage;

function journalReadFailure(error: unknown): "missing-day" | "character-unavailable" | "failed" {
  if (error && typeof error === "object" && "statusCode" in error && error.statusCode === 404) {
    // 日记接口用相同的 HTTP 状态返回两类 404，业务消息在响应体内。
    const message = readError(error, "");
    if (message === "这一天还没有日记或手账。") return "missing-day";
    if (message === "角色不存在。") return "character-unavailable";
  }
  return "failed";
}

function markCharacterUnavailable(): void {
  characterUnavailable.value = true;
  historyOpen.value = false;
  editOpen.value = false;
  writeOpen.value = false;
}

/** 手账正文里的 `## 小标题` 拆成栏目；格式被改乱了就退回整段显示。 */
function splitHandbook(content: string): HandbookSection[] | null {
  const sections: HandbookSection[] = [];
  let current: HandbookSection | null = null;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      current = { title: heading[1].trim(), lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) return null;
    current.lines.push(line.replace(/^[-*]\s+/, ""));
  }
  return sections.length ? sections : null;
}

const handbookSections = computed<HandbookSection[] | null>(() => {
  const content = detail.value?.handbook?.content ?? "";
  return content ? splitHandbook(content) : null;
});

type DayGroup = { month: string; label: string; items: JournalListItem[] };

/** 列表按月份分组：跨月的一长串日子混在一起，读不出节奏。 */
const dayGroups = computed<DayGroup[]>(() => {
  const groups: DayGroup[] = [];
  for (const item of items.value) {
    const monthKey = item.dayKey.slice(0, 7);
    let group = groups[groups.length - 1];
    if (!group || group.month !== monthKey) {
      const [year, monthValue] = monthKey.split("-");
      group = { month: monthKey, label: `${year} 年 ${Number(monthValue)} 月`, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
});

/** 页头操作跟着当前 tab 走：一个入口，不再按两份文本各摊一套按钮。 */
const activeRevision = computed<JournalRevision | null>(() => {
  if (!detail.value) return null;
  return activeTab.value === "DIARY" ? detail.value.diary : detail.value.handbook;
});

const activeRevisionCount = computed(() => {
  if (!detail.value) return 0;
  return activeTab.value === "DIARY" ? detail.value.revisionCounts.diary : detail.value.revisionCounts.handbook;
});

async function loadList(keepSelection = false, targetCharacterId = id.value): Promise<void> {
  if (!targetCharacterId || targetCharacterId !== id.value) return;
  const seq = ++listRequestSeq;
  const targetPage = page.value;
  const targetMonth = month.value;
  const isCurrent = () => seq === listRequestSeq && targetCharacterId === id.value
    && targetPage === page.value && targetMonth === month.value;
  listFailed.value = false;
  loading.value = true;
  try {
    const result = await listJournals({
      characterId: targetCharacterId,
      page: targetPage,
      pageSize: PAGE_SIZE,
      ...(targetMonth ? { month: targetMonth } : {}),
    });
    if (!isCurrent()) return;

    characterUnavailable.value = false;
    items.value = result.items;
    total.value = result.total;
    totalPages.value = result.totalPages;
    journalTimeZone.value = result.timeZone || "Asia/Shanghai";
    todayKey.value = result.todayKey || "";
    yesterdayKey.value = result.yesterdayKey || "";
    if (!writeDayTouched.value) writeDay.value = yesterdayKey.value;

    const selectedExists = items.value.some((item) => item.dayKey === selectedDay.value);
    if (!keepSelection && !selectedExists) {
      // 初次进入 / 换角色：默认选最新一天；这里显式加载详情，保证首屏左右两栏完整。
      selectedDay.value = items.value[0]?.dayKey ?? "";
    }
    if (!items.value.length) {
      selectedDay.value = "";
      detailRequestSeq += 1;
      detail.value = null;
      detailCharacterId.value = "";
      detailLoading.value = false;
      detailFailed.value = false;
    } else if (selectedDay.value) {
      await loadDetail(selectedDay.value, targetCharacterId);
    }
  } catch (error) {
    if (!isCurrent()) return;
    items.value = [];
    total.value = 0;
    totalPages.value = 1;
    detailRequestSeq += 1;
    detail.value = null;
    detailCharacterId.value = "";
    detailLoading.value = false;
    detailFailed.value = false;
    if (journalReadFailure(error) === "character-unavailable") {
      markCharacterUnavailable();
    } else {
      listFailed.value = true;
      ElMessage.error("日记/手账读取失败，请检查本地开发服务器日志。");
    }
  } finally {
    if (seq === listRequestSeq && targetCharacterId === id.value) loading.value = false;
  }
}

function selectDay(dayKey: string): void {
  if (!dayKey || dayKey === selectedDay.value) return;
  selectedDay.value = dayKey;
  void loadDetail(dayKey, id.value);
}

async function loadDetail(dayKey: string, targetCharacterId = id.value): Promise<void> {
  if (!targetCharacterId || targetCharacterId !== id.value || !dayKey || dayKey !== selectedDay.value) return;
  const seq = ++detailRequestSeq;
  detailFailed.value = false;
  detailLoading.value = true;
  try {
    const result = await getJournalDetail({ characterId: targetCharacterId, dayKey });
    if (seq !== detailRequestSeq || targetCharacterId !== id.value || dayKey !== selectedDay.value) return;
    detail.value = result;
    detailCharacterId.value = targetCharacterId;
    // 只有一份时默认切到有的那一份，别让人对着空 tab 发呆。
    if (!detail.value.diary && detail.value.handbook) activeTab.value = "HANDBOOK";
    else if (!detail.value.handbook && detail.value.diary) activeTab.value = "DIARY";
  } catch (error) {
    if (seq !== detailRequestSeq || targetCharacterId !== id.value || dayKey !== selectedDay.value) return;
    const failure = journalReadFailure(error);
    detailFailed.value = failure === "failed";
    detail.value = null;
    detailCharacterId.value = "";
    if (failure === "character-unavailable") markCharacterUnavailable();
    else if (detailFailed.value) ElMessage.error("这一天的日记/手账读取失败。");
  } finally {
    if (seq === detailRequestSeq && targetCharacterId === id.value) detailLoading.value = false;
  }
}


async function writeDayNow(target: JournalKind | "BOTH" = "BOTH"): Promise<void> {
  const targetCharacterId = id.value;
  const dayKey = writeDay.value;
  if (!targetCharacterId || writing.value) return;
  if (!dayKey) {
    ElMessage.warning("先选一个日期。");
    return;
  }
  const seq = ++writeRequestSeq;
  const selectionAtStart = selectedDay.value;
  writing.value = true;
  // 按钮点下就收起草稿浮层，进度交给目录标题行的「写日记」按钮。
  writeOpen.value = false;
  try {
    const result = await writeJournalDay({ characterId: targetCharacterId, dayKey, target });
    if (seq !== writeRequestSeq || targetCharacterId !== id.value) return;
    if (result.status === "created") ElMessage.success("写好了。");
    else ElMessage.info(result.reason || "这一天她没写。");
    if (selectedDay.value === selectionAtStart) {
      selectedDay.value = dayKey;
      page.value = 1;
    }
    await loadList(true, targetCharacterId);
  } catch (error) {
    if (seq === writeRequestSeq && targetCharacterId === id.value) ElMessage.error(readError(error));
  } finally {
    if (seq === writeRequestSeq) {
      writing.value = false;
    }
  }
}

/**
 * 空态按钮「让她写这一天」：这一天两份都缺，写一次 BOTH。
 * 只是把选中日期交给 writeDay 再转调 writeDayNow，防乱序 / 换角色的守卫全在它里面。
 */
function writeSelectedDay(): void {
  if (!selectedDay.value) return;
  writeDay.value = selectedDay.value;
  void writeDayNow("BOTH");
}

async function writeCurrent(kind: JournalKind): Promise<void> {
  const targetCharacterId = id.value;
  const dayKey = selectedDay.value;
  if (!targetCharacterId || !dayKey || writing.value) return;
  const seq = ++writeRequestSeq;
  writing.value = true;
  try {
    const result = await writeJournalDay({ characterId: targetCharacterId, dayKey, target: kind });
    if (seq !== writeRequestSeq || targetCharacterId !== id.value) return;
    if (result.status === "created") ElMessage.success(`${kindLabel(kind)}写好了。`);
    else ElMessage.info(result.reason || `这一天她没写${kindLabel(kind)}。`);
    await loadList(true, targetCharacterId);
  } catch (error) {
    if (seq === writeRequestSeq && targetCharacterId === id.value) ElMessage.error(readError(error));
  } finally {
    if (seq === writeRequestSeq) writing.value = false;
  }
}

async function regenerate(kind: JournalKind): Promise<void> {
  const targetCharacterId = id.value;
  const dayKey = selectedDay.value;
  if (!targetCharacterId || !dayKey || regenerating.value) return;
  try {
    await ElMessageBox.confirm(
      `会重新读这一天的对话，写一个新的${kindLabel(kind)}版本；现在这一版仍保留在「历史版本」里。另一份不会动。`,
      `重写${kindLabel(kind)}？`,
      { type: "warning", confirmButtonText: "重写", cancelButtonText: "再想想" },
    );
  } catch {
    return;
  }
  // 确认框等待期间可能切换角色或日期，不能把旧页面的确认带到新角色。
  if (targetCharacterId !== id.value || dayKey !== selectedDay.value) return;
  const seq = ++regenerateRequestSeq;
  regenerating.value = true;
  try {
    const result = await regenerateJournal({ characterId: targetCharacterId, dayKey, kind });
    if (seq !== regenerateRequestSeq || targetCharacterId !== id.value) return;
    if (result.status === "created") ElMessage.success(`${kindLabel(kind)}重写好了。`);
    else ElMessage.info(result.reason || `这一天她没写${kindLabel(kind)}。`);
    await loadList(true, targetCharacterId);
  } catch (error) {
    if (seq === regenerateRequestSeq && targetCharacterId === id.value) ElMessage.error(readError(error));
  } finally {
    if (seq === regenerateRequestSeq) regenerating.value = false;
  }
}

function openEdit(kind: JournalKind): void {
  const revision = kind === "DIARY" ? detail.value?.diary : detail.value?.handbook;
  if (!revision || !detail.value || detailCharacterId.value !== id.value || detail.value.dayKey !== selectedDay.value) return;
  editKind.value = kind;
  editTarget.value = { characterId: id.value, dayKey: detail.value.dayKey };
  form.title = revision.title ?? "";
  form.content = revision.content;
  form.thought = revision.thought ?? "";
  form.quote = revision.quote ?? "";
  form.tags = revision.tags.join("、");
  editOpen.value = true;
}

async function saveEdit(): Promise<void> {
  const target = editTarget.value;
  if (!target || target.characterId !== id.value || editSaving.value) return;
  const seq = ++editRequestSeq;
  const payload = {
    kind: editKind.value,
    title: form.title,
    content: form.content,
    thought: form.thought,
    quote: form.quote,
    tags: form.tags.split(/[、,，]/u).map((tag) => tag.trim()).filter(Boolean),
  };
  editSaving.value = true;
  try {
    await saveJournalEntry({ characterId: target.characterId, dayKey: target.dayKey, ...payload });
    if (seq !== editRequestSeq || target.characterId !== id.value || editTarget.value?.dayKey !== target.dayKey) return;
    editOpen.value = false;
    editTarget.value = null;
    ElMessage.success("保存好了，旧版本还在历史里。");
    await loadList(true, target.characterId);
  } catch (error) {
    if (seq === editRequestSeq && target.characterId === id.value) ElMessage.error(readError(error));
  } finally {
    if (seq === editRequestSeq) editSaving.value = false;
  }
}

async function openHistory(kind: JournalKind): Promise<void> {
  const characterId = id.value;
  const dayKey = selectedDay.value;
  if (!characterId || !dayKey || detailCharacterId.value !== characterId
    || detail.value?.dayKey !== dayKey || kind !== activeTab.value) return;
  const target = { characterId, dayKey, kind };
  historyKind.value = kind;
  historyTarget.value = target;
  historyOpen.value = true;
  await loadHistory(target);
}

function isCurrentHistory(target: HistoryTarget): boolean {
  return historyOpen.value && historyTarget.value === target
    && target.characterId === id.value && target.dayKey === selectedDay.value && target.kind === activeTab.value;
}

async function loadHistory(target: HistoryTarget): Promise<void> {
  if (!isCurrentHistory(target)) return;
  const seq = ++historyRequestSeq;
  const isCurrent = () => seq === historyRequestSeq && isCurrentHistory(target);
  historyLoading.value = true;
  historyFailed.value = false;
  revisions.value = [];
  try {
    const result = await listJournalRevisions(target);
    if (!isCurrent()) return;
    revisions.value = result.items;
  } catch (error) {
    if (!isCurrent()) return;
    historyFailed.value = true;
    ElMessage.error(readError(error));
  } finally {
    if (isCurrent()) historyLoading.value = false;
  }
}

async function restoreRevision(version: number): Promise<void> {
  const target = historyTarget.value;
  if (!target || !isCurrentHistory(target) || restoring.value) return;
  const seq = ++restoreRequestSeq;
  const isCurrent = () => seq === restoreRequestSeq && target.characterId === id.value;
  restoring.value = target;
  try {
    try {
      await ElMessageBox.confirm(
        `会把${kindLabel(target.kind)}换成第 ${version} 版，并记成一个新版本；后面的版本不会消失。另一份不会动。`,
        "恢复这一版？",
        { type: "warning", confirmButtonText: "恢复", cancelButtonText: "取消" },
      );
    } catch {
      return;
    }
    if (!isCurrent() || !isCurrentHistory(target)) return;
    await restoreJournalRevision({ ...target, version });
    if (!isCurrent()) return;
    ElMessage.success("恢复好了，历史里还能看到原来的版本。");
    // 只刷新原抽屉实例。关闭后再打开，即使日期与文本相同，也是新的上下文。
    if (isCurrentHistory(target)) {
      await loadHistory(target);
      if (!isCurrent()) return;
    }
    await loadList(true, target.characterId);
  } catch (error) {
    if (isCurrent()) ElMessage.error(readError(error));
  } finally {
    if (isCurrent()) restoring.value = null;
  }
}

watch(historyOpen, () => {
  if (historyOpen.value) return;
  historyRequestSeq += 1;
  historyTarget.value = null;
  historyLoading.value = false;
  historyFailed.value = false;
  revisions.value = [];
}, { flush: "sync" });
watch([selectedDay, activeTab], () => {
  historyOpen.value = false;
}, { flush: "sync" });

watch(id, () => {
  // 角色切换立即作废旧请求与旧弹窗，避免旧角色的日记/历史留在新角色页面。
  listRequestSeq += 1;
  detailRequestSeq += 1;
  writeRequestSeq += 1;
  regenerateRequestSeq += 1;
  editRequestSeq += 1;
  restoreRequestSeq += 1;
  items.value = [];
  total.value = 0;
  totalPages.value = 1;
  selectedDay.value = "";
  detail.value = null;
  detailCharacterId.value = "";
  if (page.value !== 1) {
    // 角色切换本身会重新加载列表；阻止 page watcher 再用 keepSelection=true 覆盖它。
    suppressNextPageReload = true;
    page.value = 1;
  }
  writeDay.value = "";
  writeDayTouched.value = false;
  writeOpen.value = false;
  journalTimeZone.value = "Asia/Shanghai";
  todayKey.value = "";
  yesterdayKey.value = "";
  historyOpen.value = false;
  editTarget.value = null;
  editOpen.value = false;
  editSaving.value = false;
  writing.value = false;
  regenerating.value = false;
  restoring.value = null;
  loading.value = false;
  listFailed.value = false;
  characterUnavailable.value = false;
  detailLoading.value = false;
  detailFailed.value = false;
  void loadList(false, id.value);
});
watch(page, () => {
  if (suppressNextPageReload) {
    suppressNextPageReload = false;
    return;
  }
  if (page.value < 1) {
    page.value = 1;
    return;
  }
  void loadList(true, id.value);
});
watch(month, () => {
  // 月份过滤改变后，页码与选中日期都应重新定位到该月份的最新一条。
  if (page.value !== 1) {
    suppressNextPageReload = true;
    page.value = 1;
  }
  void loadList(false, id.value);
});
onBeforeUnmount(() => {
  listRequestSeq += 1;
  detailRequestSeq += 1;
  historyRequestSeq += 1;
  writeRequestSeq += 1;
  regenerateRequestSeq += 1;
  editRequestSeq += 1;
  restoreRequestSeq += 1;
});

await loadList();
</script>

<template>
  <div class="page-wrap journal-page">
    <div
      v-if="characterUnavailable"
      class="no-character journal-panel"
      role="status"
    >
      <p class="no-character-title">
        当前角色不可用
      </p>
      <p class="muted-note">
        可以从侧栏重新选择角色，或返回角色管理。
      </p>
      <NuxtLink
        class="meta-link"
        to="/characters"
      >
        返回角色管理
      </NuxtLink>
    </div>
    <div
      v-else-if="!currentCharacter"
      class="no-character journal-panel"
    >
      <p class="no-character-title">
        还没有角色
      </p>
      <p class="muted-note">
        先建一个角色，日记与手账才有归属。
      </p>
    </div>

    <div
      v-else
      class="journal"
    >
      <aside
        class="rail journal-panel"
        aria-labelledby="journal-directory"
      >
        <div class="rail-head">
          <div class="rail-title">
            <h2 id="journal-directory">
              日期目录
            </h2>
            <span class="rail-count">{{ total }} 天</span>
            <el-popover
              v-model:visible="writeOpen"
              placement="bottom-end"
              :width="236"
              trigger="click"
            >
              <template #reference>
                <el-button
                  class="write"
                  type="primary"
                  plain
                  :loading="writing"
                  :icon="Plus"
                >
                  {{ writing ? "正在写…" : "写日记" }}
                </el-button>
              </template>
              <div class="write-pop">
                <div class="write-pop-date">
                  <el-date-picker
                    v-model="writeDay"
                    type="date"
                    value-format="YYYY-MM-DD"
                    aria-label="补写日期"
                    :clearable="false"
                    @change="markWriteDayTouched"
                  />
                </div>
                <el-button
                  type="primary"
                  class="write-pop-go"
                  aria-label="写这一天"
                  :disabled="writing"
                  @click="writeDayNow('BOTH')"
                >
                  <el-icon><Check /></el-icon>
                </el-button>
              </div>
            </el-popover>
          </div>
          <div class="month-field">
            <el-date-picker
              v-model="month"
              type="month"
              value-format="YYYY-MM"
              placeholder="全部月份"
              aria-label="按月份筛选"
              clearable
            />
          </div>
        </div>

        <div class="rail-body">
          <p
            v-if="loading"
            class="rail-state"
            role="status"
          >
            正在读取日期目录…
          </p>
          <p
            v-else-if="listFailed"
            class="rail-state is-error"
            role="status"
          >
            日期目录读取失败。
          </p>
          <p
            v-else-if="!items.length"
            class="rail-state"
          >
            {{ month ? "这个月份没有记录。" : "还没有日记或手账。" }}
          </p>

          <div
            v-for="group in dayGroups"
            :key="group.month"
            class="day-group"
          >
            <h3 class="month-label">
              {{ group.label }}
            </h3>
            <button
              v-for="item in group.items"
              :key="item.id"
              type="button"
              class="day"
              :class="{ 'is-active': item.dayKey === selectedDay }"
              :aria-current="item.dayKey === selectedDay ? 'date' : undefined"
              @click="selectDay(item.dayKey)"
            >
              <span class="day-date">
                <b class="day-num">{{ dayNumber(item.dayKey) }}</b>
                <span class="day-wd">{{ weekdayShort(item.dayKey) }}</span>
              </span>
              <span class="day-body">
                <span class="day-top">
                  <span
                    v-if="relativeFlag(item.dayKey)"
                    class="day-flag"
                  >{{ relativeFlag(item.dayKey) }}</span>
                  <span class="day-marks">
                    <span
                      v-if="item.diaryVersion"
                      class="mark"
                    >日记</span>
                    <span
                      v-if="item.handbookVersion"
                      class="mark"
                    >手账</span>
                    <span
                      v-if="!item.diaryVersion && !item.handbookVersion"
                      class="mark"
                    >未写</span>
                  </span>
                </span>
                <span
                  v-if="item.diaryFirstLine"
                  class="day-excerpt"
                >{{ item.diaryFirstLine }}</span>
                <span
                  v-if="item.handbookQuote"
                  class="day-quote"
                >「{{ item.handbookQuote }}」</span>
              </span>
            </button>
          </div>
        </div>

        <div
          v-if="total > 0"
          class="rail-foot"
        >
          <PagerBar
            :page="page"
            :total-pages="totalPages"
            :total="total"
            :page-size="PAGE_SIZE"
            unit="天"
            flush
            compact
            @update:page="page = $event"
          />
        </div>
      </aside>

      <section
        class="reader journal-panel"
        aria-label="日记手账阅读区"
      >
        <div
          v-if="detailLoading || (loading && !detail && !selectedDay)"
          class="reader-loading"
        >
          <p role="status">
            {{ detailLoading ? "正在读取这一天…" : "正在读取日期目录…" }}
          </p>
          <el-skeleton
            :rows="5"
            aria-hidden="true"
          />
        </div>

        <template v-else-if="detail">
          <header class="reader-head">
            <div class="reader-when">
              <div class="reader-date">
                <h2>
                  <time :datetime="detail.dayKey">{{ yearMonthLabel(detail.dayKey) }} {{ dayNumber(detail.dayKey) }} 日</time>
                </h2>
                <span
                  v-if="relativeFlag(detail.dayKey)"
                  class="day-flag"
                >{{ relativeFlag(detail.dayKey) }}</span>
              </div>
              <p class="reader-sub">
                {{ weekdayShort(detail.dayKey) }}
                <span v-if="detail.updatedAt">· 更新于 <time :datetime="detail.updatedAt">{{ clockOf(detail.updatedAt) }}</time></span>
              </p>
            </div>
            <span
              class="state-chip"
              :class="{ 'is-skip': !detail.diary && !detail.handbook }"
            >{{ detail.diary || detail.handbook ? "已写" : "未写" }}</span>
          </header>

          <div class="reader-bar">
            <div
              class="seg"
              role="group"
              aria-label="日记与手账"
            >
              <button
                type="button"
                class="seg-btn"
                :aria-pressed="activeTab === 'DIARY'"
                @click="activeTab = 'DIARY'"
              >
                日记
                <span
                  v-if="!detail.diary"
                  class="seg-missing"
                >未写</span>
              </button>
              <button
                type="button"
                class="seg-btn"
                :aria-pressed="activeTab === 'HANDBOOK'"
                @click="activeTab = 'HANDBOOK'"
              >
                手账
                <span
                  v-if="!detail.handbook"
                  class="seg-missing"
                >未写</span>
              </button>
            </div>

            <div
              v-if="activeRevision"
              class="ops"
            >
              <el-button
                text
                :icon="Clock"
                @click="openHistory(activeTab)"
              >
                历史版本 <span class="version-count">{{ activeRevisionCount }}</span>
              </el-button>
              <el-button
                text
                :icon="Refresh"
                :loading="regenerating"
                @click="regenerate(activeTab)"
              >
                重写
              </el-button>
              <el-button
                type="primary"
                :icon="EditPen"
                @click="openEdit(activeTab)"
              >
                编辑
              </el-button>
            </div>
          </div>

          <div class="reader-body">
            <div
              v-if="!detail.diary && !detail.handbook"
              class="reader-empty"
            >
              <el-icon
                class="empty-icon"
                aria-hidden="true"
              >
                <Calendar />
              </el-icon>
              <h3>这一天还没有日记或手账</h3>
              <p>
                {{ detail.skipReason || "那天没有可用的对话，也没有留下忆泡。可以让她读一遍那几天的记忆再补写，写不写由她判断。" }}
              </p>
              <el-button
                type="primary"
                :loading="writing"
                @click="writeSelectedDay"
              >
                让她写这一天
              </el-button>
            </div>

            <template v-else-if="activeTab === 'DIARY'">
              <template v-if="detail.diary">
                <article class="sheet">
                  <h3
                    v-if="detail.diary.title"
                    class="sheet-title"
                  >
                    {{ detail.diary.title }}
                  </h3>
                  <div
                    v-if="detail.diary.content"
                    class="sheet-body"
                  >
                    <p
                      v-for="(para, index) in detail.diary.content.split(/\r?\n\s*\r?\n/)"
                      :key="index"
                    >
                      {{ para }}
                    </p>
                  </div>
                </article>
                <footer class="sheet-meta">
                  <div>
                    <p class="sheet-version">
                      第 {{ detail.diary.version }} 版 · {{ revisionTypeLabel(detail.diary.revisionType) }}
                    </p>
                    <p>来源：对话 {{ detail.diary.sources.messages }} 条 · 忆泡 {{ detail.diary.sources.events }} 条</p>
                  </div>
                  <NuxtLink
                    class="meta-link"
                    :to="{ path: '/growth/memory/events', query: { ...route.query, c: id } }"
                  >
                    去看那天的忆泡
                    <el-icon><ArrowRight /></el-icon>
                  </NuxtLink>
                </footer>
              </template>
              <div
                v-else
                class="reader-empty"
              >
                <h3>这一天还没有日记</h3>
                <el-button
                  type="primary"
                  :loading="writing"
                  @click="writeCurrent('DIARY')"
                >
                  写日记
                </el-button>
              </div>
            </template>

            <template v-else>
              <template v-if="detail.handbook">
                <article class="hb">
                  <blockquote
                    v-if="detail.handbook.quote"
                    class="quote-card"
                  >
                    <p class="quote-text">
                      「{{ detail.handbook.quote }}」
                    </p>
                    <p class="quote-note">
                      摘自日记{{ detail.handbook.sourceDiaryVersion ? `第 ${detail.handbook.sourceDiaryVersion} 版` : "正文" }}
                    </p>
                  </blockquote>

                  <template v-if="handbookSections">
                    <section
                      v-for="section in handbookSections"
                      :key="section.title"
                      class="hb-block"
                    >
                      <h3>{{ section.title }}</h3>
                      <ul>
                        <li
                          v-for="(line, index) in section.lines"
                          :key="`${section.title}-${index}`"
                        >
                          {{ line }}
                        </li>
                      </ul>
                    </section>
                  </template>
                  <p
                    v-else
                    class="sheet-body handbook-prose"
                  >
                    {{ detail.handbook.content }}
                  </p>

                  <section
                    v-if="detail.handbook.thought"
                    class="thought"
                  >
                    <h3>今日想法</h3>
                    <p>{{ detail.handbook.thought }}</p>
                  </section>

                  <section
                    v-if="detail.handbook.tags.length"
                    class="handbook-tags"
                  >
                    <h3>标签</h3>
                    <div class="tags">
                      <span
                        v-for="tag in detail.handbook.tags"
                        :key="tag"
                        class="tag"
                      >{{ tag }}</span>
                    </div>
                  </section>
                </article>

                <footer class="sheet-meta">
                  <div>
                    <p class="sheet-version">
                      第 {{ detail.handbook.version }} 版 · {{ revisionTypeLabel(detail.handbook.revisionType) }}
                    </p>
                    <p>来源：对话 {{ detail.handbook.sources.messages }} 条 · 忆泡 {{ detail.handbook.sources.events }} 条</p>
                  </div>
                  <NuxtLink
                    class="meta-link"
                    :to="{ path: '/growth/memory/events', query: { ...route.query, c: id } }"
                  >
                    去看那天的忆泡
                    <el-icon><ArrowRight /></el-icon>
                  </NuxtLink>
                </footer>
              </template>
              <div
                v-else
                class="reader-empty"
              >
                <h3>这一天还没有手账</h3>
                <el-button
                  type="primary"
                  :loading="writing"
                  @click="writeCurrent('HANDBOOK')"
                >
                  写手账
                </el-button>
              </div>
            </template>
          </div>
        </template>

        <div
          v-else
          class="reader-empty reader-placeholder"
        >
          <template v-if="listFailed">
            <div
              role="status"
              class="reader-error"
            >
              <h3>日期目录读取失败</h3>
              <p>可以重新读取当前筛选的日期目录。</p>
            </div>
            <el-button @click="loadList()">
              重新读取目录
            </el-button>
          </template>
          <template v-else-if="detailFailed">
            <div
              role="status"
              class="reader-error"
            >
              <h3>这一天的记录读取失败</h3>
              <p>可以重试，或从目录选择其他日期。</p>
            </div>
            <el-button @click="loadDetail(selectedDay)">
              重新读取正文
            </el-button>
          </template>
          <template v-else>
            <el-icon
              class="empty-icon"
              aria-hidden="true"
            >
              <Calendar />
            </el-icon>
            <h3>{{ selectedDay ? `${dayLabel(selectedDay)}还没有日记或手账` : month ? "这个月份没有记录" : "还没有日记或手账" }}</h3>
            <p>{{ month && !selectedDay ? "清除筛选可查看其他月份，也可以补写某一天。" : "可以从日期目录选择「写日记」，指定日期补写。" }}</p>
            <el-button
              v-if="month && !selectedDay"
              @click="month = null"
            >
              查看全部月份
            </el-button>
          </template>
        </div>
      </section>
    </div>

    <el-dialog
      v-model="editOpen"
      :title="`编辑${kindLabel(editKind)}`"
      width="640px"
    >
      <el-form
        label-width="80px"
        label-position="left"
      >
        <el-form-item
          v-if="editKind === 'DIARY'"
          label="标题"
        >
          <el-input
            v-model="form.title"
            maxlength="120"
            placeholder="可留空"
          />
        </el-form-item>
        <el-form-item label="正文">
          <el-input
            v-model="form.content"
            type="textarea"
            :rows="10"
            :maxlength="editKind === 'DIARY' ? 2000 : 1500"
            show-word-limit
          />
        </el-form-item>
        <template v-if="editKind === 'HANDBOOK'">
          <el-form-item label="今日想法">
            <el-input
              v-model="form.thought"
              type="textarea"
              :rows="3"
              maxlength="300"
              placeholder="可留空"
            />
          </el-form-item>
          <el-form-item label="摘录">
            <el-input
              v-model="form.quote"
              maxlength="120"
              placeholder="必须是日记正文里的原话；留空表示没有"
            />
          </el-form-item>
          <el-form-item label="标签">
            <el-input
              v-model="form.tags"
              maxlength="120"
              placeholder="用、分开；可留空"
            />
          </el-form-item>
        </template>
      </el-form>
      <p class="dialog-note">
        保存会创建新版本，之前的版本可在历史版本中恢复。
      </p>
      <template #footer>
        <el-button @click="editOpen = false">
          取消
        </el-button>
        <el-button
          type="primary"
          :loading="editSaving"
          @click="saveEdit"
        >
          保存为新版本
        </el-button>
      </template>
    </el-dialog>

    <el-drawer
      v-model="historyOpen"
      :title="`${kindLabel(historyKind)}历史版本`"
      size="440px"
      class="journal-history"
    >
      <p
        v-if="historyTarget"
        class="history-date"
      >
        {{ yearMonthLabel(historyTarget.dayKey) }} {{ dayNumber(historyTarget.dayKey) }} 日 · {{ weekdayShort(historyTarget.dayKey) }}
      </p>
      <p
        v-if="historyLoading"
        class="rail-state"
        role="status"
      >
        正在读取历史版本…
      </p>
      <p
        v-else-if="historyFailed"
        class="rail-state is-error"
        role="status"
      >
        历史版本读取失败。请关闭抽屉后重新打开。
      </p>
      <p
        v-else-if="!revisions.length"
        class="rail-state"
      >
        还没有版本。
      </p>
      <ol
        v-else
        class="history-list"
      >
        <li
          v-for="(revision, index) in revisions"
          :key="revision.id"
          class="history-item"
        >
          <div class="history-head">
            <h3 class="history-version">
              第 {{ revision.version }} 版
            </h3>
            <span
              v-if="index === 0"
              class="day-flag"
            >当前版本</span>
          </div>
          <p class="history-meta">
            {{ revisionTypeLabel(revision.revisionType) }} · {{ clockOf(revision.createdAt) }}
          </p>
          <p class="history-preview">
            {{ revision.content.slice(0, 160) || revision.thought || revision.quote || "（空）" }}{{ revision.content.length > 160 ? "…" : "" }}
          </p>
          <el-button
            :loading="restoring === historyTarget"
            :disabled="!!restoring"
            @click="restoreRevision(revision.version)"
          >
            恢复这一版
          </el-button>
        </li>
      </ol>
    </el-drawer>
  </div>
</template>

<style scoped>
.journal-page {
  padding: var(--sp-4) var(--sp-5) var(--sp-6);
}

.journal {
  display: grid;
  max-width: 1440px;
  grid-template-columns: clamp(280px, 22vw, 316px) minmax(0, 1fr);
  align-items: start;
  gap: var(--sp-4);
  margin-inline: auto;
}

.journal-panel { min-width: 0; border-radius: var(--radius); background: var(--surface); }

.rail {
  position: sticky;
  top: calc(var(--topbar-h) + var(--sp-3));
  display: flex;
  max-height: calc(100dvh - var(--topbar-h) - 40px);
  flex-direction: column;
  overflow: hidden;
}
.rail-head {
  display: grid;
  flex: none;
  gap: var(--sp-2);
  padding: var(--sp-4) var(--sp-4) 0;
}
.rail-title { display: flex; align-items: center; gap: var(--sp-2); }
.rail-title h2 { color: var(--text); font-size: 18px; font-weight: 600; line-height: 26px; }
.rail-count { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }
.write.el-button--primary.is-plain {
  --el-button-text-color: var(--brand-strong);
  --el-button-bg-color: var(--surface-2);
  --el-button-border-color: transparent;
  --el-button-hover-text-color: var(--brand-strong);
  --el-button-hover-bg-color: var(--brand-soft);
  --el-button-hover-border-color: transparent;
  margin-left: auto;
}
.month-field :deep(.el-date-editor) { width: 100%; }
.month-field :deep(.el-input__wrapper) { border-radius: var(--radius-sm); box-shadow: none; background: var(--surface-2); }
.month-field :deep(.el-input__wrapper.is-focus) { outline: 2px solid var(--brand-strong); outline-offset: 1px; }
.month-field :deep(.el-input__inner::placeholder) { color: var(--dim); }
.rail-body {
  min-height: 0;
  overflow: auto;
  overscroll-behavior-y: contain;
  scrollbar-width: thin;
  padding: var(--sp-2);
}
.rail-state { padding: var(--sp-3) var(--sp-2); color: var(--dim); font-size: 14px; line-height: 1.6; }
.rail-state.is-error { color: var(--red-text); }
.month-label {
  padding: var(--sp-2) var(--sp-2) var(--sp-1);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 700;
  line-height: 20px;
}
.day-group + .day-group { margin-top: var(--sp-2); }
.day {
  display: grid;
  min-height: 60px;
  width: 100%;
  grid-template-columns: 39px minmax(0, 1fr);
  align-items: center;
  gap: var(--sp-3);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  padding: var(--sp-2);
  text-align: left;
  cursor: pointer;
}
.day + .day { margin-top: 2px; }
.day:hover { background: var(--surface-2); }
.day.is-active { background: var(--brand-soft); }
.day:focus-visible { outline-offset: -2px; }
.day-date {
  display: grid;
  justify-items: center;
  color: var(--dim);
  font-size: 12px;
  line-height: 18px;
}
.day-num {
  color: var(--text);
  font-size: 22px;
  font-weight: 700;
  line-height: 24px;
  font-variant-numeric: tabular-nums;
}
.day.is-active .day-num { color: var(--brand-strong); }
.day-body { display: grid; min-width: 0; gap: 2px; }
.day-top, .day-marks { display: flex; align-items: center; gap: var(--sp-2); }
.mark { color: var(--dim); font-size: 12px; line-height: 20px; }
.day-flag, .tag {
  border-radius: var(--radius-xs);
  background: var(--surface-3);
  padding: 0 6px;
  color: var(--text-2);
  font-size: 12px;
  line-height: 20px;
}
.day-flag { background: var(--brand-soft); color: var(--brand-strong); font-weight: 700; }
.day.is-active .day-flag { background: var(--surface); }
.day-excerpt, .day-quote { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.day-excerpt { color: var(--text-2); font-size: 14px; line-height: 20px; }
.day.is-active .day-excerpt { color: var(--text); font-weight: 600; }
.day-quote { color: var(--dim); font-size: 12px; line-height: 18px; }
.rail-foot { flex: none; border-top: 1px solid var(--line); padding: var(--sp-2) var(--sp-3); }

.reader {
  --reading-width: 640px;
  min-height: 360px;
  padding: var(--sp-5) clamp(20px, 2.1vw, 40px) var(--sp-6);
}
.reader-head, .reader-bar, .reader-body, .reader-loading {
  max-width: var(--reading-width);
  margin-inline: auto;
}
.reader-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); }
.reader-date { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
.reader-date h2 { color: var(--text); font-size: 22px; font-weight: 600; line-height: 1.35; }
.reader-sub { margin-top: var(--sp-1); color: var(--dim); font-size: 12px; line-height: 20px; }
.state-chip {
  flex: none;
  border-radius: var(--radius-xs);
  background: var(--green-soft);
  padding: 2px var(--sp-2);
  color: var(--green);
  font-size: 12px;
  font-weight: 600;
  line-height: 20px;
}
.state-chip.is-skip { background: var(--surface-2); color: var(--dim); }
.reader-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
  margin-top: var(--sp-4);
  border-bottom: 1px solid var(--line);
  padding-bottom: var(--sp-3);
}
.seg {
  display: flex;
  gap: 2px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: 2px;
}
.seg-btn {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: var(--sp-1);
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  padding-inline: var(--sp-3);
  color: var(--text-2);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.seg-btn:hover { background: var(--surface); }
.seg-btn[aria-pressed="true"] { background: var(--brand-soft); color: var(--brand-strong); }
.seg-missing { color: var(--dim); font-size: 12px; font-weight: 400; }
.ops { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
.ops :deep(.el-button) { margin: 0; }
.ops :deep(.el-button.is-text) { padding-inline: var(--sp-2); }
.version-count { margin-left: var(--sp-1); color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }

.reader-body { padding-top: var(--sp-5); overflow-wrap: anywhere; }
.sheet-title { margin-bottom: var(--sp-4); color: var(--text); font-size: 22px; font-weight: 700; line-height: 1.45; }
.sheet-body { color: var(--text-2); font-size: 16px; line-height: 1.95; }
.sheet-body p { white-space: pre-line; }
.sheet-body p + p { margin-top: var(--sp-4); }
.sheet-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2) var(--sp-4);
  margin-top: var(--sp-6);
  border-top: 1px solid var(--line);
  padding-top: var(--sp-3);
  color: var(--dim);
  font-size: 12px;
  line-height: 20px;
}
.sheet-version { color: var(--text-2); font-weight: 600; }
.meta-link { display: inline-flex; align-items: center; gap: var(--sp-1); color: var(--brand-strong); font-size: 12px; font-weight: 600; }
.meta-link:hover { text-decoration: underline; text-underline-offset: 3px; }

.hb { display: grid; gap: var(--sp-4); }
.quote-card {
  border-inline-start: 3px solid var(--brand);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: var(--sp-3) var(--sp-4);
}
.quote-text { color: var(--text); font-size: 18px; font-weight: 600; line-height: 1.7; }
.quote-note { margin-top: var(--sp-1); color: var(--text-2); font-size: 12px; line-height: 20px; }
.hb-block { border-bottom: 1px solid var(--line); padding-bottom: var(--sp-3); }
.hb h3 { margin-bottom: var(--sp-1); color: var(--text); font-size: 14px; font-weight: 700; line-height: 22px; }
.hb-block ul { margin: 0; padding-inline-start: 1.3em; list-style: disc; }
.hb-block li, .thought p { color: var(--text-2); font-size: 16px; line-height: 1.75; }
.hb-block li::marker { color: var(--dim); }
.handbook-prose, .thought p { white-space: pre-line; }
.thought { border-radius: var(--radius); background: var(--surface-2); padding: var(--sp-3) var(--sp-4); }
.tags { display: flex; flex-wrap: wrap; gap: var(--sp-1); }

.reader-empty, .no-character {
  display: flex;
  min-height: 232px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--sp-2);
  text-align: center;
}
.reader-empty h3, .no-character-title { color: var(--text); font-size: 16px; font-weight: 700; }
.reader-empty p { max-width: 380px; color: var(--dim); font-size: 14px; line-height: 1.7; }
.reader-error { display: grid; gap: var(--sp-2); }
.reader-empty :deep(.el-button) { margin-top: var(--sp-1); }
.reader-placeholder { min-height: 300px; }
.empty-icon { color: var(--brand-strong); font-size: 22px; }
.reader-loading { padding-block: var(--sp-4); color: var(--dim); font-size: 14px; }
.reader-loading p { margin-bottom: var(--sp-4); }
.no-character { padding: var(--sp-5); }
.write-pop { display: flex; align-items: center; gap: var(--sp-2); }
.write-pop-date { flex: 1; min-width: 0; }
.write-pop-date :deep(.el-date-editor) { width: 100%; }
.write-pop-go { width: 32px; flex: none; padding: 0; }
.dialog-note { margin-top: var(--sp-2); color: var(--dim); font-size: 12px; line-height: 1.7; }

:global(.el-drawer.journal-history .el-drawer__header) {
  margin-bottom: 0;
  border-bottom: 1px solid var(--line);
  padding: var(--sp-5) var(--sp-5) var(--sp-4);
  color: var(--text);
  font-size: 16px;
  font-weight: 700;
}
:global(.el-drawer.journal-history .el-drawer__body) { padding: var(--sp-4) var(--sp-5) var(--sp-5); }
.history-date { margin-bottom: var(--sp-3); color: var(--dim); font-size: 14px; }
.history-list { display: grid; gap: var(--sp-3); list-style: none; }
.history-item {
  display: grid;
  justify-items: start;
  gap: var(--sp-2);
  border-radius: var(--radius);
  background: var(--surface-2);
  padding: var(--sp-3) var(--sp-4);
  overflow-wrap: anywhere;
}
.history-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
.history-version { color: var(--text); font-size: 14px; font-weight: 700; }
.history-meta { color: var(--dim); font-size: 12px; }
.history-preview { color: var(--text-2); font-size: 14px; line-height: 1.7; }

@media (max-width: 1180px) {
  .journal { grid-template-columns: 272px minmax(0, 1fr); }
}
@media (max-width: 980px) {
  .journal { grid-template-columns: minmax(0, 1fr); }
  .rail { position: static; max-height: none; }
  .rail-body { max-height: 320px; }
}
@media (max-width: 620px) {
  .journal-page { padding-inline: var(--sp-4); }
  .reader { padding: var(--sp-4); }
}
</style>
