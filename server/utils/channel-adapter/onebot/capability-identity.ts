import type { IdentityKind } from "../../../../shared/types/identities";
import { getPrisma } from "../../prisma";
import { readOnebotMessageAssociation, type OnebotResolvedEvent } from "./client";
import { selectOnebotBinding, type OnebotBindingRecord, type OnebotConnectionRecord } from "./configure";
import { isOwnerActor } from "./identity";
import { readOnebotReceivingConnection } from "./supervise";
import { ONEBOT_PLATFORM } from "./types";

declare const identityBrand: unique symbol;
export type CapabilityIdentity = Readonly<{
  [identityBrand]: true;
  association: MessageAssociation;
  entrySnapshot: Readonly<{ isOwner?: boolean; kind?: IdentityKind }>;
}>;

export type MessageAssociation = Readonly<{
  connectionId: string;
  accountQq: string;
  bindingId: string;
  characterId: string;
  channel: "qq-group" | "qq-private";
  conversationKey: string;
  groupId: string;
  tempGroupId: string;
  authorKey: string;
  sourceMessageId: string;
}>;

export type OnebotCapabilityRoute = Pick<OnebotConnectionRecord, "id" | "platform" | "accountQq"> & {
  bindings: readonly Pick<OnebotBindingRecord, "id" | "characterId" | "routingKey">[];
};

export function readMessageAssociation(
  connection: OnebotCapabilityRoute, host: OnebotResolvedEvent,
): MessageAssociation | null {
  const message = readOnebotMessageAssociation(host);
  const connectionId = readOnebotReceivingConnection(host);
  if (!message || !connectionId || connectionId !== connection.id
    || connection.platform !== ONEBOT_PLATFORM || !message.userId) return null;
  const accountQq = connection.accountQq.trim() || message.selfId;
  if (!accountQq || (message.selfId && message.selfId !== accountQq) || message.userId === accountQq) return null;
  const binding = selectOnebotBinding(connection.bindings, message);
  if (!binding?.id || !binding.characterId) return null;
  return Object.freeze({
    connectionId, accountQq, bindingId: binding.id, characterId: binding.characterId,
    channel: message.messageType === "group" ? "qq-group" : "qq-private",
    conversationKey: message.conversationKey, groupId: message.groupId, tempGroupId: message.tempGroupId,
    authorKey: message.userId, sourceMessageId: message.messageId,
  });
}

export function sameMessageScope(left: MessageAssociation, right: MessageAssociation): boolean {
  return left.connectionId === right.connectionId && left.accountQq === right.accountQq
    && left.bindingId === right.bindingId && left.characterId === right.characterId
    && left.channel === right.channel && left.conversationKey === right.conversationKey
    && left.groupId === right.groupId && left.tempGroupId === right.tempGroupId;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function readBindingFacts(message: MessageAssociation) {
  return getPrisma().$transaction(async tx => {
    const connection = await tx.platformConnection.findUnique({
      where: { id: message.connectionId, platform: ONEBOT_PLATFORM, status: { not: "DISABLED" } },
      select: {
        id: true, platform: true, status: true, platformAccountKey: true, metadata: true,
        characterBindings: {
          where: { status: "ACTIVE" },
          select: { id: true, characterId: true, routingKey: true },
        },
      },
    });
    if (!connection || connection.id !== message.connectionId || connection.platform !== ONEBOT_PLATFORM
      || connection.status === "DISABLED") return null;
    const metadata = asRecord(connection.metadata);
    const accountQq = (typeof metadata.qqNumber === "string" && metadata.qqNumber.trim())
      || connection.platformAccountKey?.trim();
    if (!accountQq || accountQq !== message.accountQq) return null;
    const route = selectOnebotBinding(connection.characterBindings, {
      messageType: message.channel === "qq-group" ? "group" : "private", groupId: message.groupId,
    }, { requireUnique: true });
    if (route?.id !== message.bindingId || route.characterId !== message.characterId) return null;
    const character = await tx.character.findUnique({
      where: { id: route.characterId },
      select: { modelConfig: true },
    });
    if (!character) return null;
    const identity = await tx.externalIdentity.findUnique({
      where: { platform_platformUid: { platform: ONEBOT_PLATFORM, platformUid: message.authorKey } },
      select: { kind: true },
    });
    const ownerQq = typeof metadata.ownerQq === "string" ? metadata.ownerQq.trim() : "";
    const kind: IdentityKind = identity?.kind ?? "UNKNOWN";
    return {
      principal: Object.freeze({
        isOwner: /^\d{5,15}$/.test(ownerQq) && isOwnerActor(ownerQq, message.authorKey),
        kind,
        kindConfirmed: kind === "HUMAN",
      }),
      modelConfig: asRecord(character.modelConfig),
    };
  }, { isolationLevel: "RepeatableRead" });
}
