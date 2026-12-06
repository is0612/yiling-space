import type { CapabilityTtl } from "../../capability-ttl";
import type { ChannelReplySender, ChannelTurnMessage } from "../pipeline";
import type { CapabilityIdentity } from "./capability-identity";
import { getCurrentCapabilityTurn, type CapabilityTurn, type OnebotCapabilityRuntime, type TurnIdentity } from "./capability-turn";
import { readOnebotLatestImageText, readVerifiedOnebotQuote, type OnebotResolvedEvent, type VerifiedOnebotQuote } from "./client";
import { readOnebotReceivingConnection } from "./supervise";
import { readOnebotAddressedCommandText } from "./types";

export type OnebotMessageSource = Readonly<{ event: OnebotResolvedEvent; identity: CapabilityIdentity; latestImageNames?: readonly string[] }>;
export type OnebotMessageHandoff = Readonly<{
  runtime: OnebotCapabilityRuntime;
  ttl: CapabilityTtl;
  connectionId?: string;
  originals: readonly OnebotMessageSource[];
  projected: WeakMap<ChannelTurnMessage, OnebotMessageSource>;
}>;

export type OnebotTurnIdentityLookup = (message: ChannelTurnMessage) => TurnIdentity | undefined;
export type OnebotQuotedRequest = Readonly<{ identity: TurnIdentity; quote: VerifiedOnebotQuote }>;
export type OnebotQuotedRequestLookup = (message: ChannelTurnMessage) => OnebotQuotedRequest | undefined;
export type OnebotLatestImageRequest = Readonly<{ identity: TurnIdentity; commandText: string; addressedToSelf: boolean }>;
export type OnebotLatestImageRequestLookup = (message: ChannelTurnMessage) => OnebotLatestImageRequest | undefined;

function readLatestImageProjection(message: ChannelTurnMessage, host: OnebotResolvedEvent, accountQq: string, names?: readonly string[]) {
  if (message.readOnly || message.kind === "AI" || message.quotedMessage || message.quotedToSelf
    || message.images?.length || message.voices?.length || message.observedMedia?.length || message.content !== host.content) return;
  const evidence = readOnebotLatestImageText(host);
  if (!evidence) return;
  const { commandText, namedAddressed } = readOnebotAddressedCommandText(host.data, names);
  if (!commandText || commandText !== message.commandText) return;
  const group = host.messageType === "group";
  const addressedToSelf = !group || namedAddressed || evidence.mentionIds.includes(accountQq);
  if (group && Boolean(message.addressedToSelf) !== addressedToSelf) return;
  return { evidence, commandText, addressedToSelf };
}

/** Compare the original identity with the exact projection that survived pipeline preparation. */
export async function runPreparedOnebotTurn<T>(
  handoff: OnebotMessageHandoff,
  messages: readonly ChannelTurnMessage[],
  route: { characterId: string; bindingId: string; externalConversationId: string; eventType: string },
  run: (turn?: CapabilityTurn, getIdentity?: OnebotTurnIdentityLookup, getQuotedRequest?: OnebotQuotedRequestLookup,
    getLatestImageRequest?: OnebotLatestImageRequestLookup) => Promise<T>,
  baseSender?: ChannelReplySender,
): Promise<T | null> {
  const { runtime } = handoff;
  const originals = new Set(handoff.originals);
  const accepted: Array<{ message: ChannelTurnMessage; source: OnebotMessageSource; images: ChannelTurnMessage["images"]; urls: Array<string | undefined> }> = [];
  for (const message of messages) {
    const source = handoff.projected.get(message);
    if (!source || message.readOnly) continue; // Synthetic pokes and read-only projections carry no authority.
    const registered = source.identity.association;
    if (!originals.has(source) || registered.sourceMessageId !== message.externalMessageId
      || registered.authorKey !== message.authorOpenId
      || (message.authorPlatformUid && registered.authorKey !== message.authorPlatformUid)
      || registered.bindingId !== route.bindingId || registered.characterId !== route.characterId
      || registered.conversationKey !== route.externalConversationId
      || registered.channel !== (route.eventType === "GROUP_MESSAGE" ? "qq-group" : "qq-private")) return null;
    accepted.push({ message, source, images: message.images, urls: (message.images ?? []).map(image => image.url) });
  }
  const retained = new Set(accepted.map(({ source }) => source));
  for (const source of handoff.originals) {
    if (!retained.has(source)) runtime.releasePending(source.identity, source.event);
  }
  const identities = accepted.map(({ source }) => source.identity);
  if (!baseSender && !identities.length) return run();
  const control = baseSender ? runtime.beginCapabilityTurn({ ...route, connectionId: handoff.connectionId ?? identities[0]?.association.connectionId,
    conversationKey: route.externalConversationId }, identities, baseSender, handoff.ttl)
    : runtime.beginTurn(identities, handoff.ttl);
  if (!control) return null;
  return control.turn.run(async () => {
    let boundMessages: WeakMap<ChannelTurnMessage, { bound: TurnIdentity; images: ChannelTurnMessage["images"]; urls: Array<string | undefined> }> | undefined = new WeakMap();
    const getIdentity: OnebotTurnIdentityLookup = message => {
      if (!boundMessages || getCurrentCapabilityTurn() !== control.turn || message.readOnly) return;
      const entry = boundMessages.get(message);
      if (!entry || entry.images !== message.images || entry.urls.length !== (message.images?.length ?? 0)
        || entry.urls.some((url, index) => url !== message.images?.[index]?.url)) return;
      const { bound } = entry;
      if (bound.association.authorKey === message.authorOpenId
        && (!message.authorPlatformUid || bound.association.authorKey === message.authorPlatformUid)
        && bound.association.sourceMessageId === message.externalMessageId) return bound;
    };
    let quoteSources: WeakMap<ChannelTurnMessage, { host: OnebotResolvedEvent; quote: VerifiedOnebotQuote; command: ChannelTurnMessage["commandText"] }> | undefined = new WeakMap();
    const getQuotedRequest: OnebotQuotedRequestLookup = message => {
      const identity = getIdentity(message);
      const source = identity && quoteSources?.get(message);
      if (!identity || !source || message.commandText !== source.command
        || readVerifiedOnebotQuote(source.host, message.quotedMessage) !== source.quote) return;
      return { identity, quote: source.quote };
    };
    let latestImageSource: { message: ChannelTurnMessage; host: OnebotResolvedEvent; names?: readonly string[];
      projection: NonNullable<ReturnType<typeof readLatestImageProjection>> } | undefined;
    const getLatestImageRequest: OnebotLatestImageRequestLookup = message => {
      const identity = getIdentity(message);
      if (!identity || latestImageSource?.message !== message) return;
      const { host, names, projection } = latestImageSource;
      if (readOnebotReceivingConnection(host) !== identity.association.connectionId) return;
      const current = readLatestImageProjection(message, host, identity.association.accountQq, names);
      if (current?.evidence !== projection.evidence || current.commandText !== projection.commandText
        || current.addressedToSelf !== projection.addressedToSelf) return;
      return { identity, commandText: projection.commandText, addressedToSelf: projection.addressedToSelf };
    };
    try {
      for (const { message, source, images, urls } of accepted) {
        if (messages.length === 1) {
          const names = source.latestImageNames ? [...source.latestImageNames] : undefined;
          const projection = readLatestImageProjection(message, source.event, source.identity.association.accountQq, names);
          if (projection) latestImageSource = { message, host: source.event, names, projection };
        }
        const quote = readVerifiedOnebotQuote(source.event, message.quotedMessage);
        if (quote) quoteSources?.set(message, { host: source.event, quote, command: message.commandText });
        const bound = await control.turn.bindIdentity(source.identity, source.event);
        if (!bound) return null;
        boundMessages.set(message, { bound, images, urls });
      }
      return await run(control.turn, getIdentity, getQuotedRequest, getLatestImageRequest);
    } finally {
      boundMessages = undefined;
      quoteSources = undefined;
      latestImageSource = undefined;
    }
  });
}
