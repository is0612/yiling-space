/**
 * 教育旅程假模型的内存级回归（不连数据库、不调模型）。
 *
 * 守两件事：
 * ① 待审 / 生效 / 关闭三阶段的回复措辞，互不触发生产侧复读检测 —— 假模型曾经在
 *    待审与关闭两阶段回同一句话，第二遍被判复读、重试后仍重复，群聊照既有规则静默，
 *    冒烟测试于是断言不到「回复」。
 * ② 故意让重试再吐待审原文时，仍然按既有规则静默（群聊）或给兜底文案（网页），
 *    说明措辞差异不是靠关掉检测换来的。
 */
import assert from "node:assert/strict";
import { generateConversationReply, type ConversationReplyInput } from "../server/utils/chat-reply";
import { shouldRepairRepeatedReply } from "../server/utils/repeated-reply";
import {
  JOURNEY_CONCLUSION_FIRST_REPLY,
  JOURNEY_HABIT_CONTENT,
  journeyBackgroundReply,
  selectJourneyReply,
} from "./mock-llm-journey.mjs";

const pending = journeyBackgroundReply("PENDING");
const disabled = journeyBackgroundReply("DISABLED");
const active = selectJourneyReply([{ id: "habit-ci", content: JOURNEY_HABIT_CONTENT, chatScope: "ALL" }], "ACTIVE");

// ── 1. 三阶段措辞：语义一致（背景先行）、字面不同，且都能过复读检测 ──
assert.notEqual(pending, disabled, "待审与关闭两阶段不能是同一句话");
assert.notEqual(active.reply, pending);
assert.notEqual(active.reply, disabled);
assert.equal(active.reply, JOURNEY_CONCLUSION_FIRST_REPLY);
assert.deepEqual(active.usedExpressionHabitIds, ["habit-ci"], "生效习惯要回填来源 id");

for (const [label, text] of [["待审", pending], ["关闭", disabled]] as const) {
  assert(text.includes("背景") && text.includes("结论"), `${label}回复要保持「先背景后结论」的语义`);
  assert(!text.includes("结论先行"), `${label}回复不能装成生效习惯的结论先行`);
  assert(text.trim().length >= 16, `${label}回复要落进复读检测的长度范围，才验得到措辞差异`);
}

// 同一会话里按 待审 → 生效 → 关闭 顺序出现，前后两遍都不能被判复读。
const conversation = [
  { role: "ASSISTANT", content: pending },
  { role: "ASSISTANT", content: active.reply },
];
assert.equal(shouldRepairRepeatedReply(disabled, conversation, "请介绍蓝晶方案"), false, "关闭阶段的措辞不能被判成待审的复读");
assert.equal(shouldRepairRepeatedReply(active.reply, [{ role: "ASSISTANT", content: pending }], "请介绍蓝晶方案"), false);
assert.equal(shouldRepairRepeatedReply(pending, [{ role: "ASSISTANT", content: disabled }], "请介绍蓝晶方案"), false);

// 只有真的收到生效习惯才回结论先行；单看阶段不算数。
assert.equal(selectJourneyReply([], "ACTIVE").reply, pending, "没有收到生效习惯时，ACTIVE 阶段也只能背景先行");
assert.deepEqual(selectJourneyReply([], "ACTIVE").usedExpressionHabitIds, []);
assert.equal(
  selectJourneyReply([{ id: "other", content: "别的习惯", chatScope: "ALL" }], "ACTIVE").reply,
  pending,
  "别的表达习惯不能顶替这一条",
);
assert.equal(
  selectJourneyReply([{ id: "scoped", content: JOURNEY_HABIT_CONTENT, chatScope: "GROUP" }], "ACTIVE").reply,
  pending,
  "适用范围不是 ALL 的习惯不注入",
);

// ── 2. 故意复读待审原文：重试一次仍然复读，按既有规则静默 ──
const repeated = pending;
const base: ConversationReplyInput = {
  characterName: "测试角色",
  characterPrompt: "自然交流",
  model: "mock",
  apiKey: "not-exposed",
  apiBaseUrl: "https://mock.invalid/v1",
  currentMessage: "请介绍蓝晶方案",
  memories: [],
  snapshots: [],
  recentMessages: [{ role: "ASSISTANT", content: repeated, occurredAt: "2026-01-01T00:00:00Z" }],
};
const originalFetch = globalThis.fetch;
const attempts: string[] = [];
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
  attempts.push(body.messages[0]?.content ?? "");
  return Response.json({
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    choices: [{ message: { content: JSON.stringify({ reply: repeated }) }, finish_reason: "stop" }],
  });
};
try {
  const silent = await generateConversationReply({ ...base, groupChat: true, allowSilent: true });
  assert.equal(attempts.length, 2, "第一次被判复读后必须重生成一次");
  assert(attempts[1]!.includes("previous candidate repeated"), "重生成要带上复读修复指令");
  assert.equal(silent.action, "silent", "重试后仍复读，群聊按既有规则静默");
  assert.equal(silent.reply, "");

  attempts.length = 0;
  const fallback = await generateConversationReply(base);
  assert.equal(attempts.length, 2);
  assert.equal(fallback.action, "reply", "网页没有静默通道，退回兜底文案");
  assert.notEqual(fallback.reply, repeated);
  assert.equal(fallback.reply, "这个我刚才说过一遍了，就不重复了。你接着说，或者点一下我哪句没答到。");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Education journey mock replies: 三阶段措辞可生成、故意复读按既有规则静默，全部通过");
