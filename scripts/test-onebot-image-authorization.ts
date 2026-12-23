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
import {
  FIXED_IMAGE_REFUSAL_REPLY,
  FIXED_IMAGE_UNAVAILABLE_REPLY,
  consumeOnebotImageSelfCheckGrant,
  createImageGenerationBudget,
  executeAuthorizedOnebotImageGeneration,
  planOnebotImageAuthorization,
  type OnebotTurnAuthority,
} from "../server/utils/channel-adapter/onebot/image-authorization";
import {
  runPreparedOnebotTurn,
  type OnebotMessageSource,
} from "../server/utils/channel-adapter/onebot/message-handoff";
import { ResourceLedger } from "../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../server/utils/channel-adapter/onebot/supervise";
import type { ChannelTurnMessage } from "../server/utils/channel-adapter/pipeline";
import { blockedImageReply, imageDecisionReply } from "../server/utils/image-execution";
import { planImageReplyDecision, type ImageGenerationResult } from "../server/utils/image-generation";
import type { ImageOfferHistoryMessage } from "../server/utils/image-offer";

type IdentityRow = {
  externalUserId: string;
  kind: "AI" | "HUMAN" | "UNKNOWN";
  isOwner: boolean;
};

type FixtureOptions = {
  characterId?: string;
  bindingId?: string;
  isGroup?: boolean;
  imageEnabled?: boolean;
  allowGroupImageGeneration?: boolean;
  ttlConfigured?: boolean;
  identities: Record<string, IdentityRow>;
  messages: ChannelTurnMessage[];
  history?: ImageOfferHistoryMessage[];
};

const CHAR_ID = "char-image-auth-1";
const BINDING_ID = "bind-image-auth-1";
const GROUP_ID = "30001";
const ACCOUNT_QQ = "99999";
const OWNER_QQ = "10000001";
const HUMAN_QQ = "10000002";
const UNKNOWN_QQ = "10000003";
const AI_QQ = "10000004";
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
  }) => Promise<T>,
): Promise<T> {
  const characterId = options.characterId ?? CHAR_ID;
  const bindingId = options.bindingId ?? BINDING_ID;
  const isGroup = options.isGroup ?? true;
  const imageEnabled = options.imageEnabled ?? true;
  const allowGroupImageGeneration = options.allowGroupImageGeneration ?? false;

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
    id: "fixture-image-auth-conn",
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
      findUnique: async () => ({
        modelConfig: {
          imageEnabled,
          allowGroupImageGeneration,
          imageChance: 100,
          imageCooldownMinutes: 0,
          imageDailyLimit: 5,
        },
      }),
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
        });
        return captured;
      },
    );
    assert.ok(result !== null, "runPreparedOnebotTurn must not reject valid turn");
    return captured as T;
  } finally {
    controller.abort();
    try {
      await supervised;
    } finally {
      store.__yilingPrisma = previous;
    }
  }
}

const okImageResult: ImageGenerationResult = {
  ok: true,
  mode: "text_to_image",
  image: {
    relativePath: "images/test-out.png",
    bytes: 1234,
    width: 1024,
    height: 1024,
    mimeType: "image/png",
  },
};

const failedImageResult: ImageGenerationResult = {
  ok: false,
  reason: "provider_error",
};

async function runTests() {
  // 1. 主人正常生图（explicit_command & derived self-check）
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: false,
      messages: [makeMessage({ id: "m-owner-cmd", author: OWNER_QQ, content: "&出图：海边日落", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.request.kind, "explicit_command");
      assert.ok(plan.authorized);
      assert.equal(plan.authorized.grant.basis, "owner");
      assert.equal(plan.authorized.grant.trigger, "explicit_command");
      assert.equal(plan.fixedRefusalReply, null);
      assert.equal(plan.promptAuthorized, true);

      const decision = planImageReplyDecision({
        modelConfig: { imageEnabled: true, imageChance: 0, imageCooldownMinutes: 60, imageDailyLimit: 5 },
        channelSupported: true, configured: true, request: plan.request, todayCount: 0, now: NOW, allowAutonomous: plan.allowAutonomous,
      });
      assert.equal(decision.status, "approved");
      assert.equal(decision.trigger, "explicit_command");

      const budget = createImageGenerationBudget(1);
      let providerCalls = 0;
      const exec = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "海边日落", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(exec.ok, true);
      assert.equal(providerCalls, 1);
      assert.equal(budget.remaining, 0);

      // 派生自检凭证仅能消费一次
      const sc1 = consumeOnebotImageSelfCheckGrant(plan.authorized, exec.grant);
      assert.ok(sc1);
      assert.equal(sc1.capability, "vision.generated_self_check");
      const sc2 = consumeOnebotImageSelfCheckGrant(plan.authorized, exec.grant);
      assert.equal(sc2, null, "duplicate self-check grant must fail");
    },
  );

  // 2. HUMAN 群友开关关闭时拒绝（&出图：固定拒答、不覆盖普通回复、不扣预算、不调供应商）
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: false,
      messages: [makeMessage({ id: "m-human-off", author: HUMAN_QQ, content: "&出图：橘猫", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.authorized, null);
      assert.equal(plan.deniedReason, "not_authorized");
      assert.equal(plan.fixedRefusalReply, FIXED_IMAGE_REFUSAL_REPLY);
      assert.equal(plan.promptAuthorized, false);
      assert.equal(
        imageDecisionReply({
          status: "blocked", trigger: "explicit_command", requested: true, blockedReason: "not_authorized", todayCount: null, limit: 5,
        }),
        null,
        "authorization denial must not overwrite normal reply",
      );

      const budget = createImageGenerationBudget(1);
      let providerCalls = 0;
      const exec = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: { characterId: CHAR_ID, authorKey: HUMAN_QQ, sourceMessageId: "m-human-off", capability: "image.generate", trigger: "explicit_command" },
        budget,
        generation: { settings: {} as never, prompt: "橘猫", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(exec.ok, false);
      assert.equal(exec.stage, "authorization");
      assert.equal(budget.remaining, 1);
      assert.equal(providerCalls, 0);
    },
  );

  // 3. HUMAN 群友开关开启时按授权规则执行
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [makeMessage({ id: "m-human-on", author: HUMAN_QQ, content: "&出图：星空", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized);
      assert.equal(plan.authorized.grant.basis, "group_member");
      const budget = createImageGenerationBudget(1);
      let providerCalls = 0;
      const exec = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "星空", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(exec.ok, true);
      assert.equal(providerCalls, 1);
      assert.equal(budget.remaining, 0);
    },
  );

  // 4. UNKNOWN 拒绝受保护生图（即使群友开关开启、调用方伪造 kind="HUMAN"）
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [makeMessage({ id: "m-unknown", author: UNKNOWN_QQ, content: "&出图：森林", addressedToSelf: true, direct: true, kind: "HUMAN" })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.authorized, null);
      assert.equal(plan.deniedReason, "not_authorized");
      assert.equal(plan.fixedRefusalReply, FIXED_IMAGE_REFUSAL_REPLY);
      assert.equal(plan.allowAutonomous, false);
    },
  );

  // 5. AI 身份拒绝（即使群友开关开启）
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [makeMessage({ id: "m-ai", author: AI_QQ, content: "&出图：机器猫", addressedToSelf: true, direct: true, kind: "AI" })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.authorized, null);
      assert.equal(plan.allowAutonomous, false);
    },
  );

  // 6. 没有真实触发者时拒绝（自主生图）
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [makeMessage({ id: "m-none", author: HUMAN_QQ, content: "今天天气真不错", addressedToSelf: false, direct: false })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.turnTrigger.kind, "none");
      assert.equal(plan.authorized, null);
      assert.equal(plan.allowAutonomous, false);
    },
  );

  // 7. 多个不同作者导致触发者歧义时拒绝
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [
        makeMessage({ id: "m-amb-1", author: OWNER_QQ, content: "说说刚才的图", addressedToSelf: true, direct: true }),
        makeMessage({ id: "m-amb-2", author: HUMAN_QQ, content: "我也想聊聊", addressedToSelf: true, direct: true }),
      ],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.turnTrigger.kind, "ambiguous");
      assert.equal(plan.authorized, null);
      assert.equal(plan.allowAutonomous, false);
    },
  );

  // 8 & 9 & 13. 凭证重复消费失败、跨角色/跨消息使用失败，且消费失败不扣预算、不调供应商
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "m-consume", author: OWNER_QQ, content: "&出图：雪山", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized);

      const budget = createImageGenerationBudget(2);
      let providerCalls = 0;

      const crossChar = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: { ...plan.authorized.expected, characterId: "other-char" },
        budget,
        generation: { settings: {} as never, prompt: "雪山", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(crossChar.ok, false);
      assert.equal(crossChar.stage, "consume");
      assert.equal(budget.remaining, 2);
      assert.equal(providerCalls, 0);

      const crossMsg = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: { ...plan.authorized.expected, sourceMessageId: "other-msg" },
        budget,
        generation: { settings: {} as never, prompt: "雪山", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(crossMsg.ok, false);
      assert.equal(crossMsg.stage, "consume");
      assert.equal(budget.remaining, 2);
      assert.equal(providerCalls, 0);

      const first = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "雪山", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(first.ok, true);
      assert.equal(budget.remaining, 1);
      assert.equal(providerCalls, 1);

      const duplicate = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "雪山", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(duplicate.ok, false);
      assert.equal(duplicate.stage, "consume");
      assert.equal(budget.remaining, 1);
      assert.equal(providerCalls, 1);
    },
  );

  // 10. 轮次结束后凭证失效
  let leakedAuthorization: NonNullable<ReturnType<typeof planOnebotImageAuthorization>["authorized"]> | null = null;
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "m-ended", author: OWNER_QQ, content: "&出图：灯塔", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized);
      leakedAuthorization = plan.authorized;
    },
  );
  assert.ok(leakedAuthorization);
  const afterEndBudget = createImageGenerationBudget(1);
  let afterEndCalls = 0;
  const afterEnd = await executeAuthorizedOnebotImageGeneration({
    authorization: leakedAuthorization,
    expected: (leakedAuthorization as NonNullable<typeof leakedAuthorization>).expected,
    budget: afterEndBudget,
    generation: { settings: {} as never, prompt: "灯塔", characterId: CHAR_ID },
    generate: async () => { afterEndCalls += 1; return okImageResult; },
  });
  assert.equal(afterEnd.ok, false);
  assert.equal(afterEnd.stage, "authorization");
  assert.equal(afterEndBudget.remaining, 1);
  assert.equal(afterEndCalls, 0);

  // 11. TTL 未配置时拒绝（主人也不能绕过 R19）
  await withRealTurn(
    {
      identities: allIdentities,
      ttlConfigured: false,
      messages: [makeMessage({ id: "m-ttl-off", author: OWNER_QQ, content: "&出图：月亮", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.authorized, null);
      assert.equal(plan.deniedReason, "ttl_unconfigured");
      assert.equal(plan.fixedRefusalReply, FIXED_IMAGE_UNAVAILABLE_REPLY);
    },
  );

  // 14. 预算拒绝不调用生图供应商
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "m-budget-zero", author: OWNER_QQ, content: "&出图：云海", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized);
      const budget = createImageGenerationBudget(0);
      let providerCalls = 0;
      const exec = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "云海", characterId: CHAR_ID },
        generate: async () => { providerCalls += 1; return okImageResult; },
      });
      assert.equal(exec.ok, false);
      assert.equal(exec.stage, "budget");
      assert.equal(providerCalls, 0);
    },
  );

  // 15. 生图供应商失败时保留业务状态（凭证不退回、可生成原有失败提示）
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "m-provider-fail", author: OWNER_QQ, content: "&出图：雨巷", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized);
      const budget = createImageGenerationBudget(1);
      const exec = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget,
        generation: { settings: {} as never, prompt: "雨巷", characterId: CHAR_ID },
        generate: async () => failedImageResult,
      });
      assert.equal(exec.ok, false);
      assert.equal(exec.stage, "provider");
      assert.equal(budget.remaining, 0);
      assert.ok(blockedImageReply("generation_failed").includes("没有成功"));
      const retry = await executeAuthorizedOnebotImageGeneration({
        authorization: plan.authorized,
        expected: plan.authorized.expected,
        budget: createImageGenerationBudget(1),
        generation: { settings: {} as never, prompt: "雨巷", characterId: CHAR_ID },
        generate: async () => okImageResult,
      });
      assert.equal(retry.ok, false);
      assert.equal(retry.stage, "consume");
    },
  );

  // 额外：轮次中存在主人消息但由群友触发，不能替代主人实际触发
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: false,
      messages: [
        makeMessage({ id: "m-owner-bg", author: OWNER_QQ, content: "哈哈", addressedToSelf: false, direct: false, isOwner: true }),
        makeMessage({ id: "m-member-cmd", author: HUMAN_QQ, content: "&出图：彩虹", addressedToSelf: true, direct: true }),
      ],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.authorized, null, "owner message in turn must never authorize member request");
      assert.equal(plan.deniedReason, "not_authorized");
    },
  );

  // 额外：旧提议确认走 offer_confirmation trigger
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: true,
      messages: [makeMessage({ id: "m-legacy-confirm", author: HUMAN_QQ, content: "出吧", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const offer: ImageOfferHistoryMessage = {
        id: "offer-1",
        role: "ASSISTANT",
        content: "要画一只橘猫吗？",
        occurredAt: new Date(NOW.getTime() - 1000),
        metadata: { imageOffer: { prompt: "橘猫在窗台晒太阳", authorOpenId: HUMAN_QQ } },
      };
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [offer], authority, now: NOW,
      });
      assert.equal(plan.request.kind, "confirmation");
      assert.ok(plan.authorized);
      assert.equal(plan.authorized.grant.trigger, "offer_confirmation");
    },
  );

  // 额外：消息被克隆后通过 sourceMessages 仍可准确匹配绑定身份
  await withRealTurn(
    {
      identities: allIdentities,
      messages: [makeMessage({ id: "m-lineage", author: OWNER_QQ, content: "&出图：樱花", addressedToSelf: true, direct: true })],
    },
    async ({ authority, sourceMessages }) => {
      const clonedMessages = sourceMessages.map(m => ({ ...m, content: `${m.content}（附加描述）` }));
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages: clonedMessages, sourceMessages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.ok(plan.authorized, "cloned message must still resolve bound identity via sourceMessages");
      assert.equal(plan.authorized.grant.basis, "owner");
    },
  );

  // 额外：自主生图在真实主人触发下通过 authorize(..., "autonomous")
  await withRealTurn(
    {
      identities: allIdentities,
      allowGroupImageGeneration: false,
      messages: [makeMessage({ id: "m-auto-owner", author: OWNER_QQ, content: "今天的晚霞真好看", addressedToSelf: true, direct: true })],
    },
    async ({ authority, messages }) => {
      const plan = planOnebotImageAuthorization({
        characterId: CHAR_ID, bindingId: BINDING_ID, isGroup: true, messages, recentStoredMessages: [], authority, now: NOW,
      });
      assert.equal(plan.request.kind, "none");
      assert.equal(plan.allowAutonomous, true);
      assert.ok(plan.authorized);
      assert.equal(plan.authorized.grant.trigger, "autonomous");
      assert.equal(plan.authorized.grant.basis, "owner");
    },
  );

  console.log("OneBot image authorization integration: all 15 required scenarios + owner-spoof/offer-confirmation/lineage/autonomous passed.");
}

runTests().catch(error => {
  console.error(error);
  process.exit(1);
});
