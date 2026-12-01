export type FriendIdentityKind = "UNKNOWN" | "HUMAN" | "AI";
/**
 * 与 `shared/types/identities.ts` 的值一致。
 *
 * 暂不改成从 shared 导入：`channel-adapter/onebot/client.ts` 还在另一条线里改，
 * 动它会把两边的未提交改动搅在一起。等那边收工后再统一，届时这条注释一起删。
 */
import type { FriendChatPolicy } from "../../shared/types/identities";
export type { FriendChatPolicy } from "../../shared/types/identities";

/** 连续只包含 AI 发言的群聊轮数上限；真人参与后由适配器清零。 */
export const MAX_CONSECUTIVE_AI_ROUNDS = 3;

/** 未设置策略也可以交流；是否触发回复仍由群聊闸门决定。 */
export function shouldBlockFriendSpeaker(chatPolicy?: FriendChatPolicy): boolean {
  return chatPolicy === "BLOCK";
}

/** Reading and interaction are separate: non-interacting AI can be observed, blocked humans cannot. */
export function shouldHideFriendContent(kind: FriendIdentityKind, policy: FriendChatPolicy): boolean {
  return kind !== "AI" && policy === "BLOCK";
}

export function isReadOnlyFriendContent(kind: FriendIdentityKind, policy: FriendChatPolicy): boolean {
  return kind === "AI" && shouldBlockFriendSpeaker(policy);
}

/** 一轮只有在每条消息都来自已标记 AI 时，才计入连续 AI 对话保护。 */
export function isAiOnlyGroupRound(identityKinds: readonly FriendIdentityKind[]): boolean {
  return identityKinds.length > 0 && identityKinds.every((kind) => kind === "AI");
}

/**
 * 计算一轮结束后的连续 AI-only 轮数。
 *
 * 只有明确确认的真人参与，才能打断 AI 连聊计数；UNKNOWN 既不能冒充真人清零，
 * 也不能冒充 AI 增加轮数。这样未分类的机器人不会轻易把已有的保护计数洗掉。
 */
export function nextConsecutiveAiRounds(
  current: number,
  identityKinds: readonly FriendIdentityKind[],
): number {
  const previous = Number.isFinite(current) ? Math.max(0, Math.floor(current)) : 0;
  if (identityKinds.some((kind) => kind === "HUMAN")) return 0;
  if (isAiOnlyGroupRound(identityKinds)) return previous + 1;
  return previous;
}

/** 达到连续 AI 轮数上限后暂停；后续真人参与会将计数清零。 */
export function shouldPauseAiOnlyRound(consecutiveAiRounds: number): boolean {
  return Number.isFinite(consecutiveAiRounds)
    && consecutiveAiRounds >= MAX_CONSECUTIVE_AI_ROUNDS;
}
