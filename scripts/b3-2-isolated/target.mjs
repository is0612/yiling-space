const databaseUrlKey = "YILING_B3_2_ISOLATED_DATABASE_URL";
const targetKey = "YILING_B3_2_ISOLATED_TARGET";

// Credentials and connection strings stay out of errors and check output.
export function readIsolatedTarget(env) {
  if (!env[databaseUrlKey]) throw new Error(`${databaseUrlKey} is required`);
  if (!env[targetKey]) throw new Error(`${targetKey} is required`);

  let url, expected;
  try {
    url = new URL(env[databaseUrlKey]);
    expected = JSON.parse(env[targetKey]);
  } catch {
    throw new Error("Invalid B3-2 isolated test target configuration");
  }
  const keys = ["host", "port", "database", "user", "systemIdentifier", "marker"];
  if (!expected || Object.keys(expected).length !== keys.length || keys.some(key => !Object.hasOwn(expected, key))
    || !["127.0.0.1", "[::1]"].includes(expected.host)
    || !Number.isInteger(expected.port) || expected.port < 1 || expected.port > 65535
    || typeof expected.database !== "string" || !/^yiling_b3_2_[a-z0-9_]{1,48}$/u.test(expected.database)
    || typeof expected.user !== "string" || !/^b3_2_[a-z0-9_]{1,48}$/u.test(expected.user)
    || typeof expected.systemIdentifier !== "string" || !/^[1-9][0-9]{0,19}$/u.test(expected.systemIdentifier)
    || typeof expected.marker !== "string" || !/^yiling-b3-2-isolated:[a-f0-9]{32}$/u.test(expected.marker)) {
    throw new Error("Invalid B3-2 isolated test target allowlist");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== expected.host
    || url.port !== String(expected.port) || url.pathname !== `/${expected.database}`
    || url.username !== expected.user || !url.password || url.search || url.hash) {
    throw new Error("B3-2 isolated database URL does not match the test target allowlist");
  }
  return { url: url.href, expected };
}
