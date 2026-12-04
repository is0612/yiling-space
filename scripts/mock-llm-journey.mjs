/**
 * 教育旅程的假模型回复（`mock-llm-server.mjs` 与内存级回归测试共用）。
 *
 * 生产侧会拦「同一段长回复再说一遍」（`server/utils/repeated-reply.ts`，原文 ≥16 字）。
 * 待审与关闭两阶段如果吐同一句话，第二遍就会被判复读、重试后仍重复，群聊按既有规则
 * 静默 —— 冒烟测试看到的就不是措辞差异，而是「她没有回」。所以没有生效的表达习惯时，
 * 按阶段给语义相同（先背景后结论）、措辞不同的回复；只有真的收到生效的表达习惯才回
 * 结论先行，让「习惯有没有注入」始终由模型请求内容决定，而不是由测试标记决定。
 */

export const JOURNEY_HABIT_CONTENT = "方案讨论时先给结论，再补依据";
export const JOURNEY_CONCLUSION_FIRST_REPLY = "CI 结论先行。这里补充依据。";

/** 背景先行。SOURCE 是私有来源正控，与待审同措辞但落在另一个会话里，不构成复读。 */
const BACKGROUND_REPLY = {
  PENDING: "CI 这里先介绍背景，再说结论。",
  DISABLED: "CI 我会先交代背景，最后才给结论。",
  SOURCE: "CI 这里先介绍背景，再说结论。",
};

export function journeyBackgroundReply(stage) {
  return BACKGROUND_REPLY[stage] ?? BACKGROUND_REPLY.PENDING;
}

/** `habits` 是模型请求里实际收到的表达习惯；只有命中生效习惯才回结论先行。 */
export function selectJourneyReply(habits, stage) {
  const habit = Array.isArray(habits)
    ? habits.find((row) => row?.content === JOURNEY_HABIT_CONTENT && row.chatScope === "ALL")
    : undefined;
  return {
    reply: habit ? JOURNEY_CONCLUSION_FIRST_REPLY : journeyBackgroundReply(stage),
    usedExpressionHabitIds: habit ? [habit.id] : [],
  };
}
