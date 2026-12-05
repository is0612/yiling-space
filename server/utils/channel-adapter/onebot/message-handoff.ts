import type { CapabilityTtl } from "../../capability-ttl";
import type { ChannelReplySender, ChannelTurnMessage } from "../pipeline";
import type { CapabilityIdentity } from "./capability-identity";
import { getCurrentCapabilityTurn, type CapabilityTurn, type OnebotCapabilityRuntime, type TurnIdentity } from "./capability-turn";
import type { OnebotResolvedEvent } from "./client";

export type OnebotMessageSource = Readonly<{ event: OnebotResolvedEvent; identity: CapabilityIdentity }>;
export type OnebotMessageHandoff = Readonly<{
  runtime: OnebotCapabilityRuntime;
  ttl: CapabilityTtl;
  connectionId?: string;
  originals: readonly OnebotMessageSource[];
  projected: WeakMap<ChannelTurnMessage, OnebotMessageSource>;
}>;

export type OnebotTurnIdentityLookup = (message: ChannelTurnMessage) => TurnIdentity | undefined;

/** Compare the original identity with the exact projection that survived pipeline preparation. */
export async function runPreparedOnebotTurn<T>(
  handoff: OnebotMessageHandoff,
  messages: readonly ChannelTurnMessage[],
  route: { characterId: string; bindingId: string; externalConversationId: string; eventType: string },
  run: (turn?: CapabilityTurn, getIdentity?: OnebotTurnIdentityLookup) => Promise<T>,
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
    try {
      for (const { message, source, images, urls } of accepted) {
        const bound = await control.turn.bindIdentity(source.identity, source.event);
        if (!bound) return null;
        boundMessages.set(message, { bound, images, urls });
      }
      return await run(control.turn, getIdentity);
    } finally {
      boundMessages = undefined;
    }
  });
}
