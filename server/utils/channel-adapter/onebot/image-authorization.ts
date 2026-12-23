import { readCapabilityCommand } from "../../capability-command";
import { generateImage, type ImageGenerationResult } from "../../image-generation";
import type { ImageOfferHistoryMessage } from "../../image-offer";
import { resolveImageRequest, type ImageRequestMessage, type ImageRequestResolution } from "../../image-request-policy";
import type { ChannelTurnMessage } from "../pipeline";
import { resolveTurnTrigger, type TurnTrigger, type TurnTriggerMessage } from "../turn-trigger";
import type { CapabilityGrant } from "./capability-grants";
import { getCurrentCapabilityTurn, isOnebotReplyPublicationOpen, type CapabilityTurn, type TurnIdentity } from "./capability-turn";
import type { OnebotTurnIdentityLookup } from "./message-handoff";

/** U1: fixed refusal text for direct explicit commands when unauthorized. */
export const FIXED_IMAGE_REFUSAL_REPLY = "这个我现在做不了。";
/** W-4: fixed system unavailable text for direct explicit commands when R19 TTL is disabled. */
export const FIXED_IMAGE_UNAVAILABLE_REPLY = "这个功能暂时不可用。";

export type OnebotImageTrigger = "explicit_command" | "legacy_natural_language" | "offer_confirmation" | "autonomous";
export type OnebotTurnAuthority = Readonly<{ turn: CapabilityTurn; getIdentity: OnebotTurnIdentityLookup }>;
export type OnebotImageDenialReason = "not_authorized" | "ttl_unconfigured" | "grant_invalid";

export type ImageGenerationBudget = Readonly<{
  readonly remaining: number;
  consume(): boolean;
}>;

export function createImageGenerationBudget(limit = 1): ImageGenerationBudget {
  const safe = Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
  let remaining = safe;
  return {
    get remaining() { return remaining; },
    consume() {
      if (remaining < 1) return false;
      remaining -= 1;
      return true;
    },
  };
}

export type OnebotImageGrantClaim = Readonly<{
  characterId: string;
  authorKey: string;
  sourceMessageId: string;
  capability: "image.generate";
  trigger: OnebotImageTrigger;
}>;

export type OnebotAuthorizedImage = Readonly<{
  turn: CapabilityTurn;
  grant: CapabilityGrant;
  identity: TurnIdentity;
  expected: OnebotImageGrantClaim;
}>;

export type OnebotImageAuthorizationPlan = Readonly<{
  request: ImageRequestResolution;
  allowAutonomous: boolean;
  authorized: OnebotAuthorizedImage | null;
  deniedReason?: OnebotImageDenialReason;
  fixedRefusalReply: string | null;
  turnTrigger: TurnTrigger;
  promptAuthorized: boolean;
}>;

type ExplicitImageCandidate = {
  index: number;
  message: ChannelTurnMessage;
  identity: TurnIdentity | undefined;
  body: string;
  addressedToSelf: boolean;
  direct: boolean;
};

function isOtherOnlyMention(message: ChannelTurnMessage): boolean {
  return Boolean(message.mentionTargets?.includes("other") && !message.mentionTargets.includes("self"));
}

function isAddressedToSelf(message: ChannelTurnMessage, isGroup: boolean): boolean {
  if (!isGroup) return true;
  if (isOtherOnlyMention(message)) return false;
  return message.addressedToSelf === true || message.quotedToSelf === true || message.quotedMessage?.isSelf === true;
}

/**
 * Resolve the real OneBot image request / trigger and authorize it through `turn.authorize()`.
 *
 * Trigger provenance (`sourceMessageId`, `authorKey`, `isOwner`, `kind`) comes exclusively from
 * verified bound `TurnIdentity` entries on the active `CapabilityTurn`, never from caller-forged fields.
 */
export function planOnebotImageAuthorization(input: {
  characterId: string;
  bindingId: string;
  isGroup: boolean;
  messages: readonly ChannelTurnMessage[];
  sourceMessages?: readonly ChannelTurnMessage[];
  recentStoredMessages: readonly ImageOfferHistoryMessage[];
  authority?: OnebotTurnAuthority;
  now?: Date;
}): OnebotImageAuthorizationPlan {
  const { characterId, bindingId, isGroup, messages, recentStoredMessages, authority, now } = input;
  const sourceMessages = input.sourceMessages ?? messages;

  const resolveBoundIdentity = (index: number): TurnIdentity | undefined => {
    if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) return undefined;
    const message = messages[index];
    const source = sourceMessages[index];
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
  };

  const authorizeFor = (
    identity: TurnIdentity | undefined,
    trigger: OnebotImageTrigger,
    addressedToSelf: boolean,
  ): { ok: true; authorized: OnebotAuthorizedImage } | { ok: false; reason: OnebotImageDenialReason } => {
    if (!authority || authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen() || !identity) {
      return { ok: false, reason: "not_authorized" };
    }
    const grant = authority.turn.authorize({
      identity,
      capability: "image.generate",
      trigger,
      addressedToSelf,
    });
    if (!grant.allowed) {
      const reason: OnebotImageDenialReason = grant.reason === "ttl_unconfigured"
        ? "ttl_unconfigured"
        : grant.reason === "grant_invalid"
          ? "grant_invalid"
          : "not_authorized";
      return { ok: false, reason };
    }
    const expected: OnebotImageGrantClaim = Object.freeze({
      characterId,
      authorKey: identity.association.authorKey,
      sourceMessageId: identity.association.sourceMessageId,
      capability: "image.generate" as const,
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

  // 1. Check explicit `&出图：` commands on each real user message.
  const explicitCommandIndexes = new Set<number>();
  const explicitCandidates: ExplicitImageCandidate[] = [];
  let hasUnaddressedExplicit = false;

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
    if (!parsed || parsed.command.name !== "image") continue;
    explicitCommandIndexes.add(index);
    if (parsed.command.kind === "invalid") continue;
    const addressed = isAddressedToSelf(message, isGroup);
    if (!addressed) {
      hasUnaddressedExplicit = true;
      continue;
    }
    explicitCandidates.push({
      index,
      message,
      identity,
      body: parsed.command.body,
      addressedToSelf: addressed,
      direct: !isGroup || message.direct === true,
    });
  }

  // 2. Check legacy natural language / confirmation / status / declined on remaining messages.
  const nonCommandMessages: ImageRequestMessage[] = [];
  const nonCommandIndexMap: number[] = [];
  for (const [index, message] of messages.entries()) {
    if (explicitCommandIndexes.has(index)) continue;
    const identity = resolveBoundIdentity(index);
    nonCommandIndexMap.push(index);
    nonCommandMessages.push({
      ...message,
      kind: identity ? identity.kind : message.kind,
      source: "current" as const,
      commandText: message.commandText ?? (message.images?.length || message.voices?.length ? "" : message.content),
      addressedToSelf: message.addressedToSelf === true,
      quotedToSelf: message.quotedToSelf === true || message.quotedMessage?.isSelf === true,
    });
  }
  const legacyRequest = resolveImageRequest({
    channel: isGroup ? "group" : "private",
    history: recentStoredMessages,
    current: nonCommandMessages,
    now,
  });

  // 3. Ambiguous multiple explicit or mixed explicit + legacy requests.
  if (explicitCandidates.length > 1
    || (explicitCandidates.length === 1 && (legacyRequest.kind === "direct" || legacyRequest.kind === "confirmation"))) {
    return Object.freeze({
      request: { kind: "none" as const, reason: "ambiguous_request" as const },
      allowAutonomous: false,
      authorized: null,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
    });
  }

  // 4. Explicit `&出图：` command path.
  if (explicitCandidates.length === 1) {
    const cmd = explicitCandidates[0]!;
    const auth = authorizeFor(cmd.identity, "explicit_command", cmd.addressedToSelf);
    const request: ImageRequestResolution = {
      kind: "explicit_command",
      sourceMessageId: cmd.identity?.association.sourceMessageId ?? cmd.message.externalMessageId,
      authorOpenId: cmd.identity?.association.authorKey ?? cmd.message.authorOpenId,
      subject: cmd.body,
      direct: cmd.direct,
    };
    if (auth.ok) {
      return Object.freeze({
        request,
        allowAutonomous: false,
        authorized: auth.authorized,
        fixedRefusalReply: null,
        turnTrigger,
        promptAuthorized: true,
      });
    }
    const fixedRefusalReply = cmd.direct
      ? (auth.reason === "ttl_unconfigured" ? FIXED_IMAGE_UNAVAILABLE_REPLY : FIXED_IMAGE_REFUSAL_REPLY)
      : null;
    return Object.freeze({
      request,
      allowAutonomous: false,
      authorized: null,
      deniedReason: auth.reason,
      fixedRefusalReply,
      turnTrigger,
      promptAuthorized: false,
    });
  }

  // 5. Legacy natural language (`direct`) or offer confirmation (`confirmation`) path.
  if (legacyRequest.kind === "direct" || legacyRequest.kind === "confirmation") {
    const matchedIndex = nonCommandIndexMap.find(index => {
      const msg = messages[index]!;
      return msg.externalMessageId === legacyRequest.sourceMessageId
        && msg.authorOpenId === legacyRequest.authorOpenId;
    }) ?? -1;
    const matchedMessage = matchedIndex >= 0 ? messages[matchedIndex] : undefined;
    const identity = matchedIndex >= 0 ? resolveBoundIdentity(matchedIndex) : undefined;
    const trigger: OnebotImageTrigger = legacyRequest.kind === "confirmation"
      ? "offer_confirmation"
      : "legacy_natural_language";
    const addressedToSelf = matchedMessage ? isAddressedToSelf(matchedMessage, isGroup) : false;
    const auth = authorizeFor(identity, trigger, addressedToSelf);
    if (auth.ok) {
      return Object.freeze({
        request: legacyRequest,
        allowAutonomous: false,
        authorized: auth.authorized,
        fixedRefusalReply: null,
        turnTrigger,
        promptAuthorized: true,
      });
    }
    return Object.freeze({
      request: legacyRequest,
      allowAutonomous: false,
      authorized: null,
      deniedReason: auth.reason,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
    });
  }

  // 6. Non-executing legacy outcomes (declined / status / blocked reason) or unaddressed explicit command.
  if (legacyRequest.kind === "declined" || legacyRequest.kind === "status" || legacyRequest.reason) {
    return Object.freeze({
      request: legacyRequest,
      allowAutonomous: false,
      authorized: null,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
    });
  }
  if (hasUnaddressedExplicit) {
    return Object.freeze({
      request: { kind: "none" as const, reason: "not_addressed" as const },
      allowAutonomous: false,
      authorized: null,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
    });
  }

  // 7. Autonomous image path: strictly requires real `resolveTurnTrigger` user + `turn.authorize(..., "autonomous")`.
  if (turnTrigger.kind !== "user") {
    return Object.freeze({
      request: { kind: "none" as const },
      allowAutonomous: false,
      authorized: null,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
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
      request: { kind: "none" as const },
      allowAutonomous: false,
      authorized: null,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: false,
    });
  }
  const auth = authorizeFor(triggerIdentity, "autonomous", isAddressedToSelf(triggerMessage, isGroup));
  if (auth.ok) {
    return Object.freeze({
      request: { kind: "none" as const },
      allowAutonomous: true,
      authorized: auth.authorized,
      fixedRefusalReply: null,
      turnTrigger,
      promptAuthorized: true,
    });
  }
  return Object.freeze({
    request: { kind: "none" as const },
    allowAutonomous: false,
    authorized: null,
    deniedReason: auth.reason,
    fixedRefusalReply: null,
    turnTrigger,
    promptAuthorized: false,
  });
}

export type AuthorizedImageExecutionResult =
  | { ok: true; image: Extract<ImageGenerationResult, { ok: true }>["image"]; mode: Extract<ImageGenerationResult, { ok: true }>["mode"]; grant: CapabilityGrant }
  | { ok: false; stage: "authorization" | "consume" | "budget" | "provider"; reason: string; grant?: CapabilityGrant };

/**
 * Unified OneBot image generation execution boundary.
 *
 * Enforces the exact confirmed order:
 *   1. Active turn & authorization check
 *   2. Pre-check budget availability
 *   3. Synchronous one-time `turn.consume(grant, expected)`
 *   4. Synchronous budget deduction (`budget.consume()`)
 *   5. Paid provider call (`generateImage`)
 */
export async function executeAuthorizedOnebotImageGeneration(input: {
  authorization: OnebotAuthorizedImage | null | undefined;
  expected: OnebotImageGrantClaim;
  budget: ImageGenerationBudget;
  generation: Parameters<typeof generateImage>[0];
  generate?: typeof generateImage;
}): Promise<AuthorizedImageExecutionResult> {
  const { authorization, expected, budget, generation, generate = generateImage } = input;
  if (!authorization || authorization.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) {
    return { ok: false, stage: "authorization", reason: "not_authorized" };
  }
  if (budget.remaining < 1) {
    return { ok: false, stage: "budget", reason: "daily_limit" };
  }
  const consumed = authorization.turn.consume(authorization.grant, expected);
  if (!consumed) {
    return { ok: false, stage: "consume", reason: "grant_invalid" };
  }
  let budgetConsumed = false;
  try {
    budgetConsumed = budget.consume();
  } catch {
    budgetConsumed = false;
  }
  if (!budgetConsumed) {
    return { ok: false, stage: "budget", reason: "daily_limit", grant: consumed };
  }
  const result = await generate(generation);
  if (!result.ok) {
    return { ok: false, stage: "provider", reason: result.reason, grant: consumed };
  }
  return { ok: true, image: result.image, mode: result.mode, grant: consumed };
}

/** Derive and synchronously consume the one-time self-check grant for a just-generated image. */
export function consumeOnebotImageSelfCheckGrant(
  authorization: OnebotAuthorizedImage | null | undefined,
  parentGrant: CapabilityGrant | null | undefined,
): CapabilityGrant | null {
  if (!authorization || !parentGrant || authorization.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) {
    return null;
  }
  const child = authorization.turn.deriveSelfCheck(parentGrant);
  if (!child) return null;
  return authorization.turn.consume(child, {
    characterId: authorization.expected.characterId,
    authorKey: authorization.expected.authorKey,
    sourceMessageId: authorization.expected.sourceMessageId,
    capability: "vision.generated_self_check",
    trigger: "derived",
  });
}
