import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { dataPath } from "../server/utils/data-dir";
import { executeA2GeneratedImageAsset, executeA3GeneratedImageAsset, findGeneratedImageAsset, inspectGeneratedImageAsset, prepareA2GeneratedImageAsset, prepareA3GeneratedImageAsset, readGeneratedImageBuffer, readGeneratedImageFacts, storeA2GeneratedImageObservation, storeA3GeneratedImageObservation, type A3GeneratedImageAssetScope, type GeneratedImageAssetScope } from "../server/utils/image-assets";
import { sanitizeGeneratedImageFacts } from "../server/utils/image-facts";
import { readOnebotSendReceipt, resolveOnebotPrivateQuote, resolveOnebotGroupQuotes, type OnebotResolvedEvent } from "../server/utils/channel-adapter/onebot/client";

const scope: GeneratedImageAssetScope = { characterId: randomUUID(), bindingId: "fixture-binding", externalConversationId: "c:10000001" };
const relative = `images/${scope.characterId}/fixture.png`;
let metadata: Record<string, unknown> = { sentinel: "keep", image: { path: relative, width: 2, height: 2,
  generation: { prompt: "blue whale", model: "mock-image", provider: "mock", generatedAt: "2026-11-22T00:00:00Z", mode: "text_to_image" } },
  replyDelivery: { image: { status: "sent", externalMessageId: "-42" } } };
let query: unknown;
let duplicate = false;
let policyVisible = true;
const prisma = { message: {
  findMany: async (input: unknown) => { query = input; return policyVisible ? duplicate ? [{ id: "asset", metadata }, { id: "duplicate", metadata }] : [{ id: "asset", metadata }] : []; },
  findFirst: async () => policyVisible ? { metadata } : null,
  updateMany: async (input: { data: { metadata: Record<string, unknown> } }) => { metadata = input.data.metadata; return { count: 1 }; },
} } as unknown as PrismaClient;
const originalFetch = globalThis.fetch;
const directory = dataPath("images", scope.characterId);
const outsideDirectory = dataPath("images", `asset-outside-${randomUUID()}`);
try {
  assert.deepEqual(readOnebotSendReceipt({ message_id: -42 }), { messageId: "-42" });
  assert.deepEqual(readOnebotSendReceipt({ message_id: "-9007199254740993123" }), { messageId: "-9007199254740993123" });
  for (const value of [null, {}, { message_id: Number.MAX_SAFE_INTEGER + 1 }, { message_id: 1.5 }, { message_id: "x" }]) assert.equal(readOnebotSendReceipt(value).messageId, null);
  const asset = await findGeneratedImageAsset(prisma, scope, "-42");
  assert(asset);
  const where = (query as { where: Record<string, unknown> }).where;
  assert.deepEqual(where.conversation, { characterId: scope.characterId, channelBindingId: scope.bindingId, externalConversationId: scope.externalConversationId });
  assert.equal(where.role, "ASSISTANT");
  assert.deepEqual(where.AND, [{ metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } }, { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: "-42" } }]);
  assert.equal(asset.facts.requestedDescription, "blue whale");
  assert(!JSON.stringify(asset.facts).includes("fixture.png"));
  duplicate = true;
  assert.equal(await findGeneratedImageAsset(prisma, scope, "-42"), null);
  duplicate = false;
  policyVisible = false;
  assert.equal(await findGeneratedImageAsset(prisma, scope, "-42"), null);
  policyVisible = true;
  assert.equal(await findGeneratedImageAsset(prisma, { ...scope, bindingId: "" }, "-42"), null);
  assert.equal(await findGeneratedImageAsset(prisma, scope, "not-an-id"), null);
  const safe = sanitizeGeneratedImageFacts({ ...asset.facts, path: "secret", externalMessageId: "private-id", visual: { status: "ok", description: "a whale https://bad.invalid/key" } });
  assert(safe && safe.visual.status === "ok");
  assert(!JSON.stringify(safe).includes("secret"));
  assert(!JSON.stringify(safe).includes("bad.invalid"));
  assert.equal(sanitizeGeneratedImageFacts({ origin: "external", mode: "text_to_image", visual: { status: "ok" } }), null);
  await fs.mkdir(directory, { recursive: true });
  const buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).png().toBuffer();
  await fs.writeFile(dataPath(relative), buffer);
  assert.equal((await readGeneratedImageBuffer(asset))?.mime, "image/png");
  for (const invalidPath of ["../credentials", path.resolve(dataPath(relative)), `images/other-role/fixture.png`, `images/${scope.characterId}/../other/file.png`]) {
    assert.equal(await readGeneratedImageBuffer({ ...asset, path: invalidPath }), null);
  }
  assert.equal(await readGeneratedImageBuffer({ ...asset, path: `images/${scope.characterId}/missing.png` }), null);
  await fs.writeFile(path.join(directory, "oversize.png"), Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.equal(await readGeneratedImageBuffer({ ...asset, path: `images/${scope.characterId}/oversize.png` }), null);
  // A directory junction cannot make another character's file readable through this root.
  await fs.mkdir(outsideDirectory, { recursive: true });
  await fs.writeFile(path.join(outsideDirectory, "fixture.png"), buffer);
  await fs.symlink(outsideDirectory, path.join(directory, "escape"), "junction");
  assert.equal(await readGeneratedImageBuffer({ ...asset, path: `images/${scope.characterId}/escape/fixture.png` }), null);
  let visionCalls = 0;
  globalThis.fetch = async () => { visionCalls++; return Response.json({ choices: [{ message: { content: "一条蓝鲸。" } }] }); };
  let consumes = 0;
  const settings = { model: "mock-vision", apiBaseUrl: "https://vision.invalid/v1", apiKey: "mock-secret" };
  assert.equal((await inspectGeneratedImageAsset(prisma, asset, null, () => { consumes++; return true; })).visual.status, "disabled");
  assert.equal(consumes, 0);
  assert.equal((await inspectGeneratedImageAsset(prisma, asset, settings, () => false)).visual.status, "budget_exhausted");
  assert.equal(visionCalls, 0);
  policyVisible = false;
  assert.equal((await inspectGeneratedImageAsset(prisma, asset, settings, () => { throw new Error("missing scoped row must not consume budget"); })).visual.status, "missing_file");
  policyVisible = true;
  const viewed = await inspectGeneratedImageAsset(prisma, asset, settings, () => { consumes++; return true; });
  assert.equal(viewed.visual.status, "ok");
  assert.equal(viewed.visual.description, "一条蓝鲸。");
  assert.equal(visionCalls, 1);
  assert.equal(metadata.sentinel, "keep");
  const cached = readGeneratedImageFacts(metadata)!;
  assert.equal((await inspectGeneratedImageAsset(prisma, { ...asset, facts: cached }, settings, () => { throw new Error("cached image must not consume budget"); })).visual.status, "ok");
  assert.equal(visionCalls, 1);

  // New output is inspected before delivery: no sent receipt or follow-up question
  // exists yet. Its observation must already be available to the next chat turn.
  const deliveredMetadata = metadata;
  metadata = { image: { path: relative, generation: { prompt: "blue whale" }, vision: { status: "not_requested" } } };
  const created = await inspectGeneratedImageAsset(prisma, { ...asset, facts: readGeneratedImageFacts(metadata)! }, settings, () => true);
  assert.equal(created.visual.status, "ok");
  assert.equal(visionCalls, 2, "one additional call observes the new output");
  assert.equal(readGeneratedImageFacts(metadata)?.visual.description, "一条蓝鲸。");
  assert.equal(metadata.replyDelivery, undefined, "observing a generated image must not claim delivery");
  await inspectGeneratedImageAsset(prisma, { ...asset, facts: readGeneratedImageFacts(metadata)! }, settings, () => { throw new Error("automatic observation must be reused"); });
  assert.equal(visionCalls, 2, "subsequent inspection reuses the automatic observation");
  metadata = { image: { path: relative, vision: { status: "not_requested" } } };
  globalThis.fetch = async () => { throw new Error("fixture vision unavailable"); };
  const failedObservation = await inspectGeneratedImageAsset(prisma, { ...asset, facts: readGeneratedImageFacts(metadata)! }, settings, () => true);
  assert.equal(failedObservation.visual.status, "failed", "vision failure returns normally so output delivery can continue");
  assert.equal((metadata.image as { path: string }).path, relative);
  metadata = deliveredMetadata;
  const a3Scope: A3GeneratedImageAssetScope = { ...scope, connectionId: "fixture-connection", accountQq: "10000002", tempGroupId: "" };
  const conversation = { id: "fixture-conversation", characterId: scope.characterId, channelBindingId: scope.bindingId,
    externalConversationId: scope.externalConversationId, channelBinding: { id: scope.bindingId, characterId: scope.characterId,
      connectionId: a3Scope.connectionId, status: "ACTIVE", connection: { id: a3Scope.connectionId, platform: "qq-onebot",
        platformAccountKey: "fallback-account", status: "CONNECTED", metadata: { qqNumber: a3Scope.accountQq },
      },
    },
  };
  const privateDelivery = { image: { status: "sent", externalMessageId: "-42", privateSource: "regular" } };
  const deliveredRow = { id: "a3-asset", role: "ASSISTANT", metadata: { ...deliveredMetadata, replyDelivery: privateDelivery }, conversation };
  type FixtureAssetRow = { id: string; role: string; metadata: Record<string, unknown> | null; conversation: typeof conversation };
  let first: FixtureAssetRow | null = deliveredRow;
  let second: FixtureAssetRow[] = [deliveredRow];
  let a3Queries: Array<Prisma.MessageFindFirstArgs | Prisma.MessageFindManyArgs> = [];
  let a3Writes: Prisma.MessageUpdateManyArgs[] = [];
  let writeCount = 1;
  let a3RecordMetadata = deliveredMetadata;
  const a3Prisma = { message: {
    findFirst: async (args: Prisma.MessageFindFirstArgs) => { a3Queries.push(args); return first; },
    findMany: async (args: Prisma.MessageFindManyArgs) => { a3Queries.push(args); return second; },
    updateMany: async (args: Prisma.MessageUpdateManyArgs) => {
      a3Writes.push(args);
      if (writeCount) a3RecordMetadata = args.data.metadata as Record<string, unknown>;
      return { count: writeCount };
    },
  } } as unknown as PrismaClient;
  let a3VisionCalls = 0;
  globalThis.fetch = async (target) => {
    assert.equal(String(target), "https://vision.invalid/v1/chat/completions");
    a3VisionCalls++;
    return Response.json({ choices: [{ message: { content: "新的最新图观察。" } }] });
  };
  const warm = await prepareA3GeneratedImageAsset(a3Prisma, a3Scope);
  assert(warm?.cachedFacts);
  assert.equal(warm.cachedFacts.visual.description, cached.visual.description);
  assert.equal(warm.facts.visual.status, "not_requested");
  assert.equal(warm.facts.visual.description, undefined);
  assert(!JSON.stringify(warm.facts).includes("fixture.png"));
  assert.equal(a3VisionCalls, 0, "preparation never starts vision");
  assert.equal(a3Queries.length, 2);
  assert.deepEqual(a3Queries[0]?.orderBy, [{ occurredAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(a3Queries[0]?.where?.metadata, { path: ["replyDelivery", "image", "status"], equals: "sent" });
  assert.equal((a3Queries[1] as Prisma.MessageFindManyArgs).take, 2);
  assert.equal(a3Queries[1]?.where?.id, undefined, "a duplicate receipt must remain visible to the second query");
  assert.deepEqual(a3Queries[1]?.where?.AND, [
    { metadata: { path: ["replyDelivery", "image", "status"], equals: "sent" } },
    { metadata: { path: ["replyDelivery", "image", "externalMessageId"], equals: "-42" } },
  ]);
  const scopedConversation = { characterId: scope.characterId, channelBindingId: scope.bindingId, externalConversationId: scope.externalConversationId,
    channelBinding: { id: scope.bindingId, characterId: scope.characterId, connectionId: a3Scope.connectionId, status: "ACTIVE",
      connection: { id: a3Scope.connectionId, platform: "qq-onebot", status: { not: "DISABLED" } },
    },
  };
  assert.deepEqual(a3Queries[0]?.where?.conversation, scopedConversation);
  assert.deepEqual(a3Queries[1]?.where?.conversation, { ...scopedConversation, id: conversation.id });
  const fallbackConnection = { ...conversation.channelBinding.connection, platformAccountKey: a3Scope.accountQq, metadata: { qqNumber: " " } };
  first = { ...deliveredRow, conversation: { ...conversation, channelBinding: { ...conversation.channelBinding, connection: fallbackConnection } } };
  second = [first];
  assert((await prepareA3GeneratedImageAsset(a3Prisma, a3Scope))?.cachedFacts, "account fallback matches the channel binding reader");
  const groupConversation = "g:20000001";
  first = { ...deliveredRow, conversation: { ...conversation, externalConversationId: groupConversation }, metadata: deliveredMetadata };
  second = [first];
  assert((await prepareA3GeneratedImageAsset(a3Prisma, { ...a3Scope, externalConversationId: groupConversation }))?.cachedFacts);
  second = [deliveredRow];

  const deliveredImage = deliveredMetadata.image as Record<string, unknown>;
  const deliveredGeneration = deliveredImage.generation as Record<string, unknown>;
  const withVision = (vision: Record<string, unknown>) => ({ ...deliveredRow, metadata: { ...deliveredRow.metadata, image: { ...deliveredImage, vision } } });
  for (const [label, invalid] of [
    ["null metadata", { ...deliveredRow, metadata: null }],
    ["legacy receipt without private-source proof", { ...deliveredRow, metadata: deliveredMetadata }],
    ["temporary receipt", { ...deliveredRow, metadata: { ...deliveredMetadata, replyDelivery: { image: { ...privateDelivery.image, privateSource: "temporary" } } } }],
    ["missing receipt", { ...deliveredRow, metadata: { ...deliveredMetadata, replyDelivery: { image: { status: "sent" } } } }],
    ["zero receipt", { ...deliveredRow, metadata: { ...deliveredMetadata, replyDelivery: { image: { status: "sent", externalMessageId: "0" } } } }],
    ["malformed receipt", { ...deliveredRow, metadata: { ...deliveredMetadata, replyDelivery: { image: { status: "sent", externalMessageId: "garbage" } } } }],
    ["unconfirmed", { ...deliveredRow, metadata: { ...deliveredMetadata, replyDelivery: { image: { status: "unknown", externalMessageId: "-42" } } } }],
    ["different role", { ...deliveredRow, role: "USER" }],
    ["different character", { ...deliveredRow, conversation: { ...conversation, characterId: "other" } }],
    ["different binding", { ...deliveredRow, conversation: { ...conversation, channelBindingId: "other" } }],
    ["different chat", { ...deliveredRow, conversation: { ...conversation, externalConversationId: "c:20000001" } }],
    ["different connection", { ...deliveredRow, conversation: { ...conversation, channelBinding: { ...conversation.channelBinding, connectionId: "other" } } }],
    ["different account", { ...deliveredRow, conversation: { ...conversation, channelBinding: { ...conversation.channelBinding,
      connection: { ...conversation.channelBinding.connection, platformAccountKey: a3Scope.accountQq, metadata: { qqNumber: "20000002" } },
    } } }],
    ["missing generation", { ...deliveredRow, metadata: { ...deliveredMetadata, image: { ...deliveredImage, generation: {} } } }],
  ] as const) {
    first = invalid;
    a3Queries = [];
    assert.equal(await prepareA3GeneratedImageAsset(a3Prisma, a3Scope), null, label);
    assert.equal(a3Queries.length, 1, `${label} must not fall back to another row`);
  }
  first = null;
  a3Queries = [];
  assert.equal(await prepareA3GeneratedImageAsset(a3Prisma, a3Scope), null, "no sent row");
  assert.equal(a3Queries.length, 1);
  first = deliveredRow;
  for (const invalid of [[], [deliveredRow, { ...deliveredRow, id: "duplicate" }], [{ ...deliveredRow, id: "changed" }],
    [{ ...deliveredRow, conversation: { ...conversation, id: "new-conversation" } }],
    [{ ...deliveredRow, metadata: { ...deliveredRow.metadata, replyDelivery: { image: { ...privateDelivery.image, externalMessageId: "-43" } } } }],
    [{ ...deliveredRow, metadata: { ...deliveredRow.metadata, replyDelivery: { image: { ...privateDelivery.image, privateSource: "temporary" } } } }],
    [{ ...deliveredRow, metadata: { ...deliveredRow.metadata, image: { ...deliveredImage, generation: { ...deliveredGeneration, prompt: "changed" } } } }],
  ]) {
    second = invalid;
    assert.equal(await prepareA3GeneratedImageAsset(a3Prisma, a3Scope), null, "second query must verify the unique original receipt, row and version");
  }
  a3Queries = [];
  assert.equal(await prepareA3GeneratedImageAsset(a3Prisma, { ...a3Scope, tempGroupId: "20000003" }), null);
  assert.equal(a3Queries.length, 0, "temporary requests have no provable target even before querying");
  second = [deliveredRow];
  for (const vision of [
    { status: "ok", description: "stale", observedAt: "2026-01-01T00:00:00Z" },
    { status: "ok", description: "unknown age" },
    { status: "ok", description: "stale version", observedAt: "2026-12-01T00:00:00Z", assetVersion: "foreign-version" },
  ]) {
    first = withVision(vision);
    second = [first];
    const stale = await prepareA3GeneratedImageAsset(a3Prisma, a3Scope);
    assert(stale);
    assert.equal(stale.cachedFacts, null);
    assert.equal(stale.facts.visual.description, undefined);
  }
  first = withVision({ status: "not_requested" });
  second = [first];
  const cold = await prepareA3GeneratedImageAsset(a3Prisma, a3Scope);
  assert(cold && !cold.cachedFacts);
  await assert.rejects(executeA3GeneratedImageAsset({ ...cold }, settings, () => true), /Unverified A3/);
  const ended = await executeA3GeneratedImageAsset(cold, settings, () => false);
  assert.equal(ended.visual.status, "not_requested");
  assert.equal(a3VisionCalls, 0);
  let lifecycleChecks = 0;
  const duringRead = await executeA3GeneratedImageAsset(cold, settings, () => ++lifecycleChecks === 1);
  assert.equal(duringRead.visual.status, "not_requested");
  assert.equal(a3VisionCalls, 0, "turn termination during file I/O must prevent vendor submission");
  lifecycleChecks = 0;
  const duringShrink = await executeA3GeneratedImageAsset(cold, settings, () => ++lifecycleChecks <= 2);
  assert.equal(duringShrink.visual.status, "not_requested");
  assert.equal(a3VisionCalls, 0, "vendor-boundary guard also covers image decoding/shrinking");
  let isCurrent = true;
  const liveFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { isCurrent = false; return liveFetch(...args); };
  const late = await executeA3GeneratedImageAsset(cold, settings, () => isCurrent);
  assert.equal(late.visual.status, "not_requested");
  assert.equal(a3VisionCalls, 1);
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, late, settings, () => true), false);
  globalThis.fetch = liveFetch;
  const observed = await executeA3GeneratedImageAsset(cold, settings, () => true);
  assert.equal(observed.visual.description, "新的最新图观察。");
  assert.equal(a3VisionCalls, 2);
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, observed, settings, () => false), false);
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, warm.cachedFacts, settings, () => true), false);
  assert.equal(a3Writes.length, 0);
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, observed, settings, () => true), true);
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, observed, settings, () => true), false);
  assert.equal(a3Writes.length, 1);
  assert.deepEqual(a3Writes[0]?.where?.metadata, { equals: first.metadata });
  assert.equal(a3Writes[0]?.where?.id, first.id);
  assert.equal(a3RecordMetadata.sentinel, "keep");
  first = { ...first, metadata: a3RecordMetadata };
  second = [first];
  assert.equal((await prepareA3GeneratedImageAsset(a3Prisma, a3Scope))?.cachedFacts?.visual.description, observed.visual.description);
  writeCount = 0;
  assert.equal(await storeA3GeneratedImageObservation(a3Prisma, cold, await executeA3GeneratedImageAsset(cold, settings, () => true), settings, () => true), false,
    "a racing row edit is not overwritten or retried");
  assert.equal(a3Writes.length, 2);
  const priorImage = metadata.image as Record<string, unknown>;
  metadata = { ...metadata, image: { ...priorImage, vision: { status: "not_requested" } } };
  const a2Asset = await prepareA2GeneratedImageAsset(prisma, scope, "-42");
  assert.ok(a2Asset && !a2Asset.cachedFacts);
  assert.equal(a2Asset.facts.visual.status, "not_requested");
  assert.equal(await storeA2GeneratedImageObservation(prisma, a2Asset, cached, settings), false, "only the exact successful execution result is writable");
  globalThis.fetch = async (target) => {
    assert.equal(String(target), "https://vision.invalid/v1/chat/completions");
    return Response.json({ choices: [{ message: { content: "新的引用观察。" } }] });
  };
  const result = await executeA2GeneratedImageAsset(a2Asset, settings);
  assert.equal(result.visual.description, "新的引用观察。");
  assert.equal(readGeneratedImageFacts(metadata)?.visual.status, "not_requested", "execution alone cannot mutate storage");
  assert.equal(await storeA2GeneratedImageObservation(prisma, a2Asset, result, settings), true);
  assert.equal(await storeA2GeneratedImageObservation(prisma, a2Asset, result, settings), false);
  assert.equal((await prepareA2GeneratedImageAsset(prisma, scope, "-42"))?.cachedFacts?.visual.description, "新的引用观察。");
  metadata = deliveredMetadata;

  const event = { messageType: "private", messageId: "current", userId: "10000001", selfId: "10000002", groupId: "", data: { message: [{ type: "reply", data: { id: "-42" } }] } } as OnebotResolvedEvent;
  let raw: Record<string, unknown> = { message_id: -42, message_type: "private", user_id: 10000001, target_id: 10000001,
    sender: { user_id: 10000002 }, message: [{ type: "image", data: { url: "https://media.invalid/image" } }] };
  globalThis.fetch = async () => Response.json({ status: "ok", retcode: 0, data: raw });
  let lookups = 0;
  const options = { resolveGeneratedImage: async () => { lookups++; return cached; } };
  const quoted = await resolveOnebotPrivateQuote({ httpUrl: "https://gateway.invalid", wsUrl: "" }, event, options);
  assert.equal(quoted?.image?.visual.status, "ok");
  assert.equal(quoted?.content, "[图片]");
  assert.equal(lookups, 1);
  raw = { ...raw, target_id: 10000003 };
  const denied = await resolveOnebotPrivateQuote({ httpUrl: "https://gateway.invalid", wsUrl: "" }, event, options);
  assert.equal(denied?.image, undefined);
  assert.equal(lookups, 1, "cross-private quote must not even query assets");
  const groupEvent = { ...event, messageType: "group", groupId: "123456789" } as OnebotResolvedEvent;
  raw = { ...raw, message_type: "group", group_id: 123456789, user_id: 10000002 };
  const groupQuoted = await resolveOnebotGroupQuotes({ httpUrl: "https://gateway.invalid", wsUrl: "" }, [groupEvent], {
    cached: () => undefined, canReadAuthor: () => true, memberCode: () => "self", formatText: text => text, resolveGeneratedImage: options.resolveGeneratedImage,
  });
  assert.equal(groupQuoted.get("current")?.image?.visual.status, "ok");
  raw = { ...raw, group_id: 987654321 };
  const wrongGroup = await resolveOnebotGroupQuotes({ httpUrl: "https://gateway.invalid", wsUrl: "" }, [groupEvent], {
    cached: () => undefined, canReadAuthor: () => true, memberCode: () => "self", formatText: text => text, resolveGeneratedImage: options.resolveGeneratedImage,
  });
  assert.equal(wrongGroup.get("current")?.image, undefined);
  assert.equal(lookups, 2);
  console.log("Image assets: A2/A9 compatibility, latest sent receipt and scope, asset version, vision lifecycle and cache CAS passed (mock only).");
} finally {
  globalThis.fetch = originalFetch;
  // This exact randomized fixture directory was created above; application files are never removed.
  await fs.rm(directory, { recursive: true, force: true });
  await fs.rm(outsideDirectory, { recursive: true, force: true });
}
