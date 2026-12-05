import assert from "node:assert/strict";
import { createOnebotCapabilityRuntime, onebotCapabilityResourceDrivers } from "../../server/utils/channel-adapter/onebot/capability-turn";
import { capabilityTtlDisabled } from "../../server/utils/capability-ttl";
import { ResourceLedger } from "../../server/utils/channel-adapter/onebot/resource-ledger";
import { createReplySender } from "../../server/utils/channel-adapter/onebot/serve";
import type { ChannelReplySender } from "../../server/utils/channel-adapter/pipeline";

export function fixtureReplySender(...[config, target, quote]: Parameters<typeof createReplySender>): ChannelReplySender {
  const ledger = new ResourceLedger({
    limits: { capacity: 32, usageHigh: 32, usageLow: 0, cleanupHigh: 32, cleanupLow: 0, batchSize: 10, retryMinMs: 5, retryMaxMs: 20 },
    now: () => 0, drivers: onebotCapabilityResourceDrivers,
  });
  ledger.markReady();
  const runtime = createOnebotCapabilityRuntime(ledger);
  const scope = { characterId: "fixture", bindingId: "fixture", conversationKey: target.messageType === "group"
    ? `g:${target.groupId}` : `c:${target.userId}` };
  return (...args) => {
    const sender = createReplySender(config, target, quote, scope);
    const control = runtime.beginCapabilityTurn(scope, [], sender, capabilityTtlDisabled);
    assert.ok(control);
    return control.turn.run(() => control.turn.replySender(...args));
  };
}
