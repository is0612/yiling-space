<script setup lang="ts">
import { ArrowDown, CopyDocument, Cpu, Promotion, Search, Warning } from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { Character } from "~/utils/mock-data";
import { createChatSessionState } from "~/utils/chat-session-state";
import {
  createChatApi,
  type ChatCharacter,
  type ChatMessage,
  type ConversationSummary,
} from "~/api/chat";

// 标题与面包屑放顶栏（AppShell 读 route.meta.topbar）
definePageMeta({
  topbar: {
    title: "聊天",
    crumbs: [{ label: "工作空间" }],
  },
});

const route = useRoute();
const { isAdmin } = useAuthSession();
// setup 里同步捕获本次 SSR 的请求实例，之后在事件回调里复用。
const chatApi = createChatApi(useApiRequest());
const characters = useCharacterList();
const characterListError = useCharacterListError();
await useCharacterListData();

/** 菜单页：当前角色由 ?c= 决定，选择和 /memory 共用一份 cookie */
const { id } = useCharacterSelection("/chat");

/** 角色列表里的头像 / 状态 / 名字（比聊天接口返回的更全，头像只有列表里有） */
const current = computed<Character | null>(
  () => characters.value.find((item) => item.id === id.value) ?? null,
);
const characterInitial = computed(() => current.value?.avatar || "忆");

const character = ref<ChatCharacter | null>(null);
const modelConfigured = ref(false);
const conversations = ref<ConversationSummary[]>([]);
const conversationView = ref<"ACTIVE" | "ARCHIVED">("ACTIVE");
const conversationSearchDraft = ref("");
const conversationSearch = ref("");
const conversationId = ref<string | null>(null);
const messages = ref<ChatMessage[]>([]);
/** 记忆来源默认收起：每条回复都挂一块面板会把对话本身挤掉 */
const expandedSources = ref<string[]>([]);
const draft = ref("");
const loading = ref(false);
const historyError = ref("");
const sendError = ref("");
// 只有当前角色、归档筛选和搜索词对应的结果才显示。
const historyFor = ref<ReturnType<typeof requestContext> | null>(null);
const historyVisible = computed(() => {
  const loaded = historyFor.value;
  return Boolean(loaded && loaded.characterId === id.value
    && loaded.view === conversationView.value && loaded.search === conversationSearch.value);
});
const visibleCharacter = computed(() => character.value?.id === id.value ? character.value : null);
const sending = ref(false);
const pendingRequestKey = ref<string | null>(null);
const pendingRequestContent = ref<string | null>(null);
const pendingRequestConversationId = ref<string | null>(null);
const pendingRequestLocalTaskId = ref<string | null>(null);
const continuation = ref<{ id: string; message: string; conversationId: string; characterId: string } | null>(null);
const exporting = ref(false);
const chatSessionState = createChatSessionState();
const messagePanel = ref<HTMLElement | null>(null);
const activeConversation = computed(() => conversations.value.find((item) => item.id === conversationId.value) ?? null);
/** 角色给你的称呼：空 = 没设，不显示这句提示 */
const addressNote = computed(() => {
  const address = (current.value?.userAddress ?? "").trim();
  return address ? `她会叫你「${address}」 · ` : "";
});
const canSend = computed(() => Boolean(draft.value.trim()) && modelConfigured.value && conversationView.value === "ACTIVE" && !sending.value);

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "statusMessage" in error) return String(error.statusMessage);
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** 记忆分类代码 → 中文标签：来源面板不该把 FACT / PREFERENCE 直接摆给用户看 */
const MEMORY_CATEGORY_LABELS: Record<string, string> = {
  FACT: "事实",
  PREFERENCE: "偏好",
  RELATIONSHIP: "关系",
  COMMITMENT: "约定",
  GOAL: "目标",
  EVENT: "事件",
  SUMMARY: "总结",
  OTHER: "其他",
};
function categoryLabel(value: string): string {
  return MEMORY_CATEGORY_LABELS[value] || value;
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "尚无消息";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

async function scrollToLatest() {
  await nextTick();
  if (messagePanel.value) messagePanel.value.scrollTop = messagePanel.value.scrollHeight;
}

function openModelSettings() {
  if (!id.value) return;
  navigateTo("/characters/" + id.value + "/settings/model?from=chat");
}

/** 换角色等于换一整套会话：清干净再拉，别让上一个角色的会话/草稿串过来 */
function requestContext(overrides: Partial<{
  characterId: string;
  conversationId: string | null;
  view: "ACTIVE" | "ARCHIVED";
  search: string;
}> = {}) {
  return {
    characterId: overrides.characterId ?? id.value,
    conversationId: overrides.conversationId === undefined ? conversationId.value : overrides.conversationId,
    view: overrides.view ?? conversationView.value,
    search: overrides.search ?? conversationSearch.value,
  };
}

async function loadCharacter(ticket: ReturnType<typeof chatSessionState.begin>) {
  const targetCharacterId = ticket.context.characterId;
  if (!targetCharacterId) return;
  const result = await chatApi.getCharacter(targetCharacterId);
  if (chatSessionState.isCurrent(ticket, requestContext())) character.value = result;
}

async function copyMessage(content: string) {
  try {
    await navigator.clipboard.writeText(content);
    ElMessage.success("回复已复制。");
  } catch {
    ElMessage.error("复制失败，请检查浏览器剪贴板权限。");
  }
}

async function renameConversation(item: ConversationSummary) {
  if (sending.value) return;
  const characterId = id.value;
  let title: string;
  try {
    const result = await ElMessageBox.prompt("输入新的会话标题（最多 255 个字符）。", "重命名会话", {
      inputValue: item.title,
      inputValidator: (value) => {
        if (!value.trim()) return "标题不能为空。";
        if (value.trim().length > 255) return "标题不能超过 255 个字符。";
        return true;
      },
      confirmButtonText: "保存标题",
      cancelButtonText: "取消",
    });
    title = result.value.trim();
  } catch {
    return;
  }
  if (!title || title === item.title || id.value !== characterId) return;
  try {
    const updated = await chatApi.updateConversation({
      characterId,
      conversationId: item.id,
      title,
    });
    if (id.value !== characterId) return;
    conversations.value = conversations.value.map((entry) => entry.id === updated.id
      ? { ...entry, title: updated.title, updatedAt: updated.updatedAt }
      : entry);
    ElMessage.success("会话标题已更新，并已记录审计日志。");
  } catch (error) {
    ElMessage.error(getErrorMessage(error, "重命名会话失败。"));
  }
}

async function loadHistory(ticket: ReturnType<typeof chatSessionState.begin>, requestedId?: string | null) {
  const context = ticket.context;
  if (!context.characterId) return;
  const data = await chatApi.listHistory({
    characterId: context.characterId,
    status: context.view,
    conversationId: requestedId,
    search: context.search,
  });
  if (!chatSessionState.isCurrent(ticket, requestContext())) return;
  historyFor.value = context;
  modelConfigured.value = data.modelConfigured;
  conversations.value = data.conversations;
  conversationId.value = data.selectedConversationId;
  messages.value = data.messages;
  expandedSources.value = [];
  await scrollToLatest();
}

async function reload() {
  if (!id.value) return;
  historyError.value = "";
  sendError.value = "";
  conversationView.value = route.query.view === "archived" ? "ARCHIVED" : "ACTIVE";
  conversationSearch.value = typeof route.query.q === "string" ? route.query.q.trim().slice(0, 120) : "";
  conversationSearchDraft.value = conversationSearch.value;
  const ticket = chatSessionState.begin(requestContext({
    characterId: id.value,
    conversationId: typeof route.query.conversationId === "string" ? route.query.conversationId : null,
  }));
  loading.value = true;
  try {
    await Promise.all([
      loadCharacter(ticket),
      loadHistory(ticket, ticket.context.conversationId),
    ]);
    if (!chatSessionState.isCurrent(ticket, requestContext())) return;
    const selectedId = conversationId.value;
    if (selectedId && route.query.conversationId !== selectedId) {
      await navigateTo({ path: route.path, query: { ...route.query, conversationId: selectedId } }, { replace: true });
    } else if (!selectedId && typeof route.query.conversationId === "string") {
      // 会话被删/被归档后 URL 上的 id 会过期，服务端已退回列表，这里把脏参数摘掉
      const nextQuery = { ...route.query };
      delete nextQuery.conversationId;
      await navigateTo({ path: route.path, query: nextQuery }, { replace: true });
    }
  } catch (error) {
    if (chatSessionState.isCurrent(ticket, requestContext())) {
      historyError.value = getErrorMessage(error, "读取角色对话失败，请检查本地数据库和开发服务器。");
      ElMessage.error(historyError.value);
    }
  } finally {
    if (chatSessionState.isCurrent(ticket, requestContext())) loading.value = false;
  }
}

async function openConversation(item: ConversationSummary) {
  if (sending.value || item.id === conversationId.value) return;
  historyError.value = "";
  sendError.value = "";
  const characterId = id.value;
  const ticket = chatSessionState.begin(requestContext({ characterId, conversationId: item.id }));
  loading.value = true;
  try {
    await loadHistory(ticket, item.id);
    if (!chatSessionState.isCurrent(ticket, requestContext())) return;
    await navigateTo({ path: route.path, query: { ...route.query, conversationId: item.id } });
  } catch (error) {
    if (chatSessionState.isCurrent(ticket, requestContext())) {
      historyError.value = getErrorMessage(error, "读取会话失败。");
      ElMessage.error(historyError.value);
    }
  } finally {
    if (chatSessionState.isCurrent(ticket, requestContext())) loading.value = false;
  }
}

async function changeConversationView(status: "ACTIVE" | "ARCHIVED") {
  if (sending.value || status === conversationView.value) return;
  const characterId = id.value;
  const nextQuery = { ...route.query };
  delete nextQuery.conversationId;
  if (status === "ARCHIVED") nextQuery.view = "archived";
  else delete nextQuery.view;
  conversationView.value = status;
  await navigateTo({ path: route.path, query: nextQuery }, { replace: true });
  if (id.value !== characterId) return;
  await reload();
}

async function searchConversations() {
  if (sending.value) return;
  const characterId = id.value;
  const term = conversationSearchDraft.value.trim().slice(0, 120);
  const nextQuery = { ...route.query };
  delete nextQuery.conversationId;
  if (term) nextQuery.q = term;
  else delete nextQuery.q;
  await navigateTo({ path: route.path, query: nextQuery }, { replace: true });
  if (id.value !== characterId) return;
  await reload();
}

async function toggleConversationStatus(item: ConversationSummary) {
  if (sending.value) return;
  const characterId = id.value;
  const sourceView = conversationView.value;
  const nextStatus = sourceView === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
  if (nextStatus === "ARCHIVED") {
    try {
      await ElMessageBox.confirm(
        "归档不会删除对话内容；之后可以从归档列表恢复。",
        "归档会话",
        { confirmButtonText: "确认归档", cancelButtonText: "取消", type: "warning" },
      );
    } catch {
      return;
    }
  }

  if (id.value !== characterId) return;
  try {
    await chatApi.updateConversation({ characterId, conversationId: item.id, status: nextStatus });
    if (id.value !== characterId || conversationView.value !== sourceView) return;
    ElMessage.success(nextStatus === "ARCHIVED" ? "会话已归档，消息和来源记录均已保留。" : "会话已恢复。");
    const nextQuery = { ...route.query };
    delete nextQuery.conversationId;
    await navigateTo({ path: route.path, query: nextQuery }, { replace: true });
    if (id.value === characterId && conversationView.value === sourceView) await reload();
  } catch (error) {
    if (id.value === characterId) ElMessage.error(getErrorMessage(error, "更新会话状态失败。"));
  }
}

/**
 * 删掉一段对话，消息跟着走。
 *
 * 记忆不挂在会话下面，所以已经沉淀的记忆不会跟着消失；后端把保留条数带回来，
 * 这里明确说一句，否则删完发现记忆页还在，人反而会怀疑删干净没有。
 */
async function deleteConversation(item: ConversationSummary) {
  if (sending.value) return;
  const characterId = id.value;
  const sourceView = conversationView.value;
  const count = item.messageCount ? `这 ${item.messageCount} 条消息` : "会话内容";
  try {
    await ElMessageBox.confirm(
      `「${item.title}」删除后无法恢复，${count}会被永久删除。已经沉淀成记忆的内容不受影响，会继续留在记忆页。`,
      "删除会话",
      { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" },
    );
  } catch {
    return;
  }

  if (id.value !== characterId || conversationView.value !== sourceView) return;
  const wasSelected = item.id === conversationId.value;
  try {
    const result = await chatApi.deleteConversation({ characterId, conversationId: item.id });
    if (id.value !== characterId || conversationView.value !== sourceView) return;
    // 有可能一条长期记忆都没有、但快照已经总结过这段（实测库里就是这样），
    // 所以只按 retainedMemories 拼文案的话，人删完什么都看不到，反而会担心记忆没了。
    const kept = result.retainedMemories
      ? `，${result.retainedMemories} 条相关记忆仍保留在记忆页`
      : result.retainedSnapshotSources
        ? "，相关记忆快照仍保留"
        : "";
    ElMessage.success(`会话已删除${kept}。`);
    // 先摘掉 URL 里的会话 id 再重新加载：不然 reload 会拿已删的 id 去查，直接 404。
    if (wasSelected) {
      const nextQuery = { ...route.query };
      delete nextQuery.conversationId;
      await navigateTo({ path: route.path, query: nextQuery }, { replace: true });
    }
    if (id.value === characterId && conversationView.value === sourceView) await reload();
  } catch (error) {
    if (id.value === characterId) ElMessage.error(getErrorMessage(error, "删除会话失败。"));
  }
}

/** 会话菜单：列表行和对话面板头共用一套命令，避免两处行为不一致 */
async function runConversationCommand(item: ConversationSummary | null, command: string) {
  if (!item) return;
  if (command === "rename") {
    await renameConversation(item);
    return;
  }
  if (command === "status") {
    await toggleConversationStatus(item);
    return;
  }
  if (command === "delete") {
    await deleteConversation(item);
    return;
  }
  if (command === "export") await exportConversation(item);
}

function toggleSources(messageId: string) {
  expandedSources.value = expandedSources.value.includes(messageId)
    ? expandedSources.value.filter((entry) => entry !== messageId)
    : [...expandedSources.value, messageId];
}

function sourcesOpen(messageId: string) {
  return expandedSources.value.includes(messageId);
}

async function exportConversation(item: ConversationSummary | null = activeConversation.value) {
  const exportCharacterId = id.value;
  const exportConversationId = item?.id ?? conversationId.value;
  const exportTitle = item?.title ?? activeConversation.value?.title ?? "对话记录";
  const exportCharacterName = character.value?.id === exportCharacterId
    ? character.value.name
    : current.value?.name ?? "未知角色";
  const exportModelName = character.value?.id === exportCharacterId
    ? character.value.chatModel
    : "未知模型";
  if (!exportCharacterId || !exportConversationId || exporting.value) return;
  exporting.value = true;
  try {
    const exportMessages: ChatMessage[] = [];
    let expectedTotal = 0;
    for (let page = 1; ; page += 1) {
      const result = await chatApi.listMessagePage({
        characterId: exportCharacterId,
        conversationId: exportConversationId,
        page,
        pageSize: 200,
      });
      if (page === 1) expectedTotal = result.total;
      exportMessages.push(...result.messages);
      if (exportMessages.length >= expectedTotal || result.messages.length === 0) break;
      if (page > Math.ceil(expectedTotal / 200) + 1) throw new Error("导出分页没有正常结束，请刷新后重试。");
    }
    if (!exportMessages.length) {
      ElMessage.info("当前会话没有可导出的消息。");
      return;
    }

    const title = exportTitle;
    const lines = [
      "# " + title,
      "",
      "- 角色：" + exportCharacterName,
      "- 模型：" + exportModelName,
      "- 导出时间：" + new Date().toISOString(),
      "- 消息数量：" + exportMessages.length,
      "",
      "---",
      "",
    ];

    for (const message of exportMessages) {
      lines.push("## " + (message.role === "USER" ? "用户" : exportCharacterName));
      lines.push("");
      lines.push("发生时间：" + message.occurredAt);
      lines.push("");
      lines.push(message.content);
      lines.push("");
      const sources = messageSources(message);
      if (sources.memories.length || sources.snapshots.length) {
        lines.push("引用来源：");
        for (const memory of sources.memories) {
          const scopeLabel = memory.scope === "private" ? "私人记忆" : "角色全局记忆";
          lines.push("- " + scopeLabel + "（" + memory.category + "）：" + memory.content + " [ID: " + memory.id + "]");
        }
        for (const snapshot of sources.snapshots) {
          const scopeLabel = snapshot.scope === "private" ? "私人记忆" : "角色全局记忆";
          lines.push("- " + scopeLabel + "阶段总结 v" + snapshot.version + "（" + snapshot.periodStart + " — " + snapshot.periodEnd + "）：" + snapshot.summary + " [ID: " + snapshot.id + "]");
        }
        lines.push("");
      }
    }

    const safeName = title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "对话记录";
    const objectUrl = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = safeName + ".md";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    ElMessage.success("已导出完整对话，共 " + exportMessages.length + " 条消息，包含可追溯的记忆来源。");
  } catch (error) {
    ElMessage.error(getErrorMessage(error, "导出对话失败，请稍后重试。"));
  } finally {
    exporting.value = false;
  }
}
function messageSources(message: ChatMessage) {
  return message.role === "ASSISTANT"
    ? { memories: message.sources?.memories ?? [], snapshots: message.sources?.snapshots ?? [] }
    : { memories: [], snapshots: [] };
}

function sourceCount(message: ChatMessage) {
  const sources = messageSources(message);
  return sources.memories.length + sources.snapshots.length;
}

/**
 * Enter 发送、Shift + Enter 换行。
 * ⚠️ 输入法选词时的 Enter 也会触发 keydown（composition 未结束），不拦掉就会把半截拼音发出去。
 */
function onComposerKeydown(evt: Event | KeyboardEvent) {
  const event = evt as KeyboardEvent;
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void sendMessage();
}

function continueLocalTask(task: { id: string; title: string }) {
  if (sending.value || loading.value || !conversationId.value || !id.value || conversationView.value !== "ACTIVE") return;
  if (draft.value.trim()) { ElMessage.info("请先发送或保存输入框里的内容，再继续任务。"); return; }
  const message = `继续任务「${task.title}」。请先读取已有执行结果，不重复完成的操作；若还有下一步，请提出需要我审批的申请。若已完成，只说明结果，等我验收。`;
  continuation.value = { id: task.id, message, conversationId: conversationId.value, characterId: id.value };
  draft.value = message;
  void sendMessage();
}

async function sendMessage() {
  const content = draft.value.trim();
  if (!content || sending.value) return;
  if (conversationView.value === "ARCHIVED") {
    ElMessage.info("归档会话为只读状态，请先恢复会话再继续发送消息。");
    return;
  }
  if (!modelConfigured.value) {
    ElMessage.warning("请先配置模型：API 地址、API Key 和模型名称。");
    return;
  }

  const localTaskId = continuation.value?.message === content && continuation.value.conversationId === conversationId.value
    && continuation.value.characterId === id.value ? continuation.value.id : null;
  if (!localTaskId) continuation.value = null;
  if (
    !pendingRequestKey.value ||
    pendingRequestLocalTaskId.value !== localTaskId ||
    pendingRequestContent.value !== content ||
    pendingRequestConversationId.value !== conversationId.value
  ) {
    pendingRequestKey.value = crypto.randomUUID();
    pendingRequestContent.value = content;
    pendingRequestConversationId.value = conversationId.value;
    pendingRequestLocalTaskId.value = localTaskId;
  }
  const requestKey = pendingRequestKey.value;
  const targetConversationId = conversationId.value;
  const ticket = chatSessionState.begin(requestContext());
  const characterId = ticket.context.characterId;
  sendError.value = "";
  sending.value = true;
  draft.value = "";
  await scrollToLatest();
  try {
    const result = await chatApi.sendMessage({
      characterId,
      requestKey,
      message: content,
      conversationId: targetConversationId,
      ...(localTaskId ? { localTaskId } : {}),
    });
    if (!chatSessionState.isCurrent(ticket, requestContext())) return;
    pendingRequestKey.value = null;
    pendingRequestContent.value = null;
    pendingRequestConversationId.value = null;
    pendingRequestLocalTaskId.value = null;
    continuation.value = null;

    conversationId.value = result.conversationId;
    messages.value.push(result.userMessage, result.assistantMessage);
    const lastMessageAt = result.assistantMessage.occurredAt;
    const oldIndex = conversations.value.findIndex((item) => item.id === result.conversationId);
    const oldMessageCount = oldIndex >= 0 ? conversations.value[oldIndex]!.messageCount : 0;
    const summary: ConversationSummary = {
      id: result.conversationId,
      title: result.title,
      lastMessageAt,
      updatedAt: lastMessageAt,
      messageCount: oldMessageCount + 2,
    };
    conversations.value = [summary, ...conversations.value.filter((item) => item.id !== summary.id)].slice(0, 20);

    await navigateTo({ path: route.path, query: { ...route.query, conversationId: result.conversationId } }, { replace: true });
    await scrollToLatest();
  } catch (error) {
    if (chatSessionState.isCurrent(ticket, requestContext())) {
      draft.value = content;
      sendError.value = getErrorMessage(error, "模型回复失败，请检查模型配置或服务端日志。");
      ElMessage.error(sendError.value);
    }
  } finally {
    if (chatSessionState.isCurrent(ticket, requestContext())) sending.value = false;
  }
}

onMounted(() => void reload());
watch(id, (next, previous) => {
  // cookie 兜底（比如从侧栏进来）改了角色，也要按新角色重拉
  if (!next || next === previous) return;
  void reload();
});
</script>

<template>
  <div class="page-wrap chat-page">
    <div
      v-if="characters.length"
      class="chat-layout"
    >
      <aside
        class="card conv-pane"
        aria-labelledby="chat-conversations-heading"
      >
        <div class="conv-head">
          <h2 id="chat-conversations-heading">
            会话
          </h2>
          <span
            v-if="historyVisible"
            class="conv-count"
          >{{ conversations.length }} 段</span>
        </div>
        <div
          class="conv-chips"
          role="group"
          aria-label="会话状态"
        >
          <button
            type="button"
            class="chip chip-compact"
            :aria-pressed="conversationView === 'ACTIVE'"
            :disabled="sending"
            @click="void changeConversationView('ACTIVE')"
          >
            历史
          </button>
          <button
            type="button"
            class="chip chip-compact"
            :aria-pressed="conversationView === 'ARCHIVED'"
            :disabled="sending"
            @click="void changeConversationView('ARCHIVED')"
          >
            归档
          </button>
        </div>
        <el-input
          v-model="conversationSearchDraft"
          class="conv-search"
          size="small"
          clearable
          maxlength="120"
          placeholder="搜索标题或消息"
          :aria-label="conversationView === 'ARCHIVED' ? '搜索归档会话' : '搜索会话'"
          @keyup.enter="void searchConversations()"
          @clear="void searchConversations()"
        >
          <template #prefix>
            <el-icon><Search /></el-icon>
          </template>
        </el-input>
        <div
          class="conv-list"
          :aria-busy="loading"
        >
          <div
            v-for="item in historyVisible ? conversations : []"
            :key="item.id"
            class="conv-row"
            :class="{ on: item.id === conversationId }"
          >
            <button
              type="button"
              class="conv-open"
              :aria-current="item.id === conversationId ? 'true' : undefined"
              :disabled="sending"
              @click="void openConversation(item)"
            >
              <span class="conv-title">{{ item.title }}</span>
              <span class="conv-meta">{{ formatTime(item.lastMessageAt) }} · {{ item.messageCount }} 条</span>
            </button>
            <el-dropdown
              trigger="click"
              placement="bottom-end"
              :disabled="sending"
              @command="runConversationCommand(item, String($event))"
            >
              <button
                type="button"
                class="conv-more icon-btn"
                :aria-label="'会话操作：' + item.title"
              >
                ⋯
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="rename">
                    重命名
                  </el-dropdown-item>
                  <el-dropdown-item command="status">
                    {{ conversationView === "ACTIVE" ? "归档" : "恢复" }}
                  </el-dropdown-item>
                  <el-dropdown-item
                    command="export"
                    :disabled="exporting"
                  >
                    {{ exporting ? "导出中…" : "导出 Markdown" }}
                  </el-dropdown-item>
                  <el-dropdown-item
                    command="delete"
                    divided
                    style="color: var(--red)"
                  >
                    删除
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
          <p
            v-if="!historyVisible && !historyError"
            class="conv-empty"
            role="status"
          >
            正在读取会话…
          </p>
          <p
            v-else-if="historyVisible && !loading && !historyError && !conversations.length"
            class="conv-empty"
          >
            {{ conversationSearch ? "没有匹配的会话" : conversationView === "ARCHIVED" ? "还没有归档会话" : "还没有会话" }}
          </p>
        </div>
      </aside>

      <section
        class="card chat-pane"
        aria-labelledby="chat-thread-heading"
      >
        <header class="chat-head">
          <div class="chat-character-context">
            <span
              class="avatar chat-character-avatar"
              :class="'avatar-' + (current?.avatarTone || 'mint')"
              aria-hidden="true"
            >{{ characterInitial }}</span>
            <span class="chat-character-name">{{ current?.name || visibleCharacter?.name || "当前角色" }}</span>
            <span
              v-if="conversationView === 'ARCHIVED'"
              class="status-pill"
            >归档 · 只读</span>
          </div>
          <div class="chat-title">
            <h2 id="chat-thread-heading">
              {{ historyVisible ? activeConversation?.title || (conversationView === "ARCHIVED" ? "归档会话" : "新对话") : "对话" }}
            </h2>
            <span
              v-if="historyVisible && loading"
              class="chat-title-note"
              role="status"
            >正在更新消息…</span>
            <span
              v-else-if="historyVisible && activeConversation"
              class="chat-title-note"
            >{{ messages.length }} 条消息</span>
          </div>
          <div class="chat-head-actions">
            <button
              type="button"
              class="btn quiet model-chip"
              :class="{ 'is-warn': historyVisible && !modelConfigured }"
              :title="historyVisible && modelConfigured ? visibleCharacter?.chatModel : undefined"
              @click="openModelSettings"
            >
              <el-icon>
                <Warning v-if="historyVisible && !modelConfigured" />
                <Cpu v-else />
              </el-icon>
              <span class="model-chip-name">
                {{ !historyVisible ? "模型设置" : modelConfigured ? visibleCharacter?.chatModel || "模型已配置" : "模型未配置" }}
              </span>
              <span
                v-if="historyVisible"
                class="model-chip-go"
              >{{ modelConfigured ? "设置" : "去设置" }}</span>
            </button>
            <el-dropdown
              v-if="historyVisible && activeConversation"
              trigger="click"
              placement="bottom-end"
              :disabled="sending"
              @command="runConversationCommand(activeConversation, String($event))"
            >
              <button
                type="button"
                class="btn quiet head-more"
              >
                更多<el-icon><ArrowDown /></el-icon>
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    command="export"
                    :disabled="!messages.length || exporting"
                  >
                    {{ exporting ? "导出中…" : "导出 Markdown" }}
                  </el-dropdown-item>
                  <el-dropdown-item command="rename">
                    重命名
                  </el-dropdown-item>
                  <el-dropdown-item command="status">
                    {{ conversationView === "ACTIVE" ? "归档" : "恢复" }}
                  </el-dropdown-item>
                  <el-dropdown-item
                    command="delete"
                    divided
                    style="color: var(--red)"
                  >
                    删除
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </header>

        <div
          v-if="historyError"
          class="chat-history-error"
          role="status"
        >
          <el-icon><Warning /></el-icon>
          <span>{{ historyError }}</span>
          <button
            v-if="!historyVisible"
            type="button"
            class="btn-link"
            @click="void reload()"
          >
            重试
          </button>
        </div>

        <div
          ref="messagePanel"
          class="msg-scroll"
          :aria-busy="loading"
        >
          <div class="msg-thread">
            <p
              v-if="!historyVisible && !historyError"
              class="chat-loading"
              role="status"
            >
              正在读取对话…
            </p>
            <div
              v-if="historyVisible && !messages.length && !loading && !historyError"
              class="chat-welcome"
            >
              <span
                class="avatar welcome-avatar"
                :class="'avatar-' + (current?.avatarTone || 'mint')"
              >{{ characterInitial }}</span>
              <h3>
                {{ conversationView === "ARCHIVED" ? "没有可显示的归档消息" : activeConversation ? "这段会话还没有消息" : "和" + (current?.name || "角色") + "开始对话" }}
              </h3>
              <p v-if="conversationView === 'ACTIVE'">
                {{ activeConversation ? "发送消息后，它会保存在这段会话里。" : "发一条消息即可开始新对话。回复会参考角色设定、近期对话和相关记忆。" }}
              </p>
            </div>

            <template
              v-for="message in historyVisible ? messages : []"
              :key="message.id"
            >
              <article
                v-if="message.role === 'ASSISTANT'"
                class="msg-row"
              >
                <span
                  class="avatar msg-ava"
                  :class="'avatar-' + (current?.avatarTone || 'mint')"
                >{{ characterInitial }}</span>
                <div class="msg-main">
                  <div class="msg-meta">
                    <strong>{{ visibleCharacter?.name || current?.name || "角色" }}</strong>
                    <time :datetime="message.occurredAt">{{ formatTime(message.occurredAt) }}</time>
                    <button
                      type="button"
                      class="btn-link msg-copy"
                      @click="void copyMessage(message.content)"
                    >
                      <el-icon><CopyDocument /></el-icon>复制
                    </button>
                  </div>
                  <div class="msg-text">
                    {{ message.content }}
                  </div>
                  <template v-if="sourceCount(message)">
                    <button
                      type="button"
                      class="btn-link src-toggle"
                      :aria-expanded="sourcesOpen(message.id)"
                      :aria-controls="sourcesOpen(message.id) ? 'chat-sources-' + message.id : undefined"
                      @click="toggleSources(message.id)"
                    >
                      <el-icon
                        class="src-caret"
                        :class="{ open: sourcesOpen(message.id) }"
                      >
                        <ArrowDown />
                      </el-icon>
                      引用了 {{ sourceCount(message) }} 条记忆
                    </button>
                    <div
                      v-if="sourcesOpen(message.id)"
                      :id="'chat-sources-' + message.id"
                      class="src-list"
                    >
                      <div
                        v-for="source in messageSources(message).memories"
                        :key="source.id"
                        class="src-item"
                      >
                        <span class="pill pill-purple">{{ categoryLabel(source.category) }}</span>
                        <span
                          v-if="source.scope === 'private'"
                          class="pill pill-amber"
                        >私人</span>
                        <span class="src-text">{{ source.content }}</span>
                      </div>
                      <div
                        v-for="snapshot in messageSources(message).snapshots"
                        :key="snapshot.id"
                        class="src-item"
                      >
                        <span class="pill pill-blue">总结 v{{ snapshot.version }}</span>
                        <span
                          v-if="snapshot.scope === 'private'"
                          class="pill pill-amber"
                        >私人</span>
                        <span class="src-text">{{ snapshot.summary }}</span>
                      </div>
                    </div>
                  </template>
                </div>
              </article>

              <article
                v-else
                class="msg-row is-user"
              >
                <div class="msg-main">
                  <div class="msg-meta">
                    <span>你</span><time :datetime="message.occurredAt">{{ formatTime(message.occurredAt) }}</time>
                  </div>
                  <div class="user-block">
                    {{ message.content }}
                  </div>
                </div>
              </article>
            </template>

            <ChatLocalResults
              v-if="historyVisible && isAdmin && id && conversationId && !loading"
              :key="`${id}:${conversationId}`"
              :character-id="id"
              :conversation-id="conversationId"
              :revision="messages.length"
              :disabled="sending || loading || conversationView !== 'ACTIVE'"
              @continue-task="continueLocalTask"
            />

            <div
              v-if="historyVisible && sending"
              class="thinking"
              role="status"
            >
              <span class="thinking-dot" /><span>正在结合相关记忆思考……</span>
            </div>
          </div>
        </div>

        <div class="composer-area">
          <div class="composer">
            <p
              v-if="historyVisible && sendError"
              class="composer-error"
              role="status"
            >
              {{ sendError }}
            </p>
            <div
              v-if="historyVisible && conversationView === 'ACTIVE' && !modelConfigured"
              class="composer-note is-warn"
            >
              <el-icon><Warning /></el-icon>
              <span>模型还没配置，配好才能发送。</span>
              <button
                type="button"
                class="btn-link composer-note-link"
                @click="openModelSettings"
              >
                去设置
              </button>
            </div>
            <div
              v-if="historyVisible && conversationView === 'ARCHIVED'"
              class="composer-note"
            >
              <span>归档会话只读，恢复后才能继续发送。</span>
              <button
                v-if="activeConversation"
                type="button"
                class="btn-link composer-note-link"
                @click="activeConversation && void toggleConversationStatus(activeConversation)"
              >
                恢复会话
              </button>
            </div>
            <el-input
              v-model="draft"
              :disabled="!historyVisible || conversationView === 'ARCHIVED' || sending || !modelConfigured"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 8 }"
              :maxlength="8000"
              resize="none"
              :placeholder="conversationView === 'ARCHIVED' ? '归档会话只读' : '和' + (current?.name || '角色') + '说点什么…'"
              aria-label="消息输入"
              @keydown="onComposerKeydown"
            />
            <div class="composer-footer">
              <div class="composer-meta">
                <span v-if="conversationView === 'ACTIVE'">Enter 发送 · Shift + Enter 换行</span>
                <span>{{ addressNote }}只检索这个角色与你的私人记忆</span>
              </div>
              <button
                type="button"
                class="btn primary send-btn"
                :disabled="!historyVisible || !canSend"
                @click="void sendMessage()"
              >
                <el-icon><Promotion /></el-icon>{{ sending ? "发送中" : "发送" }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <section
      v-else
      class="card chat-empty-page"
      aria-labelledby="chat-empty-heading"
    >
      <h2 id="chat-empty-heading">
        {{ characterListError ? "暂时无法读取角色" : "还没有角色" }}
      </h2>
      <p>{{ characterListError || "创建一个角色后，就可以开始聊天。" }}</p>
      <button
        v-if="characterListError"
        type="button"
        class="btn quiet"
        @click="void refreshNuxtData('character-list')"
      >
        重试
      </button>
      <NuxtLink
        v-else
        to="/characters"
        class="btn primary"
      >
        去角色管理
      </NuxtLink>
    </section>
  </div>
</template>

<style scoped>
.chat-page {
  --thread-width: 760px;
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--topbar-h));
  height: calc(100dvh - var(--topbar-h));
  min-height: 520px;
  padding: var(--sp-4) var(--sp-5);
}

.chat-layout {
  display: grid;
  min-height: 0;
  flex: 1;
  grid-template-columns: clamp(248px, 20vw, 300px) minmax(0, 1fr);
  gap: var(--sp-4);
}

.chat-page .card {
  min-width: 0;
  border: 0;
  border-radius: var(--radius);
  box-shadow: none;
}

.conv-pane {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-4) var(--sp-3) var(--sp-3);
}

.conv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
  padding-inline: var(--sp-1);
}

.conv-head h2, .chat-title h2, .chat-empty-page h2 { color: var(--text); font-size: 18px; font-weight: 600; line-height: 26px; }
.conv-count { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }
.conv-chips { display: flex; flex-wrap: wrap; gap: var(--sp-2); padding: 0 var(--sp-1) var(--sp-1); }

.conv-search { padding-inline: var(--sp-1); }
.conv-search :deep(.el-input__wrapper) { border-radius: var(--radius-sm); box-shadow: none; background: var(--surface-2); }
.conv-search :deep(.el-input__wrapper.is-focus) { outline: 2px solid var(--brand-strong); outline-offset: 1px; }
.conv-search :deep(.el-input__inner::placeholder) { color: var(--dim); }

.conv-list {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: var(--sp-1);
  overflow: auto;
  padding: var(--sp-1);
}

.conv-row {
  display: grid;
  min-height: 48px;
  grid-template-columns: minmax(0, 1fr) 32px;
  align-items: center;
  gap: var(--sp-1);
  border-radius: var(--radius-sm);
  padding-right: var(--sp-1);
}
.conv-row:hover { background: var(--surface-2); }
.conv-row.on { background: var(--brand-soft); }
.conv-row.on .conv-title { color: var(--brand-strong); }
.conv-row.on .conv-meta { color: var(--text-2); }

.conv-open {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--sp-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  padding: var(--sp-2) var(--sp-3);
  text-align: left;
  cursor: pointer;
}
.conv-open:focus-visible { outline: 2px solid var(--brand-strong); outline-offset: -2px; }
.conv-open:disabled { cursor: not-allowed; }
.conv-title {
  overflow: hidden;
  color: var(--text-2);
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.conv-meta { color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 18px; }
.conv-more.icon-btn { width: 32px; height: 32px; }
.conv-empty { padding: var(--sp-5) var(--sp-2); color: var(--dim); font-size: 12px; text-align: center; }

.chat-pane { display: flex; min-height: 0; flex-direction: column; overflow: hidden; }
.chat-head {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--sp-1) var(--sp-4);
  align-items: center;
  border-bottom: 1px solid var(--line);
  padding: var(--sp-4) var(--sp-5);
}
.chat-character-context, .chat-title, .chat-head-actions { display: flex; min-width: 0; align-items: center; gap: var(--sp-2); }
.chat-character-avatar { width: 24px; height: 24px; flex: none; border-radius: 50%; font-size: 12px; font-weight: 600; }
.chat-character-name { min-width: 0; color: var(--text-2); font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.chat-title h2 { min-width: 0; overflow-wrap: anywhere; }
.chat-title-note { flex: none; color: var(--dim); font-size: 12px; font-variant-numeric: tabular-nums; }
.chat-head-actions { grid-column: 2; grid-row: 1 / span 2; justify-content: flex-end; }
.chat-head-actions .btn { font-size: 12px; }
.model-chip.btn { max-width: 220px; background: var(--surface-2); }
.model-chip.btn:hover { background: var(--surface-3); }
.model-chip.is-warn { background: var(--amber-soft); }
.model-chip.is-warn .el-icon { color: var(--amber); }
.model-chip-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.model-chip-go { flex: none; color: var(--text-2); font-weight: 500; }

.chat-history-error, .composer-error {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  border-radius: var(--radius-sm);
  background: var(--red-soft);
  padding: var(--sp-2) var(--sp-3);
  color: var(--red-text);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.chat-history-error { margin: var(--sp-2) var(--sp-5) 0; }
.chat-history-error .el-icon, .chat-history-error .btn-link { flex: none; }

.msg-scroll {
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: var(--sp-5) var(--sp-4);
}
.msg-thread {
  display: flex;
  width: min(100%, var(--thread-width));
  min-height: 100%;
  flex-direction: column;
  gap: var(--sp-5);
  margin-inline: auto;
}
.chat-loading, .thinking { align-self: flex-start; color: var(--dim); font-size: 12px; }
.chat-loading { border-radius: var(--radius-xs); background: var(--surface-2); padding: var(--sp-1) var(--sp-2); }
.chat-welcome, .chat-empty-page {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: var(--sp-3);
  padding: var(--sp-5);
  text-align: center;
}
.welcome-avatar { width: 44px; height: 44px; border-radius: 50%; font-size: 16px; font-weight: 700; }
.chat-welcome h3 { color: var(--text); font-size: 16px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; }
.chat-welcome p, .chat-empty-page p { max-width: 440px; color: var(--dim); font-size: 14px; line-height: 22px; }

.msg-row { display: flex; align-items: flex-start; gap: var(--sp-3); }
.msg-ava { width: 32px; height: 32px; flex: none; border-radius: 50%; font-size: 12px; font-weight: 600; }
.msg-main { min-width: 0; flex: 1; }
.msg-meta {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: var(--sp-2);
  margin-bottom: var(--sp-1);
  color: var(--dim);
  font-size: 12px;
  line-height: 18px;
}
.msg-meta strong { min-width: 0; color: var(--text-2); font-weight: 600; overflow-wrap: anywhere; }
.msg-meta time { flex: none; font-variant-numeric: tabular-nums; }
.msg-copy.btn-link { display: inline-flex; flex: none; align-items: center; gap: var(--sp-1); margin-left: auto; color: var(--dim); font-size: 12px; }
.msg-copy.btn-link:hover { color: var(--brand-strong); }

.msg-text, .user-block { color: var(--text); font-size: 16px; line-height: 1.85; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg-text { max-width: 70ch; }
.msg-row.is-user { justify-content: flex-end; }
.msg-row.is-user .msg-main { display: flex; max-width: min(100%, 560px); flex: 0 1 auto; flex-direction: column; align-items: flex-end; }
.user-block { border-radius: var(--radius); background: var(--brand-soft); padding: var(--sp-2) var(--sp-3); }

.src-toggle.btn-link {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-1);
  margin-top: var(--sp-2);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: var(--sp-1) var(--sp-2);
  font-size: 12px;
}
.src-toggle:hover { background: var(--surface-3); }
.src-caret { transition: transform .16s var(--ease); }
.src-caret.open { transform: rotate(180deg); }
.src-list {
  display: flex;
  max-width: 70ch;
  flex-direction: column;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
  border-radius: var(--radius);
  background: var(--surface-2);
  padding: var(--sp-3);
}
.src-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); color: var(--text-2); font-size: 12px; line-height: 18px; }
.src-item .pill { flex: none; }
.src-text { min-width: 0; flex: 1 1 160px; overflow-wrap: anywhere; }

.thinking { display: flex; align-items: center; gap: var(--sp-2); }
.thinking-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--brand); animation: breathe 1.3s var(--ease) infinite; }
@keyframes breathe { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }

.composer-area { flex: none; border-top: 1px solid var(--line); padding: var(--sp-3) var(--sp-4) var(--sp-4); }
.composer {
  width: min(100%, var(--thread-width));
  margin-inline: auto;
  border-radius: var(--radius);
  background: var(--surface-2);
  padding: var(--sp-3);
}
.composer:has(textarea:focus) { outline: 2px solid var(--brand-strong); outline-offset: 2px; }
.composer :deep(.el-textarea__inner) {
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  padding: var(--sp-1);
  box-shadow: none;
  font-size: 14px;
  line-height: 22px;
}
.composer :deep(.el-textarea__inner:focus) { box-shadow: none; }
.composer :deep(.el-textarea__inner::placeholder) { color: var(--dim); }
.composer-error { margin-bottom: var(--sp-2); }
.composer-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1) var(--sp-2);
  margin-bottom: var(--sp-2);
  padding-inline: var(--sp-1);
  color: var(--text-2);
  font-size: 12px;
  line-height: 18px;
}
.composer-note.is-warn .el-icon { color: var(--amber); }
.composer-note-link.btn-link, .chat-history-error .btn-link { font-size: 12px; }
.composer-footer { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--sp-3); margin-top: var(--sp-2); padding-left: var(--sp-1); }
.composer-meta { display: flex; min-width: 0; flex-direction: column; gap: var(--sp-1); color: var(--dim); font-size: 12px; line-height: 18px; }
.send-btn { flex: none; min-width: 96px; }
.send-btn:disabled { cursor: not-allowed; }

@media (max-width: 900px) {
  .chat-page { height: auto; min-height: 0; }
  .chat-layout { grid-template-columns: minmax(0, 1fr); }
  .conv-pane { order: 2; max-height: 270px; }
  .chat-pane { order: 1; min-height: 420px; }
  .msg-scroll { max-height: 58vh; }
}

@media (max-width: 640px) {
  .chat-page { padding-inline: var(--sp-4); }
  .chat-head { grid-template-columns: minmax(0, 1fr); padding-inline: var(--sp-4); }
  .chat-head-actions { grid-column: 1; grid-row: auto; justify-content: flex-start; }
  .chat-history-error { margin-inline: var(--sp-4); }
  .msg-scroll { padding-block: var(--sp-4); }
}
</style>
