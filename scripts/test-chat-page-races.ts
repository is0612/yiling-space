import assert from "node:assert/strict";
import { createChatApi } from "../app/api/chat";
import { createChatSessionState } from "../app/utils/chat-session-state";
import type { ChatCharacter, ChatHistoryResponse, ChatMessage, ChatSendResponse, ConversationSummary } from "../shared/types/chat";
import { buildAsyncPageHarness, flushMicrotasks } from "./lib/page-harness";

const rolePath = (role = "char-a") => `/api/characters/${role}`;
const chatPath = (role?: string) => `${rolePath(role)}/chat`;
const occurredAt = "2026-12-03T00:00:00.000Z";
function conversation(id: string): ConversationSummary {
  return { id, title: `会话 ${id}`, lastMessageAt: occurredAt, updatedAt: occurredAt, messageCount: 1 };
}
const a = conversation("a");
const b = conversation("b");
const c = conversation("c");
const archived = conversation("archived");

function character(id = "char-a"): ChatCharacter {
  return {
    id, name: id, chatModel: "test-model", chatTemperature: 0.5, chatMaxTokens: 1024,
    chatApiBaseUrl: "", chatApiKeyConfigured: true, chatApiKeySource: "character",
  };
}

function message(id: string, role: ChatMessage["role"] = "ASSISTANT", content = id): ChatMessage {
  return { id, role, content, occurredAt };
}

function history(selected: ConversationSummary | null, items = [a, b, c], role?: string): ChatHistoryResponse {
  return {
    character: character(role), modelConfigured: true, conversations: items,
    selectedConversationId: selected?.id ?? null, messages: selected ? [message(selected.id)] : [],
  };
}

function reply(conversation: ConversationSummary, content: string): ChatSendResponse {
  return {
    conversationId: conversation.id, title: conversation.title,
    userMessage: message("sent", "USER", content), assistantMessage: message("reply"),
    model: { name: "test-model", provider: "test", promptTemplateVersion: "test" },
    retrieval: { memoriesAvailable: 0, snapshotsAvailable: 0 },
  };
}

async function ready(selected: ConversationSummary | null = a) {
  const route = { path: "/chat", query: { conversationId: selected?.id } as Record<string, string | undefined> };
  const page = await buildAsyncPageHarness("../app/pages/chat.vue", {
    roleSources: ["id"],
    globals: {
      createChatApi,
      createChatSessionState,
      crypto: globalThis.crypto,
      useRoute: () => route,
      useAuthSession: () => ({ isAdmin: { value: true } }),
      useCharacterList: () => ({ value: [] }),
      useCharacterListError: () => ({ value: null }),
      useCharacterListData: async () => {},
      nextTick: async () => {},
      navigateTo: async (to: typeof route) => { route.query = to.query; },
      ElMessageBox: { confirm: async () => {} },
    },
  });
  page.take(rolePath()).resolve(character());
  page.take(chatPath()).resolve(history(selected, selected ? [a, b, c] : []));
  await flushMicrotasks();
  assert.equal(page.read("historyVisible"), true);
  return { page, route };
}

type Page = Awaited<ReturnType<typeof buildAsyncPageHarness>>;

function assertThread(page: Page, id: string) {
  assert.equal(page.read("historyVisible"), true);
  assert.equal(page.read("conversationId"), id);
  assert.equal(page.read<ChatMessage[]>("messages")[0]?.id, id);
}

async function assertSendBlocked(page: Page, expectedDraft: string) {
  assert.equal(page.read("canCompose"), false);
  assert.equal(page.read("canSend"), false);
  await page.call("sendMessage");
  page.call("onComposerKeydown", { key: "Enter", preventDefault() {} });
  await flushMicrotasks();
  assert.equal(page.read("draft"), expectedDraft);
  assert.equal(page.requests.length, 0, "blocked send must not issue a POST");
}

// 同角色切换时，左侧仍可选会话，右侧消息和发送等待所选历史。
{
  const { page, route } = await ready();
  assertThread(page, a.id);
  page.set("draft", "未发送的草稿");
  const opened = page.call("openConversation", b);
  const request = page.take(chatPath());
  assert.equal(request.options?.query?.conversationId, b.id);
  assert.equal(page.read("historyVisible"), false, "A's history must disappear while B is loading");
  assert.equal(page.read("conversationId"), b.id);
  assert.equal(page.read("conversationListVisible"), true);
  assert.equal(page.read("loading"), true);
  await assertSendBlocked(page, "未发送的草稿");
  request.resolve(history(b));
  await opened;
  assertThread(page, b.id);
  assert.equal(route.query.conversationId, b.id);
  assert.equal(page.read("canSend"), true);
  page.finish();
}

// B 失败后，URL 仍是上次成功的 A，重试必须重新请求 B。
{
  const { page, route } = await ready();
  const opened = page.call("openConversation", b);
  page.take(chatPath()).reject({ statusMessage: "B unavailable" });
  await opened;
  assert.equal(route.query.conversationId, a.id);
  assert.equal(page.read("historyError"), "B unavailable");
  assert.equal(page.read("historyVisible"), false);
  assert.equal(page.read("loading"), false);
  page.call("continueLocalTask", { id: "task", title: "示例任务" });
  await assertSendBlocked(page, "");
  page.set("draft", "失败期间保留草稿");
  await assertSendBlocked(page, "失败期间保留草稿");

  const retry = page.call("reload", page.read("conversationId"));
  const request = page.take(chatPath());
  assert.equal(request.options?.query?.conversationId, b.id);
  page.take(rolePath()).resolve(character());
  request.resolve(history(b));
  await retry;
  assertThread(page, b.id);
  assert.equal(route.query.conversationId, b.id);
  assert.equal(page.read("draft"), "失败期间保留草稿");
  assert.deepEqual(page.errors, ["B unavailable"]);
  page.finish({ allowErrors: true });
}

// B、C 并发时只接受最近一次选择，过时失败也不能结束当前 loading。
for (const staleFails of [false, true]) {
  const { page, route } = await ready();
  const first = page.call("openConversation", b);
  const stale = page.take(chatPath());
  const second = page.call("openConversation", c);
  const current = page.take(chatPath());
  assert.equal(current.options?.query?.conversationId, c.id);
  assert.equal(page.read("historyVisible"), false);
  if (staleFails) {
    stale.reject(new Error("stale"));
    await first;
    assert.equal(page.read("loading"), true);
    assert.equal(page.read("historyVisible"), false);
  }
  current.resolve(history(c));
  await second;
  if (!staleFails) {
    stale.resolve(history(b));
    await first;
  }
  assertThread(page, c.id);
  assert.equal(route.query.conversationId, c.id);
  page.finish();
}

// 目标刚被删除或归档时，使用服务端选中的会话，同时规范化 URL。
{
  const { page, route } = await ready();
  const opened = page.call("openConversation", b);
  page.take(chatPath()).resolve(history(c, [c]));
  await opened;
  assertThread(page, c.id);
  assert.equal(route.query.conversationId, c.id);
  page.finish();
}

// 切角色后，新历史可用，上一角色已经发出的请求不能写回当前线程。
{
  const { page, route } = await ready();
  page.set("draft", "角色 A 的消息");
  const send = page.call("sendMessage");
  await flushMicrotasks();
  const stale = page.take(chatPath(), "POST");
  page.switchRole("char-b");
  assert.equal(page.read("historyVisible"), false);
  assert.equal(page.read("conversationListVisible"), false);
  const request = page.take(chatPath("char-b"));
  page.take(rolePath("char-b")).resolve(character("char-b"));
  request.resolve(history(c, [c], "char-b"));
  await flushMicrotasks();
  stale.resolve(reply(a, "角色 A 的消息"));
  await send;
  assertThread(page, c.id);
  assert.equal(route.query.conversationId, c.id);
  page.set("draft", "角色 B 的草稿");
  assert.equal(page.read("canSend"), true);
  page.finish();
}

// 搜索、归档筛选和恢复保留 query 语义，归档历史始终只读。
{
  const { page, route } = await ready();
  page.set("conversationSearchDraft", "  关键词  ");
  const searched = page.call("searchConversations");
  assert.equal(page.read("historyVisible"), false);
  await flushMicrotasks();
  const search = page.take(chatPath());
  assert.equal(search.options?.query?.q, "关键词");
  assert.equal(search.options?.query?.conversationId, undefined);
  page.take(rolePath()).resolve(character());
  search.resolve(history(b, [b]));
  await searched;
  assertThread(page, b.id);

  const changedView = page.call("changeConversationView", "ARCHIVED");
  assert.equal(page.read("historyVisible"), false);
  await flushMicrotasks();
  const archive = page.take(chatPath());
  assert.equal(archive.options?.query?.status, "ARCHIVED");
  assert.equal(archive.options?.query?.q, "关键词");
  page.take(rolePath()).resolve(character());
  archive.resolve(history(archived, [archived]));
  await changedView;
  assertThread(page, archived.id);
  page.set("draft", "归档时保留草稿");
  await assertSendBlocked(page, "归档时保留草稿");

  const restored = page.call("toggleConversationStatus", archived);
  const patch = page.take(`${chatPath()}/${archived.id}`, "PATCH");
  assert.equal((patch.options?.body as { status: string }).status, "ACTIVE");
  patch.resolve({ id: archived.id, status: "ACTIVE" });
  await flushMicrotasks();
  page.take(rolePath()).resolve(character());
  page.take(chatPath()).resolve(history(null, []));
  await restored;
  assert.equal(route.query.conversationId, undefined);
  assert.equal(page.read("historyVisible"), true);
  assert.equal(page.read("canSend"), false);

  const active = page.call("changeConversationView", "ACTIVE");
  await flushMicrotasks();
  page.take(rolePath()).resolve(character());
  page.take(chatPath()).resolve(history(archived, [archived]));
  await active;
  assertThread(page, archived.id);
  assert.equal(page.read("canSend"), true);
  assert.equal(page.read("draft"), "归档时保留草稿");
  page.finish();
}

// 失败后保留草稿，重试同一会话和同一内容沿用幂等键。
{
  const { page } = await ready();
  const content = "发送失败后重试";
  page.set("draft", content);
  const sending = page.call("sendMessage");
  await flushMicrotasks();
  const first = page.take(chatPath(), "POST");
  const body = first.options?.body as { conversationId: string; requestKey: string; message: string };
  assert.equal(body.conversationId, a.id);
  assert.equal(body.message, content);
  assert.ok(body.requestKey);
  first.reject({ statusMessage: "send unavailable" });
  await sending;
  assert.equal(page.read("draft"), content);
  assert.equal(page.read("canSend"), true);

  const retry = page.call("sendMessage");
  await flushMicrotasks();
  const second = page.take(chatPath(), "POST");
  assert.deepEqual(second.options?.body, body);
  second.resolve(reply(a, content));
  await retry;
  assertThread(page, a.id);
  assert.equal(page.read<ChatMessage[]>("messages").length, 3);
  assert.equal(page.read("draft"), "");
  assert.deepEqual(page.errors, ["send unavailable"]);
  page.finish({ allowErrors: true });
}

// 首条发送获得服务端创建的会话 ID 后，消息继续可见。
{
  const { page, route } = await ready(null);
  page.set("draft", "开始对话");
  const sending = page.call("sendMessage");
  await flushMicrotasks();
  const request = page.take(chatPath(), "POST");
  assert.equal((request.options?.body as { conversationId?: string }).conversationId, undefined);
  request.resolve(reply(a, "开始对话"));
  await sending;
  assert.equal(page.read("historyVisible"), true);
  assert.equal(page.read("conversationId"), a.id);
  assert.equal(page.read<ChatMessage[]>("messages")[0]?.content, "开始对话");
  assert.equal(route.query.conversationId, a.id);
  page.finish();
}

console.log("Chat page: 9 conversation, route, role, filter and send regressions passed (page script with mocked transport).");
