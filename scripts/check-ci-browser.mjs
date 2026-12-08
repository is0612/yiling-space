import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

// Mirror the Linux discovery order and restricted launch environment used by browser-observe.ts.
const googleChrome = "/usr/bin/google-chrome";
const candidates = process.argv[2] === "--google-chrome"
  ? [googleChrome]
  : ["/usr/bin/chromium", "/usr/bin/chromium-browser", googleChrome];
const executablePath = candidates.find(file => fs.existsSync(file));
const launcher = executablePath ? path.basename(executablePath) : "none";
const ciBrowserEnv = Object.fromEntries(
  ["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG"]
    .filter(key => process.env[key]).map(key => [key, process.env[key]]),
);
const failureCategories = [
  [/^BROWSER_NOT_INSTALLED$/u, "missing-browser"],
  [/^BROWSER_REQUIRES_NON_ROOT$/u, "root-user"],
  [/No usable sandbox|zygote_host|SUID sandbox|namespace.*Operation not permitted/iu, "sandbox"],
  [/shared libraries|missing dependencies/iu, "dependencies"],
  [/crashpad.*--database/iu, "crashpad"],
  [/EACCES|permission denied/iu, "permission"],
  [/timeout/iu, "timeout"],
];

const launchTimeoutMs = 30_000;
let launchStarted;
let launchElapsedMs;
let browser;
let stage = "discover";
try {
  if (!executablePath) throw new Error("BROWSER_NOT_INSTALLED");
  if (process.getuid?.() === 0) throw new Error("BROWSER_REQUIRES_NON_ROOT");
  stage = "executable-access";
  fs.accessSync(executablePath, fs.constants.X_OK);
  stage = "chromium-launch";
  launchStarted = performance.now();
  browser = await chromium.launch({
    executablePath, chromiumSandbox: true, headless: true, timeout: launchTimeoutMs, env: ciBrowserEnv,
    args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-breakpad", "--no-first-run"],
  });
  launchElapsedMs = Math.round(performance.now() - launchStarted);
  stage = "new-page";
  const page = await browser.newPage();
  stage = "render";
  await page.setContent("<p>CI browser probe</p>", { timeout: 5000 });
  if (await page.locator("p").textContent({ timeout: 5000 }) !== "CI browser probe") throw new Error("BROWSER_RENDER_FAILED");
  if (process.platform === "linux") {
    stage = "sandbox-status";
    await page.goto("chrome://sandbox", { timeout: 5000 });
    await page.getByText("You are adequately sandboxed.", { exact: true }).waitFor({ timeout: 5000 });
  }
  console.log(`CI_BROWSER_OK launcher=${launcher} sandbox=enabled launch_ms=${launchElapsedMs}`);
} catch (error) {
  const message = error instanceof Error ? error.message : "";
  const category = failureCategories.find(([pattern]) => pattern.test(message))?.[1] ?? "launch-or-render";
  // Read only Playwright's structured process markers, never raw browser logs.
  const started = /^\s*<launched> pid=\d+\s*$/mu.test(message);
  const exit = /^\s*\[pid=\d+\] <process did exit: exitCode=(null|-?\d{1,10}), signal=(null|SIG[A-Z0-9]{1,12})>\s*$/mu.exec(message);
  const elapsed = launchElapsedMs ?? (launchStarted === undefined ? "unknown" : Math.round(performance.now() - launchStarted));
  console.error(`CI_BROWSER_FAILED launcher=${launcher} stage=${stage} category=${category} launch_ms=${elapsed} launch_timeout_ms=${launchTimeoutMs} spawn_observed=${started || Boolean(exit)} exit_code=${exit?.[1] ?? "unknown"} signal=${exit?.[2] ?? "unknown"}`);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => { process.exitCode = 1; });
}
