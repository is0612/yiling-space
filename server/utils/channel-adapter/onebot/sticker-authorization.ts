import type { ChannelTurnMessage } from "../pipeline";
import type { CapabilityGrant } from "./capability-grants";
import { getCurrentCapabilityTurn, isOnebotReplyPublicationOpen, type TurnIdentity } from "./capability-turn";
import type { OnebotTurnAuthority } from "./image-authorization";

export type OnebotStickerDenialReason = "not_authorized" | "ttl_unconfigured" | "grant_invalid";

export type OnebotStickerGrantClaim = Readonly<{
  characterId: string;
  authorKey: string;
  sourceMessageId: string;
  capability: "vision.sticker_label";
  trigger: "autonomous";
}>;

function denialFromGrantReason(reason: string): OnebotStickerDenialReason {
  if (reason === "ttl_unconfigured") return "ttl_unconfigured";
  if (reason === "grant_invalid") return "grant_invalid";
  return "not_authorized";
}

/**
 * Authorize and synchronously consume a single-message `vision.sticker_label` grant
 * (trigger `autonomous`) before downloading a candidate sticker image or calling the vision model.
 *
 * Identity provenance comes exclusively from the active `CapabilityTurn` binding for the exact
 * source message — never from plain string fields, `messages.some()`, or caller-supplied `isOwner`.
 */
export function consumeOnebotStickerLabelGrantForMessage(input: {
  authority: OnebotTurnAuthority | undefined;
  characterId: string;
  bindingId: string;
  message: ChannelTurnMessage;
  sourceMessage?: ChannelTurnMessage;
  identity?: TurnIdentity;
}): { ok: true; grant: CapabilityGrant; expected: OnebotStickerGrantClaim } | { ok: false; reason: OnebotStickerDenialReason } {
  const { authority, characterId, bindingId, message } = input;
  const source = input.sourceMessage ?? message;
  if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) {
    return { ok: false, reason: "not_authorized" };
  }
  if (!characterId || !bindingId) {
    return { ok: false, reason: "not_authorized" };
  }
  if (message.readOnly || message.kind === "AI" || source.readOnly || source.kind === "AI") {
    return { ok: false, reason: "not_authorized" };
  }
  if (message.externalMessageId !== source.externalMessageId
    || message.authorOpenId !== source.authorOpenId
    || message.authorPlatformUid !== source.authorPlatformUid) {
    return { ok: false, reason: "not_authorized" };
  }
  const identity = authority.getIdentity(source);
  if (!identity || (input.identity !== undefined && input.identity !== identity)) {
    return { ok: false, reason: "not_authorized" };
  }
  if (identity.kind === "AI"
    || identity.association.characterId !== characterId
    || identity.association.bindingId !== bindingId
    || identity.association.authorKey !== source.authorOpenId
    || identity.association.sourceMessageId !== source.externalMessageId
    || (source.authorPlatformUid && source.authorPlatformUid !== identity.association.authorKey)) {
    return { ok: false, reason: "not_authorized" };
  }
  const expected: OnebotStickerGrantClaim = Object.freeze({
    characterId,
    authorKey: identity.association.authorKey,
    sourceMessageId: identity.association.sourceMessageId,
    capability: "vision.sticker_label" as const,
    trigger: "autonomous" as const,
  });
  const grant = authority.turn.authorize({
    identity,
    capability: "vision.sticker_label",
    trigger: "autonomous",
    addressedToSelf: source.addressedToSelf === true,
  });
  if (!grant.allowed) {
    return { ok: false, reason: denialFromGrantReason(grant.reason) };
  }
  const consumed = authority.turn.consume(grant, expected);
  if (!consumed) {
    return { ok: false, reason: "grant_invalid" };
  }
  return { ok: true, grant: consumed, expected };
}
