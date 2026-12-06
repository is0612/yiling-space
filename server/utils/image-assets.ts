import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Prisma, type PrismaClient } from "../../src/generated/prisma/client";
import { dataPath } from "./data-dir";
import { describeImageBuffer, type ImageUnderstandingSettings } from "./image-understanding";

export type GeneratedImageAssetScope = { characterId: string; bindingId: string; externalConversationId: string };
import { sanitizeGeneratedImageFacts, type GeneratedImageFacts } from "./image-facts";
export type ScopedGeneratedImageAsset = { messageId: string; scope: GeneratedImageAssetScope; path: string; facts: GeneratedImageFacts };
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function readGeneratedImageFacts(metadata: unknown): GeneratedImageFacts | null {
  const image = record(record(metadata).image);
  if (typeof image.path !== "string" || !image.path.startsWith("images/")) return null;
  const generation = record(image.generation);
  const vision = record(image.vision);
  const description = typeof vision.description === "string" ? vision.description.trim().slice(0, 400) : "";
  const status = ["not_requested", "disabled", "ok", "failed", "budget_exhausted", "missing_file"].includes(String(vision.status))
    ? vision.status as GeneratedImageFacts["visual"]["status"] : "not_requested";
  const mode = generation.mode === "image_to_image" ? "image_to_image" as const : "text_to_image" as const;
  return sanitizeGeneratedImageFacts({ origin: "self_generated", mode,
    ...(typeof generation.generatedAt === "string" && Number.isFinite(Date.parse(generation.generatedAt)) ? { generatedAt: generation.generatedAt } : {}),
    ...(typeof generation.prompt === "string" ? { requestedDescription: generation.prompt.slice(0, 1200) } : {}),
    visual: status === "ok" && description ? { status: "ok", description } : { status: status === "ok" ? "failed" : status },
  });
}

/** Every query is constrained to one role, binding and conversation; duplicate ids fail closed. */
export async function findGeneratedImageAsset(prisma: PrismaClient, scope: GeneratedImageAssetScope, externalMessageId: string): Promise<ScopedGeneratedImageAsset | null> {
  if (!scope.characterId || !scope.bindingId || !scope.externalConversationId || !/^-?\d+$/u.test(externalMessageId)) return null;
  const rows = await prisma.message.findMany({ where: { role: "ASSISTANT", conversation: {
    characterId: scope.characterId, channelBindingId: scope.bindingId, externalConversationId: scope.externalConversationId,
  }, AND: [{ metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } },
    { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: externalMessageId } }] }, select: { id: true, metadata: true }, take: 2 }).catch(() => []);
  if (rows.length !== 1) return null;
  const row = rows[0]!;
  const image = record(record(row.metadata).image);
  const facts = readGeneratedImageFacts(row.metadata);
  return facts && typeof image.path === "string" ? { messageId: row.id, scope: { ...scope }, path: image.path, facts } : null;
}

/** Only server-owned files under this role's image directory may be read. */
export async function readGeneratedImageBuffer(asset: ScopedGeneratedImageAsset): Promise<{ buffer: Buffer; mime: string } | null> {
  if (!/^[a-zA-Z0-9_-]+$/u.test(asset.scope.characterId)) return null;
  const relative = asset.path.replace(/\\/gu, "/");
  if (!relative.startsWith(`images/${asset.scope.characterId}/`) || path.isAbsolute(relative) || relative.split("/").includes("..")) return null;
  try {
    const root = await fs.realpath(dataPath("images", asset.scope.characterId));
    const candidate = await fs.realpath(dataPath(relative));
    if (!candidate.startsWith(root + path.sep)) return null;
    const stat = await fs.stat(candidate);
    if (!stat.isFile() || stat.size < 1 || stat.size > 4 * 1024 * 1024) return null;
    const buffer = await fs.readFile(candidate);
    if (!buffer.length || buffer.length > 4 * 1024 * 1024) return null;
    const sharp = (await import("sharp")).default;
    const metadata = await sharp(buffer).metadata();
    const mime = metadata.format === "jpeg" ? "image/jpeg" : metadata.format === "png" ? "image/png" : metadata.format === "webp" ? "image/webp" : "";
    return mime ? { buffer, mime } : null;
  } catch { return null; }
}

/** Lazy inspection: caller provides the existing vision switch/settings and shared per-turn budget. */
export async function inspectGeneratedImageAsset(prisma: PrismaClient, asset: ScopedGeneratedImageAsset, settings: ImageUnderstandingSettings | null, consumeBudget: () => boolean): Promise<GeneratedImageFacts> {
  const verified = await prisma.message.findFirst({ where: { id: asset.messageId, role: "ASSISTANT", conversation: {
    characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId, externalConversationId: asset.scope.externalConversationId,
  } }, select: { metadata: true } }).catch(() => null);
  const storedImage = record(record(verified?.metadata).image);
  if (!verified || storedImage.path !== asset.path) return { ...asset.facts, visual: { status: "missing_file" } };
  const verifiedFacts = readGeneratedImageFacts(verified.metadata);
  if (verifiedFacts?.visual.status === "ok") return verifiedFacts;
  if (!settings) return { ...asset.facts, visual: { status: "disabled" } };
  if (!consumeBudget()) return { ...asset.facts, visual: { status: "budget_exhausted" } };
  const image = await readGeneratedImageBuffer(asset);
  const description = image ? await describeImageBuffer(image, settings, { characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId }).catch(() => null) : null;
  const visual: GeneratedImageFacts["visual"] = !image ? { status: "missing_file" } : description ? { status: "ok", description } : { status: "failed" };
  try {
    const row = await prisma.message.findFirst({ where: { id: asset.messageId, role: "ASSISTANT", conversation: {
      characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId, externalConversationId: asset.scope.externalConversationId,
    } }, select: { metadata: true } });
    if (row) {
      const metadata = record(row.metadata);
      const storedImage = record(metadata.image);
      if (storedImage.path === asset.path) await prisma.message.updateMany({ where: { id: asset.messageId, conversation: {
        characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId, externalConversationId: asset.scope.externalConversationId,
      } }, data: { metadata: { ...metadata, image: { ...storedImage, vision: { ...visual, model: settings.model, observedAt: new Date().toISOString() } } } as Prisma.InputJsonObject } });
    }
  } catch { /* A diagnostic write cannot turn a successful read into a failed chat. */ }
  return { ...asset.facts, visual };
}

export type PreparedA2GeneratedImageAsset = Readonly<{
  /** Private, version-bound cache key; never put it in a prompt or message metadata. */
  assetKey: string;
  facts: GeneratedImageFacts;
  /** Content only, not permission to release it. The A2 caller must authorize every request. */
  cachedFacts: GeneratedImageFacts | null;
}>;

type A2AssetSnapshot = ScopedGeneratedImageAsset & { metadata: Prisma.InputJsonObject };
const preparedA2Assets = new WeakMap<PreparedA2GeneratedImageAsset, A2AssetSnapshot>();
const executedA2Results = new WeakMap<GeneratedImageFacts, { prepared: PreparedA2GeneratedImageAsset; model: string }>();

function prepareAssetFacts(row: { id: string; metadata: unknown }, scope: GeneratedImageAssetScope, externalMessageId: string, versionScope: readonly string[] = []) {
  const { characterId, bindingId, externalConversationId } = scope;
  const metadata = record(row.metadata);
  const receipt = record(record(metadata.replyDelivery).image);
  if (!row.id || receipt.status !== "sent" || receipt.externalMessageId !== externalMessageId) return null;
  const image = record(metadata.image);
  const relative = image.path;
  const prefix = `images/${characterId}/`;
  // Check only the stored relative path here. Filesystem validation and reads belong to execution.
  if (typeof relative !== "string" || !relative.startsWith(prefix) || /[\\:\u0000-\u001f]/u.test(relative)
    || relative.slice(prefix.length).split("/").some(segment => !segment || segment === "." || segment === "..")) return null;
  const storedFacts = readGeneratedImageFacts(metadata);
  if (!storedFacts) return null;
  const facts: GeneratedImageFacts = Object.freeze({ ...storedFacts, visual: Object.freeze({ status: "not_requested" as const }) });
  const generation = record(image.generation);
  const version = [row.id, characterId, bindingId, externalConversationId, externalMessageId, relative,
    receipt.sentAt, generation.generatedAt, generation.mode, generation.model, generation.provider, generation.prompt, image.width, image.height, ...versionScope];
  const assetKey = createHash("sha256").update(JSON.stringify(version)).digest("hex");
  const vision = record(image.vision);
  const generatedAt = typeof generation.generatedAt === "string" ? Date.parse(generation.generatedAt) : Number.NaN;
  const observedAt = typeof vision.observedAt === "string" ? Date.parse(vision.observedAt) : Number.NaN;
  return { metadata, facts, relative, storedFacts, assetKey, generatedAt, observedAt, observedVersion: vision.assetVersion };
}

/** Resolve an exact sent receipt and take the path, version and cached facts from the same authoritative row. */
export async function prepareA2GeneratedImageAsset(prisma: PrismaClient, scope: GeneratedImageAssetScope, externalMessageId: string): Promise<PreparedA2GeneratedImageAsset | null> {
  const { characterId, bindingId, externalConversationId } = scope;
  if (!/^[a-zA-Z0-9_-]+$/u.test(characterId) || !bindingId || !externalConversationId || !/^-?\d+$/u.test(externalMessageId)) return null;
  const rows = await prisma.message.findMany({ where: { role: "ASSISTANT", conversation: {
    characterId, channelBindingId: bindingId, externalConversationId,
  }, AND: [{ metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } },
    { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: externalMessageId } }] },
  select: { id: true, metadata: true }, take: 2 }).catch(() => []);
  if (rows.length !== 1) return null;
  const row = rows[0]!;
  const source = prepareAssetFacts(row, { characterId, bindingId, externalConversationId }, externalMessageId);
  if (!source) return null;
  const { metadata, facts, relative, storedFacts, assetKey, generatedAt, observedAt } = source;
  // Legacy observations have no version field. Their same-row/path association can be
  // used unless known timestamps show that the observation predates this generation.
  const stale = Number.isFinite(generatedAt) && Number.isFinite(observedAt) && observedAt < generatedAt;
  const cachedFacts = !stale && storedFacts.visual.status === "ok"
    ? Object.freeze({ ...facts, visual: Object.freeze(storedFacts.visual) }) : null;
  const prepared = Object.freeze({ assetKey, facts, cachedFacts });
  preparedA2Assets.set(prepared, {
    messageId: row.id, scope: { characterId, bindingId, externalConversationId }, path: relative, facts,
    metadata: structuredClone(metadata) as Prisma.InputJsonObject,
  });
  return prepared;
}

/** Invoke immediately after A2 consumption and budget debit. Never reads or writes shared vision metadata. */
export function executeA2GeneratedImageAsset(prepared: PreparedA2GeneratedImageAsset, settings: ImageUnderstandingSettings): Promise<GeneratedImageFacts> {
  const asset = preparedA2Assets.get(prepared);
  if (!asset) return Promise.reject(new TypeError("Unverified A2 generated image asset"));
  const model = settings.model;
  return readGeneratedImageBuffer(asset).then(async (image): Promise<GeneratedImageFacts> => {
    if (!image) return { ...asset.facts, visual: { status: "missing_file" } };
    const description = await describeImageBuffer(image, settings, {
      characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId,
    }).catch(() => null);
    if (!description) return { ...asset.facts, visual: { status: "failed" } };
    const result = Object.freeze({ ...asset.facts, visual: Object.freeze({ status: "ok" as const, description }) });
    executedA2Results.set(result, { prepared, model });
    return result;
  });
}

/** Submit only while the A2 caller's turn is current. Races drop this optional cache write. */
export function storeA2GeneratedImageObservation(prisma: PrismaClient, prepared: PreparedA2GeneratedImageAsset,
  result: GeneratedImageFacts, settings: ImageUnderstandingSettings): Promise<boolean> {
  const asset = preparedA2Assets.get(prepared);
  const execution = executedA2Results.get(result);
  if (!asset || execution?.prepared !== prepared || execution.model !== settings.model
    || result.visual.status !== "ok" || !result.visual.description) return Promise.resolve(false);
  executedA2Results.delete(result);
  const previous = asset.metadata;
  const image = previous.image as Prisma.InputJsonObject;
  const metadata: Prisma.InputJsonObject = { ...previous, image: { ...image, vision: {
    status: "ok", description: result.visual.description, model: execution.model, observedAt: new Date().toISOString(),
  } } };
  // Match the exact observed JSON snapshot as well as the scoped row. A concurrent change
  // to delivery, image version, or unrelated metadata must not be overwritten.
  return prisma.message.updateMany({ where: { id: asset.messageId, role: "ASSISTANT", conversation: {
    characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId, externalConversationId: asset.scope.externalConversationId,
  }, metadata: { equals: previous } }, data: { metadata } }).then(({ count }) => count === 1, () => false);
}

export type A3GeneratedImageAssetScope = Readonly<GeneratedImageAssetScope & { connectionId: string; accountQq: string; tempGroupId: string }>;

declare const preparedA3Brand: unique symbol;
export type PreparedA3GeneratedImageAsset = Readonly<{
  [preparedA3Brand]: true;
  assetKey: string;
  facts: GeneratedImageFacts;
  /** Content only; the current request must consume a grant before releasing it. */
  cachedFacts: GeneratedImageFacts | null;
}>;

type A3AssetSnapshot = ScopedGeneratedImageAsset & { metadata: Prisma.InputJsonObject; scopedWhere: Prisma.MessageWhereInput };
const preparedA3Assets = new WeakMap<PreparedA3GeneratedImageAsset, A3AssetSnapshot>();
const executedA3Results = new WeakMap<GeneratedImageFacts, { prepared: PreparedA3GeneratedImageAsset; model: string }>();
const a3AssetSelect = {
  id: true, role: true, metadata: true,
  conversation: { select: { id: true, characterId: true, channelBindingId: true, externalConversationId: true,
    channelBinding: { select: { id: true, characterId: true, connectionId: true, status: true,
      connection: { select: { id: true, platform: true, status: true, platformAccountKey: true, metadata: true } },
    } },
  } },
} satisfies Prisma.MessageSelect;
type A3AssetRow = Prisma.MessageGetPayload<{ select: typeof a3AssetSelect }>;

function a3AssetMatchesScope(row: A3AssetRow, scope: A3GeneratedImageAssetScope): boolean {
  const conversation = row.conversation;
  const binding = conversation?.channelBinding;
  const connection = binding?.connection;
  const configuredAccount = record(connection?.metadata).qqNumber;
  const account = (typeof configuredAccount === "string" && configuredAccount.trim()) || connection?.platformAccountKey?.trim();
  return row.role === "ASSISTANT" && !!conversation?.id && conversation.characterId === scope.characterId
    && conversation.channelBindingId === scope.bindingId && conversation.externalConversationId === scope.externalConversationId
    && binding?.id === scope.bindingId && binding.characterId === scope.characterId && binding.connectionId === scope.connectionId
    && binding.status === "ACTIVE" && connection?.id === scope.connectionId && connection.platform === "qq-onebot"
    && connection.status !== "DISABLED" && account === scope.accountQq;
}

/** Select the latest sent row first. Invalid evidence never selects an older row. */
export async function prepareA3GeneratedImageAsset(prisma: PrismaClient, scope: A3GeneratedImageAssetScope): Promise<PreparedA3GeneratedImageAsset | null> {
  const { characterId, bindingId, externalConversationId, connectionId, accountQq, tempGroupId } = scope;
  // A known temporary request has no supported target scope. A regular private request
  // also needs a receipt proving delivery through the regular route, not only c:peer.
  if (tempGroupId !== "" || !/^[a-zA-Z0-9_-]+$/u.test(characterId) || !bindingId || !connectionId
    || !/^[gc]:\d+$/u.test(externalConversationId) || !/^\d+$/u.test(accountQq)) return null;
  const scoped: A3GeneratedImageAssetScope = { characterId, bindingId, externalConversationId, connectionId, accountQq, tempGroupId };
  const connection = { id: connectionId, platform: "qq-onebot", status: { not: "DISABLED" as const } };
  const binding = { id: bindingId, characterId, connectionId, status: "ACTIVE" as const, connection };
  const conversation = { characterId, channelBindingId: bindingId, externalConversationId, channelBinding: binding };
  const sent = { metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } };
  try {
    const latest = await prisma.message.findFirst({ where: { role: "ASSISTANT", conversation, ...sent },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: a3AssetSelect });
    if (!latest || !a3AssetMatchesScope(latest, scoped)) return null;
    const firstReceipt = record(record(record(latest.metadata).replyDelivery).image);
    const externalId = firstReceipt.externalMessageId;
    if (typeof externalId !== "string" || !/^-?\d+$/u.test(externalId) || /^-?0+$/u.test(externalId)) return null;
    const privateChat = externalConversationId.startsWith("c:");
    if (privateChat && firstReceipt.privateSource !== "regular") return null;
    const versionScope = [connectionId, accountQq, latest.conversation.id, ...(privateChat ? ["regular"] : [])];
    const first = prepareAssetFacts(latest, scoped, externalId, versionScope);
    if (!first || !Number.isFinite(first.generatedAt)) return null;
    const rows = await prisma.message.findMany({ where: { role: "ASSISTANT", conversation: { ...conversation, id: latest.conversation.id },
      AND: [sent, { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: externalId } }] },
      select: a3AssetSelect, take: 2 });
    const row = rows.length === 1 ? rows[0] : undefined;
    if (!row || row.id !== latest.id || row.conversation?.id !== latest.conversation.id || !a3AssetMatchesScope(row, scoped)) return null;
    if (privateChat && record(record(record(row.metadata).replyDelivery).image).privateSource !== "regular") return null;
    const verified = prepareAssetFacts(row, scoped, externalId, versionScope);
    if (!verified || verified.assetKey !== first.assetKey) return null;
    const { metadata, facts, relative, storedFacts, assetKey, generatedAt, observedAt, observedVersion } = verified;
    const cacheMatches = Number.isFinite(observedAt) && observedAt >= generatedAt
      && (observedVersion === undefined || observedVersion === assetKey);
    const cachedFacts = cacheMatches && storedFacts.visual.status === "ok"
      ? Object.freeze({ ...facts, visual: Object.freeze(storedFacts.visual) }) : null;
    const prepared = Object.freeze({ assetKey, facts, cachedFacts }) as PreparedA3GeneratedImageAsset;
    const verifiedConnection = row.conversation.channelBinding!.connection;
    preparedA3Assets.set(prepared, {
      messageId: row.id, scope: scoped, path: relative, facts, metadata: structuredClone(metadata) as Prisma.InputJsonObject,
      scopedWhere: { id: row.id, role: "ASSISTANT", conversation: { ...conversation, id: row.conversation.id,
        channelBinding: { ...binding, connection: { ...connection, platformAccountKey: verifiedConnection.platformAccountKey,
          metadata: { equals: verifiedConnection.metadata === null ? Prisma.AnyNull : structuredClone(verifiedConnection.metadata) as Prisma.InputJsonValue },
        } },
      } },
    });
    return prepared;
  } catch { return null; }
}

function currentA3Turn(isCurrent: () => boolean): boolean {
  try { return isCurrent() === true; } catch { return false; }
}

/** The caller invokes this synchronously after consuming the A3 grant and debiting the budget. */
export function executeA3GeneratedImageAsset(prepared: PreparedA3GeneratedImageAsset, settings: ImageUnderstandingSettings,
  isCurrent: () => boolean): Promise<GeneratedImageFacts> {
  const asset = preparedA3Assets.get(prepared);
  if (!asset) return Promise.reject(new TypeError("Unverified A3 generated image asset"));
  if (!currentA3Turn(isCurrent)) return Promise.resolve(asset.facts);
  const model = settings.model;
  return readGeneratedImageBuffer(asset).then(async (image): Promise<GeneratedImageFacts> => {
    if (!currentA3Turn(isCurrent)) return asset.facts;
    if (!image) return { ...asset.facts, visual: { status: "missing_file" } };
    const description = await describeImageBuffer(image, settings, {
      characterId: asset.scope.characterId, channelBindingId: asset.scope.bindingId,
    }, undefined, () => currentA3Turn(isCurrent)).catch(() => null);
    if (!currentA3Turn(isCurrent)) return asset.facts;
    if (!description) return { ...asset.facts, visual: { status: "failed" } };
    const result = Object.freeze({ ...asset.facts, visual: Object.freeze({ status: "ok" as const, description }) });
    executedA3Results.set(result, { prepared, model });
    return result;
  });
}

/** Best-effort CAS for the exact prepared receipt, asset version and live connection. */
export function storeA3GeneratedImageObservation(prisma: PrismaClient, prepared: PreparedA3GeneratedImageAsset,
  result: GeneratedImageFacts, settings: ImageUnderstandingSettings, isCurrent: () => boolean): Promise<boolean> {
  const asset = preparedA3Assets.get(prepared);
  const execution = executedA3Results.get(result);
  if (!asset || execution?.prepared !== prepared || execution.model !== settings.model
    || result.visual.status !== "ok" || !result.visual.description || !currentA3Turn(isCurrent)) return Promise.resolve(false);
  executedA3Results.delete(result);
  const previous = asset.metadata;
  const image = previous.image as Prisma.InputJsonObject;
  const metadata: Prisma.InputJsonObject = { ...previous, image: { ...image, vision: {
    status: "ok", description: result.visual.description, model: execution.model, observedAt: new Date().toISOString(), assetVersion: prepared.assetKey,
  } } };
  return prisma.message.updateMany({ where: { ...asset.scopedWhere, metadata: { equals: previous } }, data: { metadata } })
    .then(({ count }) => count === 1, () => false);
}
