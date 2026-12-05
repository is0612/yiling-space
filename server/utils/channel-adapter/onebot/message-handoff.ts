import type { CapabilityTtl } from "../../capability-ttl";
import type { ChannelReplySender, ChannelTurnMessage } from "../pipeline";
import type { CapabilityIdentity } from "./capability-identity";
import type { CapabilityTurn, OnebotCapabilityRuntime } from "./capability-turn";
import type { OnebotResolvedEvent } from "./client";

export type OnebotMessageSource = Readonly<{ event: OnebotResolvedEvent; identity: CapabilityIdentity }>;
export type OnebotMessageHandoff = Readonly<{
  runtime: OnebotCapabilityRuntime;
  ttl: CapabilityTtl;
  connectionId?: string;
  originals: readonly OnebotMessageSource[];
  projected: WeakMap<ChannelTurnMessage, OnebotMessageSource>;
}>;

/** Compare the original identity with the exact projection that survived pipeline preparation. */
export async function runPreparedOnebotTurn<T>(
  handoff: OnebotMessageHandoff,
  messages: readonly ChannelTurnMessage[],
  route: { characterId: string; bindingId: string; externalConversationId: string; eventType: string },
  run: (turn?: CapabilityTurn) => Promise<T>,
  baseSender?: ChannelReplySender,
): Promise<T | null> {
  const { runtime } = handoff;
  const originals = new Set(handoff.originals);
  const accepted: OnebotMessageSource[] = [];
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
    accepted.push(source);
  }
  const retained = new Set(accepted);
  for (const source of handoff.originals) {
    if (!retained.has(source)) runtime.releasePending(source.identity, source.event);
  }
  const identities = accepted.map(source => source.identity);
  if (!baseSender && !identities.length) return run();
  const control = baseSender ? runtime.beginCapabilityTurn({ ...route, connectionId: handoff.connectionId ?? identities[0]?.association.connectionId,
    conversationKey: route.externalConversationId }, identities, baseSender, handoff.ttl)
    : runtime.beginTurn(identities, handoff.ttl);
  if (!control) return null;
  return control.turn.run(async () => {
    for (const { identity, event } of accepted) {
      if (!await control.turn.bindIdentity(identity, event)) return null;
    }
    return run(control.turn);
  });
}
