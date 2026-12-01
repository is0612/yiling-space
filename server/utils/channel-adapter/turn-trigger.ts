import { isImageOfferConfirmationText, isImageStatusQuestion } from "../image-offer";
import type { ChannelTurnMessage } from "./pipeline";

export type TurnTriggerSurface = "group" | "private" | "web";

/** Source and author identifiers are supplied by the caller in its own channel's namespace. */
export type TurnTriggerMessage = Pick<ChannelTurnMessage, "content" | "commandText" | "kind" | "readOnly" | "direct" | "quotedToSelf" | "speaker"> & {
  sourceMessageId?: string;
  authorKey?: string;
};

export type TurnTrigger =
  | { kind: "user"; sourceMessageId: string; authorKey: string; isOwner: boolean; layer: "direct" | "quote" }
  | { kind: "none" }
  | { kind: "ambiguous" };

/** Input order is the turn's message order. This resolves provenance only, never permission. */
export function resolveTurnTrigger(messages: readonly TurnTriggerMessage[], surface: TurnTriggerSurface): TurnTrigger {
  // Single-message surfaces have no batch fallback or ordering rule.
  if (surface !== "group" && messages.length > 1) return { kind: "ambiguous" };

  // T4 has no addressing requirement; T1 still excludes request-level acknowledgements/status.
  const candidates = messages.filter(message => {
    if (message.kind === "AI" || message.readOnly) return false;
    const text = message.commandText ?? message.content;
    return !isImageOfferConfirmationText(text) && !isImageStatusQuestion(text);
  });
  let layer: "direct" | "quote" = "direct";
  let addressed = surface === "group" ? candidates.filter(message => message.direct === true) : candidates;
  if (surface === "group" && !addressed.length) {
    layer = "quote";
    addressed = candidates.filter(message => message.direct === false && message.quotedToSelf === true);
  }
  const selected = addressed.at(-1);
  if (!selected) return { kind: "none" };

  const { authorKey, sourceMessageId } = selected;
  const isOwner = selected.speaker?.isOwner;
  if (!authorKey?.trim() || typeof isOwner !== "boolean"
    || addressed.some(message => message.authorKey !== authorKey || message.speaker?.isOwner !== isOwner)) {
    return { kind: "ambiguous" };
  }
  if (!sourceMessageId?.trim()) return { kind: "none" };
  return { kind: "user", sourceMessageId, authorKey, isOwner, layer };
}
