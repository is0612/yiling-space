import { isVoiceRequested } from "../voice";
import type { ChannelTurnMessage } from "./pipeline";

type VoiceRequestMessage = Pick<ChannelTurnMessage,
  "externalMessageId" | "authorOpenId" | "content" | "promptContent" | "kind" | "speaker">;

export type VoiceRequestSource = {
  sourceMessageId: string;
  authorKey: string;
  kind?: ChannelTurnMessage["kind"];
  isOwner?: boolean;
};

/** Index natural-language matches with recoverable provenance, in input order. No eligibility or selection. */
export function indexVoiceRequests(messages: readonly VoiceRequestMessage[]): VoiceRequestSource[] {
  const requests: VoiceRequestSource[] = [];
  for (const message of messages) {
    if (!isVoiceRequested(message.promptContent ?? message.content)) continue;
    if (!message.externalMessageId.trim() || !message.authorOpenId.trim()) continue;
    requests.push({
      sourceMessageId: message.externalMessageId,
      authorKey: message.authorOpenId,
      ...(message.kind !== undefined ? { kind: message.kind } : {}),
      ...(message.speaker ? { isOwner: message.speaker.isOwner } : {}),
    });
  }
  return requests;
}
