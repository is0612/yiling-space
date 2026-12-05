import assert from "node:assert/strict";
import { attachImageDescriptions, type ChannelTurnMessage } from "../../server/utils/channel-adapter/pipeline";
import { createOnebotCapabilityRuntime, onebotCapabilityResourceDrivers } from "../../server/utils/channel-adapter/onebot/capability-turn";
import { runPreparedOnebotTurn } from "../../server/utils/channel-adapter/onebot/message-handoff";
import { resolveOnebotEvent, type OnebotHandlers } from "../../server/utils/channel-adapter/onebot/client";
import type { OnebotConnectionRecord } from "../../server/utils/channel-adapter/onebot/configure";
import { ResourceLedger } from "../../server/utils/channel-adapter/onebot/resource-ledger";
import { superviseOnebotConnection } from "../../server/utils/channel-adapter/onebot/supervise";
import { GROUP_CHAT_DEFAULTS } from "../../server/utils/channel-adapter/onebot/group-chat";

/** Real handoff, isolated ownership reads, no network/production dependencies. */
export const describeFixtureAttachments: typeof attachImageDescriptions = async (rows, context, services, budget) => {
  const ledger = new ResourceLedger({ limits: { capacity: 64, usageHigh: 64, usageLow: 0,
    cleanupHigh: 64, cleanupLow: 0, batchSize: 64, retryMinMs: 1, retryMaxMs: 2 }, now: () => 0, drivers: onebotCapabilityResourceDrivers });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger, undefined, () => 0);
  const bindingId = context.bindingId;
  const characterId = context.characterId;
  const record: OnebotConnectionRecord = {
    id: "fixture-connection", platform: "qq-onebot", accountQq: "99999", ownerQq: "", ownerName: "", snowlumaPassword: "",
    config: { wsUrl: "ws://fixture.invalid", httpUrl: "https://fixture.invalid" }, replyOnlyWhenMentioned: false, groupAnnouncementEnabled: false,
    bindings: [{ id: bindingId, characterId, routingKey: "*", characterName: "fixture", replyWindowMinutes: 10, replyLimitPerWindow: 0,
      groupChat: GROUP_CHAT_DEFAULTS, groupChatModes: {}, replyOnlyWhenMentioned: false, storeAmbientGroupMessages: false }],
  };
  const store = globalThis as typeof globalThis & { __yilingPrisma?: unknown };
  const previous = store.__yilingPrisma;
  const prisma = {
    platformConnection: { findUnique: async () => ({ id: record.id, platform: record.platform, status: "CONNECTED", platformAccountKey: record.accountQq,
      metadata: {}, characterBindings: record.bindings }) },
    character: { findUnique: async () => ({ modelConfig: { imageUnderstanding: true, allowGroupVision: true } }) },
    externalIdentity: { findUnique: async () => ({ kind: "HUMAN" }) },
  };
  store.__yilingPrisma = { $transaction: (read: (tx: typeof prisma) => unknown) => read(prisma) };
  const controller = new AbortController();
  let handlers: OnebotHandlers | undefined;
  const supervised = superviseOnebotConnection({ record, signal: controller.signal, log() {}, handleEvent: async () => ({}),
    async connect(_config, incoming) { handlers = incoming; return () => {}; } });
  try {
    assert.ok(handlers);
    const projected = new WeakMap<ChannelTurnMessage, { event: NonNullable<ReturnType<typeof resolveOnebotEvent>>; identity: NonNullable<ReturnType<typeof runtime.deriveIdentity>> }>();
    const originals = rows.map(row => {
      const event = resolveOnebotEvent({ post_type: "message", message_type: "group", message_id: row.externalMessageId,
        user_id: row.authorOpenId, self_id: record.accountQq, group_id: "10001", message: "fixture" });
      assert.ok(event);
      void handlers!.onMessage(event);
      const identity = runtime.deriveIdentity(record, event);
      assert.ok(identity);
      const source = { event, identity };
      projected.set(row, source);
      return source;
    });
    const result = await runPreparedOnebotTurn({ runtime, ttl: { state: "enabled", grantMs: 1000, selfCheckMs: 1000 }, projected, originals }, rows,
      { characterId, bindingId, externalConversationId: "g:10001", eventType: "GROUP_MESSAGE" }, async (turn, getIdentity) => {
        assert.ok(turn && getIdentity);
        return attachImageDescriptions(rows, context, services, budget, { turn, getIdentity });
      });
    assert.ok(result);
    return result;
  } finally {
    controller.abort();
    try { await supervised; } finally { store.__yilingPrisma = previous; }
  }
};
