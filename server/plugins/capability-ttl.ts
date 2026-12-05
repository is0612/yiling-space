import { readCapabilityTtl } from "../utils/capability-ttl";

export default defineNitroPlugin((nitro) => {
  const ttl = readCapabilityTtl(process.env.YILING_CAPABILITY_TTL);
  if (ttl.state === "disabled") console.warn("[capability] ttl_unconfigured");
  // Read-only snapshot for future Nitro entry points; no route or worker gating in this batch.
  Object.defineProperty(nitro, "capabilityTtl", { value: ttl });
});

declare module "nitropack/types" {
  interface NitroApp { readonly capabilityTtl: import("../utils/capability-ttl").CapabilityTtl }
}
