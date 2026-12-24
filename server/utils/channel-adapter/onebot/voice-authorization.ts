import { readCapabilityCommand } from "../../capability-command";
import {
  isVoiceReplyEnabled,
  isVoiceRequested,
  planVoiceReply,
  synthesizeSpeechSilk,
  type VoiceTtsSettings,
} from "../../voice";
import type { ChannelTurnMessage } from "../pipeline";
import { resolveTurnTrigger, type TurnTrigger, type TurnTriggerMessage } from "../turn-trigger";
import type { CapabilityGrant } from "./capability-grants";
import { getCurrentCapabilityTurn, isOnebotReplyPublicationOpen, type CapabilityTurn, type TurnIdentity } from "./capability-turn";
import type { OnebotTurnAuthority } from "./image-authorization";

export type OnebotTtsTrigger = "explicit_command" | "legacy_natural_language" | "autonomous";
export type OnebotVoiceDenialReason = "not_authorized" | "ttl_unconfigured" | "grant_invalid";

export type OnebotTtsGrantClaim = Readonly<{
  characterId: string;
  authorKey: string;
  sourceMessageId: string;
  capability: "tts.synthesize";
  trigger: OnebotTtsTrigger;
}>;

export type OnebotAuthorizedTts = Readonly<{
  turn: CapabilityTurn;
  grant: CapabilityGrant;
  identity: TurnIdentity;
  expected: OnebotTtsGrantClaim;
}>;

export type OnebotTtsAuthorizationPlan = Readonly<{
  voiceRequested: boolean;
  voicePlanned: boolean;
  authorized: OnebotAuthorizedTts | null;
  deniedReason?: OnebotVoiceDenialReason;
  turnTrigger: TurnTrigger;
}>;

export type OnebotAsrGrantClaim = Readonly<{
  characterId: string;
  authorKey: string;
  sourceMessageId: string;
  capability: "asr.transcribe";
  trigger: "conversation_understanding";
}>;

export type OnebotAuthorizedAsr = Readonly<{
  turn: CapabilityTurn;
  grant: CapabilityGrant;
  identity: TurnIdentity;
  expected: OnebotAsrGrantClaim;
}>;

type VoiceRequestCandidate = {
  index: number;
  message: ChannelTurnMessage;
  identity: TurnIdentity | undefined;
  addressedToSelf: boolean;
};

function isOtherOnlyMention(message: ChannelTurnMessage): boolean {
  return Boolean(message.mentionTargets?.includes("other") && !message.mentionTargets.includes("self"));
}

function isAddressedToSelf(message: ChannelTurnMessage, isGroup: boolean): boolean {
  if (!isGroup) return true;
  if (isOtherOnlyMention(message)) return false;
  return message.addressedToSelf === true || message.quotedToSelf === true || message.quotedMessage?.isSelf === true;
}

function resolveBoundMessageIdentity(
  authority: OnebotTurnAuthority | undefined,
  characterId: string,
  bindingId: string,
  message: ChannelTurnMessage | undefined,
  source: ChannelTurnMessage | undefined,
): TurnIdentity | undefined {
  if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) return undefined;
  if (!message || !source || message.readOnly || source.readOnly) return undefined;
  if (message.externalMessageId !== source.externalMessageId
    || message.authorOpenId !== source.authorOpenId
    || message.authorPlatformUid !== source.authorPlatformUid) return undefined;
  const identity = authority.getIdentity(source);
  if (!identity) return undefined;
  if (identity.association.characterId !== characterId
    || identity.association.bindingId !== bindingId
    || identity.association.authorKey !== source.authorOpenId
    || identity.association.sourceMessageId !== source.externalMessageId) return undefined;
  return identity;
}

function denialFromGrantReason(reason: string): OnebotVoiceDenialReason {
  if (reason === "ttl_unconfigured") return "ttl_unconfigured";
  if (reason === "grant_invalid") return "grant_invalid";
  return "not_authorized";
}

/**
 * Resolve the real OneBot TTS request / trigger and authorize it through `turn.authorize()`.
 *
 * Trigger provenance (`sourceMessageId`, `authorKey`, `isOwner`, `kind`) comes exclusively from
 * verified bound `TurnIdentity` entries on the active `CapabilityTurn`, never from caller-forged fields.
 */
export function planOnebotTtsAuthorization(input: {
  characterId: string;
  bindingId: string;
  isGroup: boolean;
  modelConfig: unknown;
  voiceCapable: boolean | undefined;
  hasVoiceSettings: boolean;
  lastVoiceAt?: Date | null;
  now?: Date;
  random?: () => number;
  messages: readonly ChannelTurnMessage[];
  sourceMessages?: readonly ChannelTurnMessage[];
  authority?: OnebotTurnAuthority;
}): OnebotTtsAuthorizationPlan {
  const {
    characterId,
    bindingId,
    isGroup,
    modelConfig,
    voiceCapable,
    hasVoiceSettings,
    lastVoiceAt,
    now,
    random,
    messages,
    authority,
  } = input;
  const sourceMessages = input.sourceMessages ?? messages;

  const resolveBoundIdentity = (index: number): TurnIdentity | undefined =>
    resolveBoundMessageIdentity(authority, characterId, bindingId, messages[index], sourceMessages[index]);

  const authorizeFor = (
    identity: TurnIdentity | undefined,
    trigger: OnebotTtsTrigger,
    addressedToSelf: boolean,
  ): { ok: true; authorized: OnebotAuthorizedTts } | { ok: false; reason: OnebotVoiceDenialReason } => {
    if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen() || !identity) {
      return { ok: false, reason: "not_authorized" };
    }
    const grant = authority.turn.authorize({
      identity,
      capability: "tts.synthesize",
      trigger,
      addressedToSelf,
    });
    if (!grant.allowed) {
      return { ok: false, reason: denialFromGrantReason(grant.reason) };
    }
    const expected: OnebotTtsGrantClaim = Object.freeze({
      characterId,
      authorKey: identity.association.authorKey,
      sourceMessageId: identity.association.sourceMessageId,
      capability: "tts.synthesize" as const,
      trigger,
    });
    return {
      ok: true,
      authorized: Object.freeze({ turn: authority.turn, grant, identity, expected }),
    };
  };

  // Resolve the real turn trigger from bound identities only (never caller-supplied speaker.isOwner).
  const triggerMessages: TurnTriggerMessage[] = messages.map((message, index) => {
    const identity = resolveBoundIdentity(index);
    const quotedToSelf = message.quotedToSelf === true || message.quotedMessage?.isSelf === true;
    return {
      content: message.content,
      ...(message.commandText !== undefined ? { commandText: message.commandText } : {}),
      kind: identity ? identity.kind : message.kind,
      ...(message.readOnly !== undefined ? { readOnly: message.readOnly } : {}),
      ...(message.direct !== undefined ? { direct: message.direct } : {}),
      quotedToSelf,
      speaker: identity ? { isOwner: identity.isOwner } : undefined,
      sourceMessageId: identity ? identity.association.sourceMessageId : message.externalMessageId,
      authorKey: identity ? identity.association.authorKey : message.authorOpenId,
    };
  });
  const turnTrigger = resolveTurnTrigger(triggerMessages, isGroup ? "group" : "private");

  if (voiceCapable !== true || !hasVoiceSettings || !isVoiceReplyEnabled(modelConfig)) {
    return Object.freeze({
      voiceRequested: false,
      voicePlanned: false,
      authorized: null,
      turnTrigger,
    });
  }

  // 1. Scan explicit `&语音：` commands on each real non-AI message.
  const explicitCommandIndexes = new Set<number>();
  const explicitCandidates: VoiceRequestCandidate[] = [];
  for (const [index, message] of messages.entries()) {
    const identity = resolveBoundIdentity(index);
    const effectiveKind = identity ? identity.kind : message.kind;
    if (message.readOnly || effectiveKind === "AI") continue;
    const parsed = readCapabilityCommand({
      externalMessageId: message.externalMessageId,
      kind: effectiveKind,
      readOnly: message.readOnly,
      content: message.content,
      commandText: message.commandText,
      hasAttachments: Boolean(message.images?.length || message.voices?.length),
      addressedToSelf: message.addressedToSelf,
    });
    if (!parsed || parsed.command.name !== "voice") continue;
    explicitCommandIndexes.add(index);
    if (parsed.command.kind === "invalid") continue;
    const addressedToSelf = isAddressedToSelf(message, isGroup);
    if (!addressedToSelf) continue;
    explicitCandidates.push({ index, message, identity, addressedToSelf });
  }

  // 2. Scan legacy natural-language voice requests on remaining non-command messages.
  const legacyCandidates: VoiceRequestCandidate[] = [];
  for (const [index, message] of messages.entries()) {
    if (explicitCommandIndexes.has(index)) continue;
    const identity = resolveBoundIdentity(index);
    const effectiveKind = identity ? identity.kind : message.kind;
    if (message.readOnly || effectiveKind === "AI") continue;
    if (!isVoiceRequested(message.promptContent ?? message.content)) continue;
    const addressedToSelf = isAddressedToSelf(message, isGroup);
    legacyCandidates.push({ index, message, identity, addressedToSelf });
  }

  // 3. Ambiguous multi-request / multi-author requests fail closed.
  const legacyAuthors = new Set(legacyCandidates.map(candidate => candidate.identity?.association.authorKey ?? candidate.message.authorOpenId));
  if (explicitCandidates.length > 1
    || (explicitCandidates.length === 1 && legacyCandidates.length > 0)
    || legacyAuthors.size > 1) {
    return Object.freeze({
      voiceRequested: true,
      voicePlanned: false,
      authorized: null,
      deniedReason: "not_authorized",
      turnTrigger,
    });
  }

  // 4. Explicit `&语音：` command path.
  if (explicitCandidates.length === 1) {
    const candidate = explicitCandidates[0]!;
    const auth = authorizeFor(candidate.identity, "explicit_command", candidate.addressedToSelf);
    if (auth.ok) {
      return Object.freeze({
        voiceRequested: true,
        voicePlanned: true,
        authorized: auth.authorized,
        turnTrigger,
      });
    }
    return Object.freeze({
      voiceRequested: true,
      voicePlanned: false,
      authorized: null,
      deniedReason: auth.reason,
      turnTrigger,
    });
  }

  // 5. Legacy natural-language voice request path (single author).
  if (legacyCandidates.length >= 1) {
    const candidate = legacyCandidates.at(-1)!;
    const auth = authorizeFor(candidate.identity, "legacy_natural_language", candidate.addressedToSelf);
    if (auth.ok) {
      return Object.freeze({
        voiceRequested: true,
        voicePlanned: true,
        authorized: auth.authorized,
        turnTrigger,
      });
    }
    return Object.freeze({
      voiceRequested: true,
      voicePlanned: false,
      authorized: null,
      deniedReason: auth.reason,
      turnTrigger,
    });
  }

  // 6. Autonomous random voice path: requires real owner trigger + cooldown/chance + `turn.authorize(..., "autonomous")`.
  if (turnTrigger.kind !== "user" || turnTrigger.isOwner !== true) {
    return Object.freeze({
      voiceRequested: false,
      voicePlanned: false,
      authorized: null,
      turnTrigger,
    });
  }
  const triggerIndex = messages.findIndex((_, index) => {
    const identity = resolveBoundIdentity(index);
    return identity?.association.sourceMessageId === turnTrigger.sourceMessageId
      && identity.association.authorKey === turnTrigger.authorKey;
  });
  const triggerMessage = triggerIndex >= 0 ? messages[triggerIndex] : undefined;
  const triggerIdentity = triggerIndex >= 0 ? resolveBoundIdentity(triggerIndex) : undefined;
  if (!triggerMessage || !triggerIdentity || (isGroup && isOtherOnlyMention(triggerMessage))) {
    return Object.freeze({
      voiceRequested: false,
      voicePlanned: false,
      authorized: null,
      turnTrigger,
    });
  }
  if (!planVoiceReply({
    modelConfig,
    isOwnerTrigger: triggerIdentity.isOwner,
    lastVoiceAt,
    now,
    random,
    force: false,
  })) {
    return Object.freeze({
      voiceRequested: false,
      voicePlanned: false,
      authorized: null,
      turnTrigger,
    });
  }
  const auth = authorizeFor(triggerIdentity, "autonomous", isAddressedToSelf(triggerMessage, isGroup));
  if (auth.ok) {
    return Object.freeze({
      voiceRequested: false,
      voicePlanned: true,
      authorized: auth.authorized,
      turnTrigger,
    });
  }
  return Object.freeze({
    voiceRequested: false,
    voicePlanned: false,
    authorized: null,
    deniedReason: auth.reason,
    turnTrigger,
  });
}

export type AuthorizedTtsExecutionResult =
  | { ok: true; silk: Buffer; grant: CapabilityGrant }
  | { ok: false; stage: "authorization" | "consume" | "aborted" | "provider"; reason: string; grant?: CapabilityGrant };

/**
 * Unified OneBot TTS execution boundary.
 *
 * Enforces synchronous one-time `turn.consume(grant, expected)` immediately before invoking the provider.
 */
export async function executeAuthorizedOnebotTts(input: {
  authorization: OnebotAuthorizedTts | null | undefined;
  text: string;
  settings: VoiceTtsSettings;
  canContinue?: () => boolean;
  synthesize?: typeof synthesizeSpeechSilk;
}): Promise<AuthorizedTtsExecutionResult> {
  const {
    authorization,
    text,
    settings,
    canContinue = () => true,
    synthesize = synthesizeSpeechSilk,
  } = input;
  if (!authorization || authorization.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) {
    return { ok: false, stage: "authorization", reason: "not_authorized" };
  }
  if (!canContinue()) {
    return { ok: false, stage: "aborted", reason: "aborted" };
  }
  const consumed = authorization.turn.consume(authorization.grant, authorization.expected);
  if (!consumed) {
    return { ok: false, stage: "consume", reason: "grant_invalid" };
  }
  if (!canContinue()) {
    return { ok: false, stage: "aborted", reason: "aborted", grant: consumed };
  }
  const silk = await synthesize(text, settings, canContinue);
  if (!silk?.length) {
    return { ok: false, stage: "provider", reason: "synthesis_failed", grant: consumed };
  }
  return { ok: true, silk, grant: consumed };
}

/**
 * Authorize and synchronously consume a single-message `asr.transcribe` grant
 * before downloading audio or calling the ASR provider.
 */
export function consumeOnebotAsrGrantForMessage(input: {
  authority: OnebotTurnAuthority | undefined;
  characterId: string;
  bindingId: string;
  message: ChannelTurnMessage;
  sourceMessage?: ChannelTurnMessage;
}): { ok: true; grant: CapabilityGrant; expected: OnebotAsrGrantClaim } | { ok: false; reason: OnebotVoiceDenialReason } {
  const { authority, characterId, bindingId, message } = input;
  const source = input.sourceMessage ?? message;
  if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) {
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
  if (!identity) {
    return { ok: false, reason: "not_authorized" };
  }
  if (identity.association.characterId !== characterId
    || identity.association.bindingId !== bindingId
    || identity.association.authorKey !== source.authorOpenId
    || identity.association.sourceMessageId !== source.externalMessageId
    || (source.authorPlatformUid && source.authorPlatformUid !== identity.association.authorKey)) {
    return { ok: false, reason: "not_authorized" };
  }
  const expected: OnebotAsrGrantClaim = Object.freeze({
    characterId,
    authorKey: identity.association.authorKey,
    sourceMessageId: identity.association.sourceMessageId,
    capability: "asr.transcribe" as const,
    trigger: "conversation_understanding" as const,
  });
  const grant = authority.turn.authorize({
    identity,
    capability: "asr.transcribe",
    trigger: "conversation_understanding",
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
