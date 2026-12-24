import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isVoiceRequested, planVoiceReply, resolveVoiceTtsSettings } from "../server/utils/voice";
import { resolveImageRequest } from "../server/utils/image-request-policy";
import { isImageGenerationEnabled, planImageReplyDecision, resolveImageDailyLimit } from "../server/utils/image-generation";
import { planOnebotImageAuthorization } from "../server/utils/channel-adapter/onebot/image-authorization";
import { readCapabilityCommands } from "../server/utils/capability-command";
import { resolveTurnTrigger, type TurnTriggerMessage } from "../server/utils/channel-adapter/turn-trigger";
import { indexVoiceRequests } from "../server/utils/channel-adapter/voice-request-index";

const member = { authorKey: "qq-member", kind: "UNKNOWN", speaker: { isOwner: false }, direct: false } as const;
const owner = { authorKey: "qq-owner", kind: "HUMAN", speaker: { isOwner: true }, direct: false } as const;
const other = { ...member, authorKey: "qq-other", kind: "HUMAN" } as const;
const msg = (who: typeof member | typeof owner | typeof other, sourceMessageId: string, extra: Partial<TurnTriggerMessage> = {}): TurnTriggerMessage =>
  ({ ...who, sourceMessageId, content: "聊聊刚才的事", ...extra });
const result = (sourceMessageId: string, who: typeof member | typeof owner, layer: "direct" | "quote" = "direct"): Extract<ReturnType<typeof resolveTurnTrigger>, { kind: "user" }> =>
  ({ kind: "user", sourceMessageId, authorKey: who.authorKey, isOwner: who.speaker.isOwner, layer });
const group = (...messages: TurnTriggerMessage[]) => resolveTurnTrigger(messages, "group");
const none = { kind: "none" };
const ambiguous = { kind: "ambiguous" };
const mention = { direct: true };
const quote = { quotedToSelf: true };

assert.deepEqual(group(msg(member, "s1-request", { ...mention, content: "画一只猫" }), msg(owner, "s1-tail", { content: "哈哈哈" })), result("s1-request", member), "S1");
assert.deepEqual(group(msg(member, "s2-mention", { ...mention, commandText: "" }), msg(owner, "s2-tail")), result("s2-mention", member), "S2: bare @ is still direct");
assert.deepEqual(group(msg(owner, "s3-owner", mention), msg(other, "s3-other", mention)), ambiguous, "S3");
assert.deepEqual(group(msg(owner, "s4-head"), msg(member, "s4-middle"), msg(owner, "s4-mention", mention), msg(owner, "s4-tail")), result("s4-mention", owner), "S4");
assert.deepEqual(group(msg(member, "s5-quote", { ...quote, content: "再画一张" }), msg(owner, "s5-tail")), result("s5-quote", member, "quote"), "S5");
assert.deepEqual(group(msg(member, "s6-poke", { ...mention, commandText: "", content: "（戳了戳你）" }), msg(owner, "s6-at", mention)), ambiguous, "S6");
const namedOnly = { ...msg(owner, "s7-tail"), addressedToSelf: true, namedAddressed: true };
assert.deepEqual(group(msg(member, "s7-chat"), namedOnly), none, "S7: neither all/continuation nor names supply a trigger");
const imageOnly = [
  { ...msg(member, "s8-member", { content: "[图片]", commandText: "" }), images: [{ url: "https://example.com/a.png" }] },
  { ...msg(owner, "s8-owner", { content: "[图片]", commandText: "" }), images: [{ url: "https://example.com/b.png" }] },
];
assert.deepEqual(group(...imageOnly), none, "S8: images alone supply no round trigger");

assert.deepEqual(group(msg(owner, "last-at-first", mention), msg(owner, "last-at-second", mention), msg(owner, "last-at-plain")), result("last-at-second", owner));
assert.deepEqual(group(msg(member, "last-quote-first", quote), msg(member, "last-quote-second", quote)), result("last-quote-second", member, "quote"));
assert.deepEqual(group(msg(member, "quote-one", quote), msg(owner, "quote-two", quote)), ambiguous);
assert.deepEqual(group(msg(owner, "same-key-owner", mention), msg(owner, "same-key-not-owner", { ...mention, speaker: { isOwner: false } })), ambiguous);
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "higher-direct", mention)), result("higher-direct", member));
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "higher-direct-one", mention), msg(other, "higher-direct-two", mention)), ambiguous);
assert.deepEqual(group(msg(owner, "no-direct-fact", { direct: undefined, ...quote })), none);
assert.deepEqual(group(
  msg(owner, "ai", { ...mention, kind: "AI" }), msg(owner, "read-only", { ...mention, readOnly: true }),
  msg(owner, "confirmation", { ...mention, commandText: "可以" }), msg(owner, "status", { ...mention, commandText: "图呢？" }),
  msg(member, "remaining-quote", quote),
), result("remaining-quote", member, "quote"));
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "no-actor", { ...mention, authorKey: "" })), ambiguous);
assert.deepEqual(group(msg(owner, "no-owner-fact", { ...mention, speaker: undefined })), ambiguous);
assert.deepEqual(group(msg(owner, "lower-quote", quote), msg(member, "", mention)), none, "missing source cannot promote a lower layer");
assert.deepEqual(group(msg(owner, "earlier-good-source", mention), msg(owner, " ", mention)), none, "missing source cannot substitute a different message");
assert.deepEqual(group(), none);
assert.deepEqual(resolveTurnTrigger([msg(member, "private-message")], "private"), result("private-message", member));
const web = { authorKey: "web-authenticated-user", sourceMessageId: "web-message-id", speaker: { isOwner: true }, content: "网页消息" };
assert.deepEqual(resolveTurnTrigger([web], "web"), { kind: "user", sourceMessageId: "web-message-id", authorKey: "web-authenticated-user", isOwner: true, layer: "direct" });
assert.deepEqual(resolveTurnTrigger([web, web], "web"), ambiguous);
assert.deepEqual(resolveTurnTrigger([{ ...web, kind: "AI" }], "web"), none);
assert.deepEqual(resolveTurnTrigger([msg(member, "private-readonly", { readOnly: true })], "private"), none);
console.log("K2: S1–S8, layer priority, same-author ordering, private/web and incomplete provenance passed.");

const requests = indexVoiceRequests([
  { externalMessageId: "voice-one", authorOpenId: "qq-member", content: "发条语音", kind: "UNKNOWN", speaker: { isOwner: false } },
  { externalMessageId: "nonmatch", authorOpenId: "qq-owner", content: "不要发语音" },
  { externalMessageId: "voice-two", authorOpenId: "qq-owner", content: "文字", promptContent: "来条语音", kind: "HUMAN", speaker: { isOwner: true } },
  { externalMessageId: "voice-three", authorOpenId: "qq-ai", content: "发条语音", kind: "AI" },
  { externalMessageId: "missing-author", authorOpenId: "", content: "发条语音" },
  { externalMessageId: "", authorOpenId: "qq-member", content: "发条语音" },
]);
assert.deepEqual(requests, [
  { sourceMessageId: "voice-one", authorKey: "qq-member", kind: "UNKNOWN", isOwner: false },
  { sourceMessageId: "voice-two", authorKey: "qq-owner", kind: "HUMAN", isOwner: true },
  { sourceMessageId: "voice-three", authorKey: "qq-ai", kind: "AI" },
]);
console.log("K4: all traceable matches keep their own message, author, and existing classification; no authorization filtering.");

// K6 wiring: verify provenance is taken from each outer message (via lineage), never from the turn trigger.
const pipeline = readFileSync(new URL("../server/utils/channel-adapter/pipeline.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("pipeline.ts", pipeline, ts.ScriptTarget.Latest, true);
function findVariableInitializer(root: ts.Node, name: string): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}
const candidateInitializer = findVariableInitializer(ast, "collectCandidates");
assert.ok(candidateInitializer, "locate collectCandidates variable declaration in pipeline AST");
const candidateCompiled = ts.transpileModule(candidateInitializer.getText(ast), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const k6Sources = imageOnly.map(message => ({
  externalMessageId: message.sourceMessageId, authorOpenId: message.authorKey, ...message,
}));
// Simulate message cloning so lineage resolution and per-author identity binding are both exercised.
const k6Messages = k6Sources.map(source => ({ ...source, content: "[图片]" }));
const k6Lineage = new WeakMap(k6Messages.map((message, index) => [message, k6Sources[index]!]));
const k6Identities = new WeakMap(k6Sources.map(source => [source, {
  association: { sourceMessageId: source.externalMessageId, authorKey: source.authorOpenId },
}]));
const candidates = runInNewContext(candidateCompiled, {
  messages: k6Messages,
  lineage: k6Lineage,
  input: {
    attachmentVision: {
      getIdentity: (source: typeof k6Sources[number]) => k6Identities.get(source),
    },
  },
}) as Array<{
  url: string;
  sourceMessageId: string;
  authorKey: string;
  message: typeof k6Messages[number];
  sourceMessage: typeof k6Sources[number];
  identity?: { association: { sourceMessageId: string; authorKey: string } };
}>;
assert.equal(candidates.length, 2);
assert.deepEqual(candidates.map(c => ({ url: c.url, sourceMessageId: c.sourceMessageId, authorKey: c.authorKey })), [
  { url: "https://example.com/a.png", sourceMessageId: "s8-member", authorKey: "qq-member" },
  { url: "https://example.com/b.png", sourceMessageId: "s8-owner", authorKey: "qq-owner" },
]);
assert.equal(candidates[0]!.message, k6Messages[0]);
assert.equal(candidates[0]!.sourceMessage, k6Sources[0]);
assert.equal(candidates[0]!.identity, k6Identities.get(k6Sources[0]!));
assert.equal(candidates[1]!.message, k6Messages[1]);
assert.equal(candidates[1]!.sourceMessage, k6Sources[1]);
assert.equal(candidates[1]!.identity, k6Identities.get(k6Sources[1]!));
assert.notEqual(candidates[0]!.identity, candidates[1]!.identity, "different authors must never share image identity");
console.log("K6: the production image mapping preserves each image's own source, lineage, identity, and candidate order.");

// Run the actual pipeline decision function with the real resolver and voice/image planners.
// As with the K6 check above, extract production code so the test needs no exported test seam.
const decision = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "decideChannelTurnReplyToggles");
assert.ok(decision);
const compiled = ts.transpileModule(`${decision.getText(ast)}\ndecideChannelTurnReplyToggles;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
type ExpectedTrigger = ReturnType<typeof resolveTurnTrigger>;
async function checkVoicePlan(test: {
  name: string;
  messages: readonly TurnTriggerMessage[];
  expected: ExpectedTrigger;
  planned: boolean;
  draws: number;
  surface?: "private" | "group";
  force?: boolean;
  enabled?: boolean;
  recentVoiceMinutes?: number;
  randomValue?: number;
  imageReason?: string;
  imageAuthorized?: boolean;
}) {
  let draws = 0;
  let cooldownReads = 0;
  let resolverCalls = 0;
  let plannerCalls = 0;
  const surface = test.surface ?? "group";
  const modelConfig = {
    voiceEnabled: test.enabled ?? true,
    voiceChance: 50,
    get voiceCooldownMinutes() { cooldownReads++; return 20; },
    ttsModel: "fixture-tts",
    ttsProvider: "openai",
    ttsVoice: "alloy",
    voiceApiBaseUrl: "https://example.com/v1",
    imageEnabled: Boolean(test.imageReason),
  };
  const plan = runInNewContext(compiled, {
    resolveTurnTrigger(messages: TurnTriggerMessage[], actualSurface: string) {
      resolverCalls++;
      assert.equal(actualSurface, surface, test.name);
      const trigger = resolveTurnTrigger(messages, surface);
      assert.deepEqual(trigger, test.expected, test.name);
      return trigger;
    },
    planVoiceReply(input: Parameters<typeof planVoiceReply>[0]) {
      plannerCalls++;
      assert.equal(input.force, test.force ?? false, test.name);
      assert.equal(input.isOwnerTrigger, test.expected.kind === "user" && test.expected.isOwner, test.name);
      return planVoiceReply({ ...input, random: () => { draws++; return test.randomValue ?? 0; } });
    },
    isVoiceRequested, resolveVoiceTtsSettings, resolveImageRequest,
    planOnebotTtsAuthorization: (input: {
      characterId: string;
      bindingId: string;
      isGroup: boolean;
      modelConfig: unknown;
      voiceCapable: boolean | undefined;
      hasVoiceSettings: boolean;
      lastVoiceAt?: Date | null;
      messages: readonly (TurnTriggerMessage & { externalMessageId?: string; authorOpenId?: string; promptContent?: string })[];
    }) => {
      resolverCalls++;
      const actualSurface = input.isGroup ? "group" : "private";
      assert.equal(actualSurface, surface, test.name);
      const trigger = resolveTurnTrigger(input.messages.map(message => ({
        ...message,
        sourceMessageId: message.externalMessageId ?? message.sourceMessageId,
        authorKey: message.authorOpenId ?? message.authorKey,
      })), surface);
      assert.deepEqual(trigger, test.expected, test.name);
      const voiceRequested = input.voiceCapable === true
        && input.messages.some(message => isVoiceRequested(message.promptContent ?? message.content));
      plannerCalls++;
      assert.equal(voiceRequested, test.force ?? false, test.name);
      const isOwnerTrigger = trigger.kind === "user" && trigger.isOwner;
      assert.equal(isOwnerTrigger, test.expected.kind === "user" && test.expected.isOwner, test.name);
      const voicePlanned = input.hasVoiceSettings && planVoiceReply({
        modelConfig: input.modelConfig,
        isOwnerTrigger,
        lastVoiceAt: input.lastVoiceAt,
        force: voiceRequested,
        random: () => { draws++; return test.randomValue ?? 0; },
      });
      return {
        voiceRequested,
        voicePlanned,
        authorized: voicePlanned
          ? {
              turn: {} as never,
              grant: { allowed: true as const, capability: "tts.synthesize" as const, trigger: voiceRequested ? "legacy_natural_language" as const : "autonomous" as const, basis: "owner" as const },
              identity: {} as never,
              expected: { characterId: input.characterId, authorKey: "qq-owner", sourceMessageId: "owner-at", capability: "tts.synthesize" as const, trigger: voiceRequested ? "legacy_natural_language" as const : "autonomous" as const },
            }
          : null,
        turnTrigger: trigger,
      };
    },
    planOnebotImageAuthorization: (input: Parameters<typeof planOnebotImageAuthorization>[0]) => {
      const plan = planOnebotImageAuthorization(input);
      if (!test.imageAuthorized) return plan;
      return { ...plan, authorized: { turn: {} as never, grant: { allowed: true as const, capability: "image.generate" as const, trigger: "legacy_natural_language" as const, basis: "owner" as const }, identity: {} as never, expected: { characterId: "fixture", authorKey: "qq-owner", sourceMessageId: "owner-at", capability: "image.generate" as const, trigger: "legacy_natural_language" as const } } };
    },
    isImageGenerationEnabled, planImageReplyDecision, resolveImageDailyLimit,
    resolveImageGenerationSettings: () => ({}), countImagesToday: async () => 0,
    readStoredVoiceFlag: (metadata: { voice?: boolean }) => metadata.voice === true,
    readStoredImageFlag: () => false, readStoredStickerId: () => null,
    isEmojiBudgetSpent: () => false, loadCatchphraseCatalog: async () => [],
    pickCatchphraseCatalog: (rows: unknown[]) => rows, toCatchphrasePromptEntries: (rows: unknown[]) => rows,
    readPreviousJournalLine: async () => null, readRecentJournals: async () => [],
    dropDuplicateJournalQuote: (rows: unknown[]) => rows, resolveChatTimeZone: () => "UTC",
  }) as (input: unknown) => Promise<{ voicePlanned: boolean; imageDecision: { blockedReason?: string } }>;
  const outcome = await plan({
    character: { id: "fixture", modelConfig }, isGroup: surface === "group",
    messages: test.messages.map(({ sourceMessageId, authorKey, ...message }) => ({
      ...message, externalMessageId: sourceMessageId, authorOpenId: authorKey,
    })),
    recentStoredMessages: test.recentVoiceMinutes === undefined ? [] : [{
      role: "ASSISTANT", metadata: { voice: true }, occurredAt: new Date(Date.now() - test.recentVoiceMinutes * 60_000),
    }],
    voiceCapable: true, imageCapable: Boolean(test.imageReason),
    chatSettings: { model: "fixture-chat", apiBaseUrl: "https://example.com/v1" }, voiceApiKey: "fixture-key",
    emojiHistory: [],
  });
  assert.equal(resolverCalls, 1, test.name);
  assert.equal(plannerCalls, 1, test.name);
  assert.equal(outcome.voicePlanned, test.planned, test.name);
  assert.equal(draws, test.draws, test.name);
  assert.equal(cooldownReads, test.enabled !== false && !test.force && test.expected.kind === "user" && test.expected.isOwner ? 1 : 0, test.name);
  if (test.imageReason) assert.equal(outcome.imageDecision.blockedReason, test.imageReason, test.name);
}

const ownerAt = msg(owner, "owner-at", mention);
const ownerPoke = msg(owner, "owner-poke", { ...mention, content: "（戳了戳你）", commandText: "" });
const ownerQuote = msg(owner, "owner-quote", quote);
const ownerPlain = msg(owner, "owner-plain");
const memberAt = msg(member, "member-at", mention);
const memberQuote = msg(member, "member-quote", quote);
const voiceRequest = msg(member, "member-request", { ...mention, content: "发个语音" });
const voiceCommand = msg(member, "voice-command", { content: "&语音：测试文本" });
assert.equal(readCapabilityCommands([{ externalMessageId: "voice-command", content: voiceCommand.content }])[0]?.command.kind, "command");
const ownerDirectResult = result("owner-at", owner);
const memberDirectResult = result("member-at", member);
await checkVoicePlan({ name: "owner @", messages: [ownerAt], expected: ownerDirectResult, planned: true, draws: 1 });
await checkVoicePlan({ name: "owner poke", messages: [ownerPoke], expected: result("owner-poke", owner), planned: true, draws: 1 });
await checkVoicePlan({ name: "owner quote", messages: [ownerQuote], expected: { kind: "user", sourceMessageId: "owner-quote", authorKey: owner.authorKey, isOwner: true, layer: "quote" }, planned: true, draws: 1 });
for (const messages of [[ownerPlain, memberAt], [memberAt, ownerPlain], [memberAt], [ownerQuote, memberAt]]) {
  await checkVoicePlan({ name: "member direct with or without owner", messages, expected: memberDirectResult, planned: false, draws: 0 });
}
await checkVoicePlan({ name: "member quote", messages: [memberQuote], expected: { kind: "user", sourceMessageId: "member-quote", authorKey: member.authorKey, isOwner: false, layer: "quote" }, planned: false, draws: 0 });
await checkVoicePlan({ name: "ambiguous direct cannot fall back to quote", messages: [ownerQuote, memberAt, ownerAt], expected: { kind: "ambiguous" }, planned: false, draws: 0 });
for (const [name, messages] of [
  ["name only", [namedOnly]], ["all with owner tail", [msg(member, "ordinary"), ownerPlain]],
  ["continuation without addressing", [ownerPlain, msg(member, "continued")]],
] as const) await checkVoicePlan({ name, messages, expected: { kind: "none" }, planned: false, draws: 0 });
await checkVoicePlan({ name: "QQ private owner", surface: "private", messages: [ownerPlain], expected: { kind: "user", sourceMessageId: "owner-plain", authorKey: owner.authorKey, isOwner: true, layer: "direct" }, planned: true, draws: 1 });
await checkVoicePlan({ name: "owner within cooldown", messages: [ownerAt], expected: ownerDirectResult, recentVoiceMinutes: 5, planned: false, draws: 0 });
await checkVoicePlan({ name: "owner after cooldown, probability hits", messages: [ownerAt], expected: ownerDirectResult, recentVoiceMinutes: 30, randomValue: 0.4, planned: true, draws: 1 });
await checkVoicePlan({ name: "owner after cooldown, probability misses", messages: [ownerAt], expected: ownerDirectResult, recentVoiceMinutes: 30, randomValue: 0.6, planned: false, draws: 1 });
for (const enabled of [true, false]) {
  await checkVoicePlan({ name: `legacy non-owner force; enabled=${enabled}`, messages: [voiceRequest], expected: { kind: "user", sourceMessageId: "member-request", authorKey: member.authorKey, isOwner: false, layer: "direct" }, force: true, enabled, recentVoiceMinutes: 5, planned: enabled, draws: 0 });
}
await checkVoicePlan({ name: "command alone cannot execute", messages: [voiceCommand], expected: { kind: "none" }, planned: false, draws: 0 });
await checkVoicePlan({ name: "command does not interfere with owner random voice", messages: [voiceCommand, ownerAt], expected: ownerDirectResult, planned: true, draws: 1 });
const drawRequest = { ...msg(owner, "owner-at", { ...mention, content: "画一只猫" }), addressedToSelf: true };
await checkVoicePlan({ name: "unauthorized image request fails closed and does not cancel random voice", messages: [drawRequest], expected: ownerDirectResult, planned: true, draws: 1, imageReason: "not_authorized" });
await checkVoicePlan({ name: "authorized image request still cancels random voice", messages: [drawRequest], expected: ownerDirectResult, planned: false, draws: 1, imageReason: "confirmation_required", imageAuthorized: true });
await checkVoicePlan({ name: "forced voice still blocks authorized image request", messages: [drawRequest, voiceRequest], expected: { kind: "ambiguous" }, force: true, planned: true, draws: 0, imageReason: "voice_conflict", imageAuthorized: true });
console.log("2b: production pipeline → resolver → voice planner passed; cooldown, probability, legacy force, parse-only command and image conflict verified.");
