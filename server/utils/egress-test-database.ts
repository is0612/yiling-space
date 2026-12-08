const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

export function egressTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env) {
  const configured = env.DATABASE_URL ?? "";
  const url = URL.canParse(configured) ? new URL(configured) : null;
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !loopbackHosts.includes(url.hostname)
    || url.search || url.hash || !/^\/yiling_egress_test_[a-f0-9]{32}$/u.test(url.pathname)
    || env.YILING_EGRESS_TEST_DB !== url.pathname.slice(1)) {
    throw new Error("SIMULATION_DATABASE_NOT_ISOLATED");
  }
  return url;
}
