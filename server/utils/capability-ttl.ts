export type CapabilityTtl = Readonly<{ state: "disabled"; reason: "ttl_unconfigured" }>
  | Readonly<{ state: "enabled"; grantMs: number; selfCheckMs: number }>;

export const capabilityTtlDisabled = Object.freeze({ state: "disabled", reason: "ttl_unconfigured" } as const);

export function snapshotCapabilityTtl(input: CapabilityTtl): CapabilityTtl {
  const { state, grantMs, selfCheckMs } = input?.state === "enabled" ? input : { state: "disabled", grantMs: 0, selfCheckMs: 0 };
  return state === "enabled" && Number.isSafeInteger(grantMs) && grantMs > 0 && Number.isSafeInteger(selfCheckMs) && selfCheckMs > 0
    ? Object.freeze({ state, grantMs, selfCheckMs }) : capabilityTtlDisabled;
}

/** Called once per process at its composition root. Never read env in a request or a turn. */
export function readCapabilityTtl(raw: string | undefined): CapabilityTtl {
  if (!raw) return capabilityTtlDisabled;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)
      || !Object.hasOwn(parsed, "grantMs") || !Object.hasOwn(parsed, "selfCheckMs") || Object.keys(parsed).length !== 2) return capabilityTtlDisabled;
    return snapshotCapabilityTtl({ state: "enabled", ...(parsed as { grantMs: number; selfCheckMs: number }) });
  } catch { return capabilityTtlDisabled; }
}
