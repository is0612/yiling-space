#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMP_ROOT = mkdtempSync(join(tmpdir(), "yiling-privacy-scanner-"));
const scannerPath = join(TEMP_ROOT, "scripts", "check-privacy.mjs");

function write(relativePath, content) {
  const target = join(TEMP_ROOT, relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
}

function stage(...paths) {
  execFileSync("git", ["add", "--", ...paths], { cwd: TEMP_ROOT, stdio: "pipe" });
}

function scan() {
  return spawnSync(process.execPath, [scannerPath], {
    cwd: TEMP_ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
}

try {
  execFileSync("git", ["init", "-q"], { cwd: TEMP_ROOT, stdio: "pipe" });
  mkdirSync(join(TEMP_ROOT, "scripts"), { recursive: true });
  copyFileSync(join(ROOT, "scripts", "check-privacy.mjs"), scannerPath);
  copyFileSync(
    join(ROOT, "scripts", "privacy-allowlist.txt"),
    join(TEMP_ROOT, "scripts", "privacy-allowlist.txt"),
  );

  write("docs/technical-constants.md", [
    "# PostgreSQL technical constants",
    "SQLSTATE: 00000, 22012, 22023, 23502, 23503, 23505, 23514, 42501, 42601, 42703, 57014",
    "PostgreSQL version: 160015",
    "Integer boundary: 2147483647",
    "Catalog limits: 65536, 65537, 262144, 262145, 134217728",
  ].join("\n"));
  write("docs/placeholder.md", "示例账号：123456789\n");

  stage(
    "scripts/check-privacy.mjs",
    "scripts/privacy-allowlist.txt",
    "docs/technical-constants.md",
    "docs/placeholder.md",
  );

  let result = scan();
  assert.equal(result.status, 0, `已登记的公开技术常量应通过：\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /个文件通过/u);

  write("docs/unlisted-number.md", "未登记的号码必须继续失败：54321、987654321\n");
  stage("docs/unlisted-number.md");
  result = scan();
  assert.equal(result.status, 1, `未登记的数字必须失败：\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /疑似真实号码/u);
  assert.ok(!result.stderr.includes("54321"), "扫描器不得在日志中回显原始五位数字");
  assert.ok(!result.stderr.includes("987654321"), "扫描器不得在日志中回显原始九位数字");

  write("docs/unlisted-number.md", "本行不含数字。\n");
  stage("docs/unlisted-number.md");

  write(".data/privacy-denylist.txt", "PRIVACY_TEST_DENYLIST_SENTINEL\n");
  write("docs/denylist-regression.md", "昵称黑名单必须继续生效：PRIVACY_TEST_DENYLIST_SENTINEL\n");
  stage("docs/denylist-regression.md");
  result = scan();
  assert.equal(result.status, 1, `昵称黑名单必须继续失败：\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /命中黑名单词/u);

  console.log("test:privacy-scanner —— 技术常量白名单、未登记数字拦截、昵称黑名单拦截均通过");
} finally {
  rmSync(TEMP_ROOT, { recursive: true, force: true });
}
