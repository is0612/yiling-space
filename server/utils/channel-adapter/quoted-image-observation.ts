import { createHash } from "node:crypto";
import type { PrismaClient } from "../../../src/generated/prisma/client";
import { readPublicGeneratedImageFacts } from "../public-chat-history";
import type { ConversationContextMessage } from "../chat-reply";
import type { ChannelTurnMessage } from "./pipeline";
import { executeA2GeneratedImageAsset, executeA3GeneratedImageAsset, prepareA2GeneratedImageAsset, prepareA3GeneratedImageAsset, storeA2GeneratedImageObservation, storeA3GeneratedImageObservation, type GeneratedImageAssetScope } from "../image-assets";
import { sanitizeGeneratedImageFacts, type GeneratedImageFacts } from "../image-facts";
import { applyImageDescriptions, describeImages, sanitizeDescription, type ImageUnderstandingSettings } from "../image-understanding";
import { isExplicitMediaQuestion, isLatestGeneratedImageQuestion, isLatestGeneratedPromptQuestion, type MediaVisionBudget } from "../media-questions";
import { getCurrentCapabilityTurn, isOnebotReplyPublicationOpen, type CapabilityTurn } from "./onebot/capability-turn";
import type { OnebotLatestImageRequestLookup, OnebotQuotedRequestLookup } from "./onebot/message-handoff";

type LatestImageAuthority = Readonly<{ turn: CapabilityTurn; getLatestImageRequest: OnebotLatestImageRequestLookup }>;
type LatestImageIntent = "prompt" | "vision";
function latestImageIntent(text: string): LatestImageIntent | undefined {
  // Asking for the prompt can include vision verbs such as 描述. Treat that as a facts-only request.
  if (isLatestGeneratedPromptQuestion(text)) return "prompt";
  if (isLatestGeneratedImageQuestion(text)) return "vision";
}

/** History protection depends on intent, even when the protocol, author or target is rejected. */
export function isLatestImageObservationIntent(source: ChannelTurnMessage): boolean {
  return latestImageIntent(source.commandText ?? "") !== undefined;
}

export function prepareLatestImageRequest(messages: readonly ChannelTurnMessage[], authority?: LatestImageAuthority) {
  const source = messages.length === 1 ? messages[0] : undefined;
  if (!source || !authority || authority.turn !== getCurrentCapabilityTurn()) return;
  const first = authority.getLatestImageRequest(source);
  if (!first || first.identity.kind === "AI" || (first.identity.association.channel === "qq-group" && !first.addressedToSelf)) return;
  const intent = latestImageIntent(first.commandText);
  if (!intent) return;
  const request = Object.freeze({ source, intent, turn: authority.turn, read: () => {
    if (authority.turn !== getCurrentCapabilityTurn() || !isOnebotReplyPublicationOpen()) return;
    const current = authority.getLatestImageRequest(source);
    if (current?.identity === first.identity && current.commandText === first.commandText && current.addressedToSelf === first.addressedToSelf) return current;
  } });
  latestImagePlans.add(request);
  return request;
}

const latestImagePlans = new WeakSet<object>();
const submittedLatestRequests = new WeakSet<ChannelTurnMessage>();
type LatestImageServices = {
  prepare: typeof prepareA3GeneratedImageAsset;
  execute: typeof executeA3GeneratedImageAsset;
  store?: typeof storeA3GeneratedImageObservation;
};

/** One validated request, one target, and no fallback to the legacy A9 inspection. */
export async function inspectLatestGeneratedImageForQuestion(
  source: ChannelTurnMessage, input: { prisma: PrismaClient; scope: GeneratedImageAssetScope; settings: ImageUnderstandingSettings | null;
    budget: MediaVisionBudget; request?: ReturnType<typeof prepareLatestImageRequest> },
  services: LatestImageServices = { prepare: prepareA3GeneratedImageAsset, execute: executeA3GeneratedImageAsset, store: storeA3GeneratedImageObservation },
): Promise<GeneratedImageFacts | null> {
  const { request, scope, prisma, settings, budget } = input;
  if (!request || !latestImagePlans.has(request) || request.source !== source || request.turn !== getCurrentCapabilityTurn()) return null;
  const incoming = request.read();
  if (!incoming) return null;
  const { identity, addressedToSelf } = incoming;
  const { characterId, bindingId, conversationKey, connectionId, accountQq, tempGroupId, authorKey, sourceMessageId } = identity.association;
  if (characterId !== scope.characterId || bindingId !== scope.bindingId || conversationKey !== scope.externalConversationId || tempGroupId) return null;
  const isCurrent = () => request.read()?.identity === identity;
  try {
    const asset = await services.prepare(prisma, { characterId, bindingId, externalConversationId: conversationKey, connectionId, accountQq, tempGroupId });
    if (!asset || !isCurrent()) return null;
    const facts = generatedImageWithoutObservation(asset.facts) ?? null;
    if (request.intent === "prompt" || !settings || submittedLatestRequests.has(source)) return facts;
    const cached = asset.cachedFacts;
    const hit = cached?.visual.status === "ok" && Boolean(cached.visual.description);
    if (!hit && budget.remaining < 1) return facts;
    const capability = "vision.latest_generated" as const;
    const trigger = "conversation_understanding" as const;
    const expected = { characterId, authorKey, sourceMessageId, capability, trigger };
    const grant = request.turn.authorize({ identity, capability, trigger, addressedToSelf });
    if (!grant.allowed || (!hit && budget.remaining < 1) || !isCurrent() || !request.turn.consume(grant, expected)) return facts;
    submittedLatestRequests.add(source);
    if (hit && cached) return isCurrent() ? cached : facts;
    if (!budget.consume()) return facts;
    const observed = await services.execute(asset, settings, isCurrent);
    if (!isCurrent() || observed.visual.status !== "ok" || !observed.visual.description) return facts;
    await services.store?.(prisma, asset, observed, settings, isCurrent).catch(() => false);
    return isCurrent() ? observed : facts;
  } catch { return null; }
}

type Quote = NonNullable<ChannelTurnMessage["quotedMessage"]>;
type QuoteAuthority = Readonly<{ turn: CapabilityTurn; getQuotedRequest: OnebotQuotedRequestLookup }>;
type BoundRequest = NonNullable<ReturnType<OnebotQuotedRequestLookup>>;
type A2Request = { readonly turn: CapabilityTurn; readonly read: () => BoundRequest | undefined; submitted: boolean };
const reviewedQuote = new WeakMap<Quote, Quote>();

/** A2 enrichment is tracked by exact output identity, not by recognizing caption text. */
export function hasCurrentQuotedVisionDescription(message: ChannelTurnMessage): boolean {
  return message.quotedMessage !== undefined && reviewedQuote.has(message.quotedMessage);
}

export function generatedImageWithoutObservation(facts: GeneratedImageFacts | null | undefined): GeneratedImageFacts | undefined {
  return facts ? { ...facts, visual: { status: "not_requested" } } : undefined;
}

export function projectQuotedTurnHistory(rows: readonly ConversationContextMessage[], latestImageIntent = false): ConversationContextMessage[] {
  return rows.map(row => {
    if (!row.generatedImage) return row;
    if (!latestImageIntent) return { ...row, generatedImage: readPublicGeneratedImageFacts(row.generatedImage) };
    // Only the validated A3 target may supply generation facts for this question.
    const { generatedImage: _generatedImage, ...publicRow } = row;
    return publicRow;
  });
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
      input.lineage?.set(output, source);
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
