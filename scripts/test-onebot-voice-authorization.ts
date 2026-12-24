import assert from "node:assert/strict";
import { readCapabilityTtl } from "../server/utils/capability-ttl";
import { resolveOnebotEvent, type OnebotHandlers } from "../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../server/utils/channel-adapter/onebot/configure";
import { GROUP_CHAT_DEFAULTS } from "../server/utils/channel-adapter/onebot/group-chat";
import {
  createOnebotCapabilityRuntime,
  onebotCapabilityResourceDrivers,
  type CapabilityTurn,
} from "../server/utils/channel-adapter/onebot/capability-turn";
import type { OnebotTurnAuthority } from "../server/utils/channel-adapter/onebot/image-authorization";
import {
  consumeOnebotAsrGrantForMessage,
  executeAuthorizedOnebotTts,
  planOnebotTtsAuthorization,
  type OnebotAuthorizedTts,
} from "../server/utils/channel-adapter/onebot/voice-authorization";
import {
  runPreparedOnebotTurn,
  type OnebotMessageSource,
} from "../server/utils/channel-adapter/onebot/message-handoff";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";
import { attachVoiceTranscripts, type ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { VOICE_UNTRANSCRIBED } from "../server/utils/voice";

type IdentityRow = {
  externalUserId: string;
  kind: "AI" | "HUMAN" | "UNKNOWN";
  isOwner: boolean;
};

type FixtureOptions = {
  characterId?: string;
  bindingId?: string;
  isGroup?: boolean;
  voiceEnabled?: boolean;
  voiceChance?: number;
  voiceCooldownMinutes?: number;
  voiceTranscribe?: boolean;
  allowGroupAsr?: boolean;
  ttlConfigured?: boolean;
  identities: Record<string, IdentityRow>;
  messages: ChannelTurnMessage[];
};

const CHAR_ID = "char-voice-auth-1";
const BINDING_ID = "bind-voice-auth-1";
const GROUP_ID = "40001";
const ACCOUNT_QQ = "88888";
const OWNER_QQ = "20000001";
const HUMAN_QQ = "20000002";
const UNKNOWN_QQ = "20000003";
const AI_QQ = "20000004";
const NOW = new Date("2026-12-23T12:00:00Z");

const ownerRow: IdentityRow = { externalUserId: OWNER_QQ, kind: "HUMAN", isOwner: true };
const humanRow: IdentityRow = { externalUserId: HUMAN_QQ, kind: "HUMAN", isOwner: false };
const unknownRow: IdentityRow = { externalUserId: UNKNOWN_QQ, kind: "UNKNOWN", isOwner: false };
const aiRow: IdentityRow = { externalUserId: AI_QQ, kind: "AI", isOwner: false };
const allIdentities: Record<string, IdentityRow> = {
  [OWNER_QQ]: ownerRow,
  [HUMAN_QQ]: humanRow,
  [UNKNOWN_QQ]: unknownRow,
  [AI_QQ]: aiRow,
};

const fakeTtsSettings = {
  provider: "openai" as const,
  model: "tts-1",
  voice: "alloy",
  apiBaseUrl: "https://fixture.invalid/v1",
  apiKey: "test-key",
  groupId: "",
  instructions: "",
  language: "zh",
  speed: 1,
};

function makeMessage(input: {
  id: string;
  author: string;
  content: string;
  commandText?: string;
  kind?: "AI" | "HUMAN" | "UNKNOWN";
  isOwner?: boolean;
  addressedToSelf?: boolean;
  quotedToSelf?: boolean;
  direct?: boolean;
  readOnly?: boolean;
  mentionTargets?: string[];
  voices?: ChannelTurnMessage["voices"];
}): ChannelTurnMessage {
  return {
    externalMessageId: input.id,
    authorOpenId: input.author,
    authorPlatformUid: input.author,
    authorDisplayName: `成员_${input.author}`,
    content: input.content,
    commandText: input.commandText ?? input.content,
    kind: input.kind ?? "HUMAN",
    ...(input.addressedToSelf !== undefined ? { addressedToSelf: input.addressedToSelf } : {}),
    ...(input.quotedToSelf !== undefined ? { quotedToSelf: input.quotedToSelf } : {}),
    ...(input.direct !== undefined ? { direct: input.direct } : {}),
    ...(input.readOnly !== undefined ? { readOnly: input.readOnly } : {}),
    ...(input.mentionTargets ? { mentionTargets: input.mentionTargets } : {}),
    ...(input.voices ? { voices: input.voices } : {}),
    speaker: { isOwner: input.isOwner ?? false },
  };
}

/** Real ResourceLedger + superviseOnebotConnection + runtime.deriveIdentity + runPreparedOnebotTurn. */
async function withRealTurn<T>(
  options: FixtureOptions,
  fn: (ctx: {
    turn: CapabilityTurn;
    authority: OnebotTurnAuthority;
    messages: ChannelTurnMessage[];
    sourceMessages: ChannelTurnMessage[];
    modelConfig: Record<string, unknown>;
    characterId: string;
    bindingId: string;
    isGroup: boolean;
  }) => Promise<T>,
): Promise<T> {
  const characterId = options.characterId ?? CHAR_ID;
  const bindingId = options.bindingId ?? BINDING_ID;
  const isGroup = options.isGroup ?? true;
  const modelConfig: Record<string, unknown> = {
    voiceEnabled: options.voiceEnabled ?? true,
    voiceChance: options.voiceChance ?? 100,
    voiceCooldownMinutes: options.voiceCooldownMinutes ?? 0,
    voiceTranscribe: options.voiceTranscribe ?? true,
    allowGroupAsr: options.allowGroupAsr ?? false,
    ttsModel: "tts-1",
    ttsProvider: "openai",
    ttsVoice: "alloy",
    voiceApiBaseUrl: "https://fixture.invalid/v1",
    asrModel: "whisper-1",
    asrProvider: "openai",
  };

  const ledger = new ResourceLedger({
    limits: {
      capacity: 64,
      usageHigh: 64,
      usageLow: 0,
      cleanupHigh: 64,
      cleanupLow: 0,
      batchSize: 64,
      retryMinMs: 1,
      retryMaxMs: 2,
    },
    now: () => NOW.getTime(),
    drivers: onebotCapabilityResourceDrivers,
  });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger, undefined, () => NOW.getTime());

  const record: OnebotConnectionRecord = {
    id: "fixture-voice-auth-conn",
    platform: "qq-onebot",
    accountQq: ACCOUNT_QQ,
    ownerQq: OWNER_QQ,
    ownerName: "Owner",
    snowlumaPassword: "",
    config: { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" },
    replyOnlyWhenMentioned: false,
    groupAnnouncementEnabled: false,
    bindings: [
      {
        id: bindingId,
        characterId,
        routingKey: "*",
        characterName: "fixture",
        replyWindowMinutes: 10,
        replyLimitPerWindow: 0,
        groupChat: GROUP_CHAT_DEFAULTS,
        groupChatModes: {},
        replyOnlyWhenMentioned: false,
        storeAmbientGroupMessages: false,
      },
    ],
  };

  const store = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
  const previous = store.__yilingPrisma;
  const prisma = {
    platformConnection: {
      findUnique: async () => ({
        id: record.id,
        platform: record.platform,
        status: "CONNECTED",
        platformAccountKey: record.accountQq,
        metadata: { ownerQq: record.ownerQq },
        characterBindings: record.bindings,
      }),
    },
    character: {
      findUnique: async () => ({ modelConfig }),
    },
    externalIdentity: {
      findUnique: async (args: { where?: { platform_platformUid?: { platformUid?: string } } }) => {
        const platformUid = args?.where?.platform_platformUid?.platformUid ?? "";
        const row = options.identities[platformUid];
        return row ? { kind: row.kind } : null;
      },
    },
  };
  store.__yilingPrisma = {
    $transaction: (read: (tx: typeof prisma) => unknown) => read(prisma),
  };

  const controller = new AbortController();
  let handlers: OnebotHandlers | undefined;
  const supervised = superviseOnebotConnection({
    record,
    signal: controller.signal,
    log() {},
    handleEvent: async () => ({}),
    async connect(_config, incoming) {
      handlers = incoming;
      return () => {};
    },
  });

  try {
    assert.ok(handlers, "superviseOnebotConnection must attach handlers");
    const projected = new WeakMap<ChannelTurnMessage, OnebotMessageSource>();
    const originals: OnebotMessageSource[] = [];
    for (const row of options.messages) {
      const event = resolveOnebotEvent(
        isGroup
          ? {
              post_type: "message",
              message_type: "group",
              message_id: row.externalMessageId,
              user_id: row.authorOpenId,
              self_id: ACCOUNT_QQ,
              group_id: GROUP_ID,
              message: row.content,
            }
          : {
              post_type: "message",
              message_type: "private",
              message_id: row.externalMessageId,
              user_id: row.authorOpenId,
              self_id: ACCOUNT_QQ,
              message: row.content,
            },
      );
      assert.ok(event, `resolveOnebotEvent failed for ${row.externalMessageId}`);
      void handlers.onMessage(event);
      const identity = runtime.deriveIdentity(record, event);
      assert.ok(identity, `runtime.deriveIdentity failed for ${row.externalMessageId}`);
      const source: OnebotMessageSource = { event, identity };
      projected.set(row, source);
      originals.push(source);
    }

    const ttl = options.ttlConfigured === false
      ? readCapabilityTtl(undefined)
      : readCapabilityTtl(JSON.stringify({ grantMs: 30000, selfCheckMs: 15000 }));

    let captured: T | undefined;
    const convId = originals[0]?.identity.association.conversationKey ?? `g:${GROUP_ID}`;
    const result = await runPreparedOnebotTurn(
      { runtime, ttl, connectionId: record.id, originals, projected },
      options.messages,
      {
        characterId,
        bindingId,
        externalConversationId: convId,
        eventType: isGroup ? "GROUP_MESSAGE" : "PRIVATE_MESSAGE",
      },
      async (turn, getIdentity) => {
        assert.ok(turn && getIdentity, "real CapabilityTurn and getIdentity must be bound");
        captured = await fn({
          turn,
          authority: { turn, getIdentity },
          messages: options.messages,
          sourceMessages: options.messages,
          modelConfig,
          characterId,
          bindingId,
          isGroup,
        });
        return captured;
      },
    );
    assert.notEqual(result, null, "runPreparedOnebotTurn should not return null");
    return captured as T;
  } finally {
    controller.abort();
    await supervised.catch(() => undefined);
    if (previous === undefined) delete store.__yilingPrisma;
    else store.__yilingPrisma = previous;
  }
}

// ── TTS Tests ───────────────────────────────────────────────────────────────

// 1. Owner explicit `&语音：` command succeeds, consumes once, duplicate/post-turn fail.
{
  let providerCalls = 0;
  let capturedAuth: OnebotAuthorizedTts | null = null;
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "101", author: OWNER_QQ, content: "&语音：你好呀", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.equal(plan.voiceRequested, true);
      assert.equal(plan.voicePlanned, true);
      assert.ok(plan.authorized);
      assert.equal(plan.authorized.expected.capability, "tts.synthesize");
      assert.equal(plan.authorized.expected.trigger, "explicit_command");
      assert.equal(plan.authorized.expected.authorKey, OWNER_QQ);
      capturedAuth = plan.authorized;

      const exec1 = await executeAuthorizedOnebotTts({
        authorization: plan.authorized,
        text: "你好呀",
        settings: fakeTtsSettings,
        synthesize: async () => { providerCalls += 1; return Buffer.from("silk-audio"); },
      });
      assert.equal(exec1.ok, true);
      assert.equal(providerCalls, 1);

      const exec2 = await executeAuthorizedOnebotTts({
        authorization: plan.authorized,
        text: "你好呀",
        settings: fakeTtsSettings,
        synthesize: async () => { providerCalls += 1; return Buffer.from("silk-audio"); },
      });
      assert.equal(exec2.ok, false);
      if (!exec2.ok) assert.equal(exec2.stage, "consume");
      assert.equal(providerCalls, 1);
    },
  );
  assert.ok(capturedAuth);
  const afterEnd = await executeAuthorizedOnebotTts({
    authorization: capturedAuth,
    text: "你好呀",
    settings: fakeTtsSettings,
    synthesize: async () => { providerCalls += 1; return Buffer.from("silk-audio"); },
  });
  assert.equal(afterEnd.ok, false);
  assert.equal(providerCalls, 1);
}

// 2. Owner legacy natural language request succeeds.
{
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "102", author: OWNER_QQ, content: "发个语音吧", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.equal(plan.voiceRequested, true);
      assert.equal(plan.voicePlanned, true);
      assert.equal(plan.authorized?.expected.trigger, "legacy_natural_language");
    },
  );
}

// 3. HUMAN (non-owner), UNKNOWN, AI requests are denied even with forged speaker.isOwner=true.
for (const [label, author, forgedOwner] of [
  ["HUMAN", HUMAN_QQ, true],
  ["UNKNOWN", UNKNOWN_QQ, true],
  ["AI", AI_QQ, true],
] as const) {
  let providerCalls = 0;
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "103", author, content: "发个语音", isOwner: forgedOwner, addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.equal(plan.voicePlanned, false, `${label} must not be authorized for TTS even with forged isOwner=true`);
      assert.equal(plan.authorized, null, `${label} must have no TTS grant`);
      const exec = await executeAuthorizedOnebotTts({
        authorization: plan.authorized,
        text: "测试",
        settings: fakeTtsSettings,
        synthesize: async () => { providerCalls += 1; return Buffer.from("silk"); },
      });
      assert.equal(exec.ok, false);
      assert.equal(providerCalls, 0);
    },
  );
}

// 4. Autonomous random voice requires real owner trigger; cannot borrow owner tail message.
{
  await withRealTurn(
    {
      identities: allIdentities,
      voiceChance: 100,
      voiceCooldownMinutes: 0,
      messages: [
        makeMessage({ id: "104", author: HUMAN_QQ, content: "聊聊", addressedToSelf: true, direct: true }),
        makeMessage({ id: "105", author: OWNER_QQ, content: "路过", addressedToSelf: false, direct: false }),
      ],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
        random: () => 0,
      });
      assert.equal(plan.voiceRequested, false);
      assert.equal(plan.voicePlanned, false);
      assert.equal(plan.authorized, null);
    },
  );

  await withRealTurn(
    {
      identities: allIdentities,
      voiceChance: 100,
      voiceCooldownMinutes: 0,
      messages: [makeMessage({ id: "106", author: OWNER_QQ, content: "今天真不错", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
        random: () => 0,
      });
      assert.equal(plan.voiceRequested, false);
      assert.equal(plan.voicePlanned, true);
      assert.equal(plan.authorized?.expected.trigger, "autonomous");
      assert.equal(plan.authorized?.expected.authorKey, OWNER_QQ);
    },
  );
}

// 5. Multi-author voice requests fail closed (cannot borrow owner authorization).
{
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [
        makeMessage({ id: "107", author: OWNER_QQ, content: "发个语音", addressedToSelf: true, direct: true }),
        makeMessage({ id: "108", author: HUMAN_QQ, content: "来条语音", addressedToSelf: true, direct: true }),
      ],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.equal(plan.voiceRequested, true);
      assert.equal(plan.voicePlanned, false);
      assert.equal(plan.authorized, null);
    },
  );
}

// 6. Cross-message consume fails closed.
{
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [
        makeMessage({ id: "109", author: OWNER_QQ, content: "发个语音", addressedToSelf: true, direct: true }),
        makeMessage({ id: "110", author: OWNER_QQ, content: "另一条消息", addressedToSelf: false, direct: false }),
      ],
    },
    async ({ turn, authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.ok(plan.authorized);
      const wrongClaim = { ...plan.authorized.expected, sourceMessageId: messages[1]!.externalMessageId };
      assert.equal(turn.consume(plan.authorized.grant, wrongClaim), null);
    },
  );
}

// 7. TTL unconfigured fails closed and never invokes provider.
{
  let providerCalls = 0;
  await withRealTurn(
    {
      identities: allIdentities,
      ttlConfigured: false,
      messages: [makeMessage({ id: "111", author: OWNER_QQ, content: "发个语音", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.equal(plan.voicePlanned, false);
      assert.equal(plan.authorized, null);
      assert.equal(plan.deniedReason, "ttl_unconfigured");
      const exec = await executeAuthorizedOnebotTts({
        authorization: plan.authorized,
        text: "你好",
        settings: fakeTtsSettings,
        synthesize: async () => { providerCalls += 1; return Buffer.from("silk"); },
      });
      assert.equal(exec.ok, false);
      assert.equal(providerCalls, 0);
    },
  );
}

// 8. TTS provider failure returns provider error so caller falls back to text.
{
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "112", author: OWNER_QQ, content: "发个语音", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages, sourceMessages, modelConfig, characterId, bindingId, isGroup }) => {
      const plan = planOnebotTtsAuthorization({
        characterId,
        bindingId,
        isGroup,
        modelConfig,
        voiceCapable: true,
        hasVoiceSettings: true,
        messages,
        sourceMessages,
        authority,
      });
      assert.ok(plan.authorized);
      const exec = await executeAuthorizedOnebotTts({
        authorization: plan.authorized,
        text: "你好",
        settings: fakeTtsSettings,
        synthesize: async () => null,
      });
      assert.equal(exec.ok, false);
      if (!exec.ok) assert.equal(exec.stage, "provider");
    },
  );
}

// ── ASR Tests ───────────────────────────────────────────────────────────────

const asrContextBase = (modelConfig: Record<string, unknown>, characterId: string, bindingId: string) => ({
  modelConfig,
  chatModel: "gpt-4o-mini",
  apiBaseUrl: "https://fixture.invalid/v1",
  apiKey: "chat-key",
  voiceApiKey: "voice-key",
  asrApiKey: "asr-key",
  characterId,
  bindingId,
});

// 9. Authorized owner voice transcribed normally; HUMAN/UNKNOWN/AI obey contract.
for (const [label, author, allowGroupAsr, shouldCall] of [
  ["owner", OWNER_QQ, false, true],
  ["HUMAN (allowGroupAsr=false)", HUMAN_QQ, false, false],
  ["HUMAN (allowGroupAsr=true)", HUMAN_QQ, true, true],
  ["UNKNOWN (allowGroupAsr=true)", UNKNOWN_QQ, true, false],
  ["AI (allowGroupAsr=true)", AI_QQ, true, false],
] as const) {
  let calls = 0;
  await withRealTurn(
    {
      identities: allIdentities,
      voiceTranscribe: true,
      allowGroupAsr,
      messages: [makeMessage({
        id: "201",
        author,
        content: "[语音]",
        voices: [{ url: "https://fixture.invalid/a.amr" }],
      })],
    },
    async ({ authority, messages, modelConfig, characterId, bindingId }) => {
      const result = await attachVoiceTranscripts(
        messages,
        asrContextBase(modelConfig, characterId, bindingId),
        async () => { calls += 1; return ["转写文本"]; },
        authority,
      );
      assert.equal(calls, shouldCall ? 1 : 0, `${label} ASR provider call count`);
      assert.equal(result[0]!.content, shouldCall ? "[语音：转写文本]" : "[语音]", `${label} transcript content`);
    },
  );
}

// 10. Mixed multi-author voices are strictly isolated per message.
{
  const calledUrls: string[] = [];
  await withRealTurn(
    {
      identities: allIdentities,
      voiceTranscribe: true,
      allowGroupAsr: false,
      messages: [
        makeMessage({ id: "202", author: UNKNOWN_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/unknown.amr" }] }),
        makeMessage({ id: "203", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/owner.amr" }] }),
      ],
    },
    async ({ authority, messages, modelConfig, characterId, bindingId }) => {
      const result = await attachVoiceTranscripts(
        messages,
        asrContextBase(modelConfig, characterId, bindingId),
        async (refs) => {
          calledUrls.push(...refs.map(ref => ref.url));
          return refs.map(() => "主人语音");
        },
        authority,
      );
      assert.deepEqual(calledUrls, ["https://fixture.invalid/owner.amr"]);
      assert.equal(result[0]!.content, "[语音]");
      assert.equal(result[1]!.content, "[语音：主人语音]");
    },
  );
}

// 11. Same author two voice messages cannot reuse the same grant.
{
  await withRealTurn(
    {
      identities: allIdentities,
      voiceTranscribe: true,
      allowGroupAsr: false,
      messages: [
        makeMessage({ id: "204", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/1.amr" }] }),
        makeMessage({ id: "205", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/2.amr" }] }),
      ],
    },
    async ({ turn, authority, messages, characterId, bindingId }) => {
      const g1 = consumeOnebotAsrGrantForMessage({
        authority,
        characterId,
        bindingId,
        message: messages[0]!,
      });
      assert.equal(g1.ok, true);
      if (g1.ok) {
        assert.equal(turn.consume(g1.grant, g1.expected), null, "cannot consume same grant twice");
        assert.equal(
          turn.consume(g1.grant, { ...g1.expected, sourceMessageId: messages[1]!.externalMessageId }),
          null,
          "cannot reuse grant for another message of the same author",
        );
      }
      const g2 = consumeOnebotAsrGrantForMessage({
        authority,
        characterId,
        bindingId,
        message: messages[1]!,
      });
      assert.equal(g2.ok, true, "second message gets its own distinct grant");
    },
  );
}

// 12. Missing identity/authority skips without calling provider.
{
  let calls = 0;
  const msg = makeMessage({ id: "206", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/a.amr" }] });
  const result = await attachVoiceTranscripts(
    [msg],
    asrContextBase({ voiceTranscribe: true, asrModel: "whisper-1", asrProvider: "openai" }, CHAR_ID, BINDING_ID),
    async () => { calls += 1; return ["不应执行"]; },
    undefined,
  );
  assert.equal(calls, 0);
  assert.equal(result[0]!.content, "[语音]");
}

// 13. TTL disabled skips ASR provider.
{
  let calls = 0;
  await withRealTurn(
    {
      identities: allIdentities,
      ttlConfigured: false,
      voiceTranscribe: true,
      messages: [makeMessage({ id: "207", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/a.amr" }] })],
    },
    async ({ authority, messages, modelConfig, characterId, bindingId }) => {
      const result = await attachVoiceTranscripts(
        messages,
        asrContextBase(modelConfig, characterId, bindingId),
        async () => { calls += 1; return ["不应执行"]; },
        authority,
      );
      assert.equal(calls, 0);
      assert.equal(result[0]!.content, "[语音]");
    },
  );
}

// 14. Per-turn MAX_VOICES_PER_TURN cap prevents extra provider calls.
{
  const calledUrls: string[] = [];
  await withRealTurn(
    {
      identities: allIdentities,
      voiceTranscribe: true,
      messages: [
        makeMessage({
          id: "208",
          author: OWNER_QQ,
          content: "[语音][语音][语音]",
          voices: [
            { url: "https://fixture.invalid/1.amr" },
            { url: "https://fixture.invalid/2.amr" },
            { url: "https://fixture.invalid/3.amr" },
          ],
        }),
      ],
    },
    async ({ authority, messages, modelConfig, characterId, bindingId }) => {
      const result = await attachVoiceTranscripts(
        messages,
        asrContextBase(modelConfig, characterId, bindingId),
        async (refs) => {
          calledUrls.push(...refs.map(r => r.url));
          return refs.map((_, i) => `语音${i + 1}`);
        },
        authority,
      );
      assert.equal(calledUrls.length, 2);
      assert.equal(result[0]!.content, "[语音：语音1][语音：语音2][语音]");
    },
  );
}

// 15. ASR provider failure preserves VOICE_UNTRANSCRIBED placeholder.
{
  await withRealTurn(
    {
      identities: allIdentities,
      voiceTranscribe: true,
      messages: [makeMessage({ id: "209", author: OWNER_QQ, content: "[语音]", voices: [{ url: "https://fixture.invalid/fail.amr" }] })],
    },
    async ({ authority, messages, modelConfig, characterId, bindingId }) => {
      const result = await attachVoiceTranscripts(
        messages,
        asrContextBase(modelConfig, characterId, bindingId),
        async () => [null],
        authority,
      );
      assert.equal(result[0]!.content, VOICE_UNTRANSCRIBED);
    },
  );
}

console.log("OneBot TTS / ASR authorization checks passed: all 15 scenarios verified.");
