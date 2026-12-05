import { createHash } from "node:crypto";
import type { PrismaClient } from "../../../src/generated/prisma/client";
import type { ConversationContextMessage } from "../chat-reply";
import type { ChannelTurnMessage } from "./pipeline";
import { executeA2GeneratedImageAsset, findGeneratedImageAsset, inspectGeneratedImageAsset, prepareA2GeneratedImageAsset, storeA2GeneratedImageObservation, type GeneratedImageAssetScope } from "../image-assets";
import { sanitizeGeneratedImageFacts, type GeneratedImageFacts } from "../image-facts";
import { applyImageDescriptions, describeImages, sanitizeDescription, type ImageUnderstandingSettings } from "../image-understanding";
import { isExplicitMediaQuestion, isLatestGeneratedImageQuestion, isLatestGeneratedPromptQuestion, type MediaVisionBudget } from "../media-questions";
import { getCurrentCapabilityTurn, isOnebotReplyPublicationOpen, type CapabilityTurn } from "./onebot/capability-turn";
import type { OnebotQuotedRequestLookup } from "./onebot/message-handoff";

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Explicit latest-result references only; older/ambiguous references must use an actual quote. */
export async function inspectLatestGeneratedImageForQuestion(
  text: string, input: { prisma: PrismaClient; scope: GeneratedImageAssetScope; settings: ImageUnderstandingSettings | null; budget: MediaVisionBudget },
): Promise<GeneratedImageFacts | null> {
  const wantsVision = isLatestGeneratedImageQuestion(text);
  if (!wantsVision && !isLatestGeneratedPromptQuestion(text)) return null;
  const latest = await input.prisma.message.findFirst({ where: { role: "ASSISTANT", conversation: {
    characterId: input.scope.characterId, channelBindingId: input.scope.bindingId, externalConversationId: input.scope.externalConversationId,
  }, metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { metadata: true } }).catch(() => null);
  const externalId = record(record(record(latest?.metadata).replyDelivery).image).externalMessageId;
  if (typeof externalId !== "string") return null;
  const asset = await findGeneratedImageAsset(input.prisma, input.scope, externalId);
  if (!asset) return null;
  return wantsVision ? inspectGeneratedImageAsset(input.prisma, asset, input.settings, () => input.budget.consume()) : asset.facts;
}

type Quote = NonNullable<ChannelTurnMessage["quotedMessage"]>;
type QuoteAuthority = Readonly<{ turn: CapabilityTurn; getQuotedRequest: OnebotQuotedRequestLookup }>;
type BoundRequest = NonNullable<ReturnType<OnebotQuotedRequestLookup>>;
type A2Request = { readonly turn: CapabilityTurn; readonly read: () => BoundRequest | undefined; submitted: boolean };
const reviewedQuote = new WeakMap<Quote, Quote>();

export function generatedImageWithoutObservation(facts: GeneratedImageFacts | null | undefined): GeneratedImageFacts | undefined {
  return facts ? { ...facts, visual: { status: "not_requested" } } : undefined;
}

export function projectQuotedTurnHistory(rows: readonly ConversationContextMessage[]): ConversationContextMessage[] {
  return rows.map(row => row.generatedImage ? { ...row, generatedImage: generatedImageWithoutObservation(row.generatedImage) } : row);
}

/** Use only the protocol quote and nonvisual facts for records; A2 captions are prompt-local. */
export function quoteForStorage(quote: Quote): Quote {
  const { images: _images, imageTextParts: _parts, image, ...rest } = reviewedQuote.get(quote) ?? quote;
  const safeImage = generatedImageWithoutObservation(sanitizeGeneratedImageFacts(image));
  return { ...rest, ...(safeImage ? { image: safeImage } : {}) };
}

export function isQuotedImageRequest(message: ChannelTurnMessage): boolean {
  return Boolean(message.quotedMessage && isExplicitMediaQuestion(message.commandText ?? "", true));
}

/** Bind on the original projection before A1 may replace a message object. */
export function prepareQuotedImageRequests(messages: readonly ChannelTurnMessage[], authority?: QuoteAuthority) {
  const requests = new WeakMap<ChannelTurnMessage, A2Request>();
  if (!authority || authority.turn !== getCurrentCapabilityTurn()) return requests;
  for (const source of messages) {
    if (!isQuotedImageRequest(source)) continue;
    const request = authority.getQuotedRequest(source);
    if (!request) continue;
    requests.set(source, { turn: authority.turn, submitted: false, read: () => {
      const current = authority.getQuotedRequest(source);
      if (current?.identity === request.identity && current.quote === request.quote) return current;
    } });
  }
  return requests;
}

const capability = "vision.quoted" as const;
const trigger = "conversation_understanding" as const;

type A2Services = {
  prepareAsset: typeof prepareA2GeneratedImageAsset;
  executeAsset: typeof executeA2GeneratedImageAsset;
  storeAsset?: typeof storeA2GeneratedImageObservation;
  describe: typeof describeImages;
};

/** Verified sources only; cache entries contain data, never authority or an enriched quote. */
export async function attachQuotedImageDescriptions(
  messages: ChannelTurnMessage[], input: { prisma: PrismaClient; scope: GeneratedImageAssetScope; settings: ImageUnderstandingSettings | null; budget: MediaVisionBudget;
    requests?: ReturnType<typeof prepareQuotedImageRequests>; lineage?: WeakMap<ChannelTurnMessage, ChannelTurnMessage> },
  services: A2Services = { prepareAsset: prepareA2GeneratedImageAsset, executeAsset: executeA2GeneratedImageAsset, storeAsset: storeA2GeneratedImageObservation, describe: describeImages },
): Promise<ChannelTurnMessage[]> {
  const { prisma, scope, settings, budget } = input;
  const ordinary = new Map<string, string>();
  const generated = new Map<string, GeneratedImageFacts>();
  const results: ChannelTurnMessage[] = [];
  const outputRequests = new WeakMap<ChannelTurnMessage, () => BoundRequest | undefined>();
  // Stable per-message order: a hit needs its own grant even when the previous miss used the final budget slot.
  for (const message of messages) {
    const quoted = message.quotedMessage;
    if (!quoted) { results.push(message); continue; }
    let safeQuote = quoteForStorage(quoted);
    const source = input.lineage?.get(message) ?? message;
    const prepared = input.requests?.get(source);
    const read = () => {
      if (!prepared || prepared.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen() || message.readOnly
        || message.quotedMessage !== quoted || source.quotedMessage !== quoted || message.commandText !== source.commandText
        || message.externalMessageId !== source.externalMessageId || message.authorOpenId !== source.authorOpenId
        || message.authorPlatformUid !== source.authorPlatformUid) return;
      const request = prepared.read();
      const association = request?.identity.association;
      if (!association || association.characterId !== scope.characterId || association.bindingId !== scope.bindingId
        || association.conversationKey !== scope.externalConversationId) return;
      return request;
    };
    const request = read();
    const project = (observed = safeQuote) => {
      const output = { ...message, quotedMessage: observed };
      if (reviewedQuote.has(observed)) outputRequests.set(output, read);
      results.push(output);
    };
    if (!prepared || !request || !settings || prepared.submitted) { project(); continue; }
    const { identity, quote } = request;
    const { characterId, bindingId, authorKey, sourceMessageId, connectionId, accountQq, channel, tempGroupId } = identity.association;
    const expected = { characterId, authorKey, sourceMessageId, capability, trigger };
    const turn = prepared.turn;
    // A sent private asset row is keyed by peer, without proof of a temporary-session group.
    const asset = quote.isSelf && !tempGroupId ? await services.prepareAsset(prisma, scope, quote.messageId).catch(() => null) : null;
    if (!read() || prepared.submitted) { project(); continue; }
    if (asset) {
      safeQuote = { ...safeQuote, image: asset.facts };
      const cached = generated.get(asset.assetKey) ?? asset.cachedFacts;
      const hit = cached?.visual.status === "ok" && Boolean(cached.visual.description);
      if (!hit && budget.remaining < 1) { project(); continue; }
      const grant = turn.authorize({ identity, capability, trigger, addressedToSelf: source.addressedToSelf === true });
      if (!grant.allowed || (!hit && budget.remaining < 1) || !turn.consume(grant, expected)) { project(); continue; }
      prepared.submitted = true;
      if (hit && cached) {
        const enriched = { ...safeQuote, image: cached };
        reviewedQuote.set(enriched, safeQuote);
        project(enriched);
        continue;
      }
      try {
        if (!budget.consume()) { project(); continue; }
        const facts = await services.executeAsset(asset, settings);
        if (!read() || facts.visual.status !== "ok" || !facts.visual.description) { project(); continue; }
        generated.set(asset.assetKey, facts);
        await services.storeAsset?.(prisma, asset, facts, settings).catch(() => false);
        if (!read()) { project(); continue; }
        const enriched = { ...safeQuote, image: facts };
        reviewedQuote.set(enriched, safeQuote);
        project(enriched);
      } catch { project(); }
      continue;
    }
    const index = quote.images.findIndex(ref => Boolean(ref.url));
    const ref = quote.images[index];
    if (!ref) { project(); continue; }
    const key = JSON.stringify([connectionId, accountQq, characterId, bindingId, channel, scope.externalConversationId, tempGroupId,
      quote.messageId, quote.authorQq, index, ref.segmentIndex, ref.mediaKind, createHash("sha256").update(ref.url!).digest("hex")]);
    const cached = ordinary.get(key);
    if (!cached && budget.remaining < 1) { project(); continue; }
    const grant = turn.authorize({ identity, capability, trigger, addressedToSelf: source.addressedToSelf === true });
    if (!grant.allowed || (!cached && budget.remaining < 1) || !turn.consume(grant, expected)) { project(); continue; }
    prepared.submitted = true;
    let description = cached;
    if (!description) {
      try {
        if (!budget.consume()) { project(); continue; }
        const answer = await services.describe([ref], settings, { characterId, channelBindingId: bindingId });
        if (!read()) { project(); continue; }
        description = answer[0] ? sanitizeDescription(answer[0]) ?? undefined : undefined;
        if (description) ordinary.set(key, description);
      } catch { project(); continue; }
    }
    if (!description) { project(); continue; }
    const descriptions: Array<string | undefined> = [];
    descriptions[index] = description;
    const enriched = { ...safeQuote, content: applyImageDescriptions(safeQuote.content ?? "[图片]", descriptions, quote.imageTextParts).slice(0, 2000) };
    reviewedQuote.set(enriched, safeQuote);
    project(enriched);
  }
  // If a later row awaited I/O while the turn closed, do not release an earlier
  // row's observation either. The underlying text quote remains available.
  return results.map(row => {
    const quote = row.quotedMessage;
    if (!quote || !reviewedQuote.has(quote)) return row;
    return outputRequests.get(row)?.() ? row : { ...row, quotedMessage: quoteForStorage(quote) };
  });
}
