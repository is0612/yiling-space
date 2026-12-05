import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { currentUserSid, windowsSystemTool } from "./desktop-pg-tools.mjs";

/**
 * System tool resolution against isolated fake Windows roots.
 *
 * The real C:\Windows\System32 is never modified. Each fixture supplies its own SystemRoot/windir,
 * and SystemDrive is removed, so no fallback root can rescue a case that must be refused.
 * ACL switches, the grant itself and the pipe lock are out of scope here.
 */

if (process.platform !== "win32") {
  console.log("[平台跳过] System32 tool resolution and reparse-point checks require Windows.");
  process.exit(0);
}

const realRoot = fs.realpathSync(process.env.SystemRoot || process.env.windir || "C:\\Windows");
const realSystem32 = path.join(realRoot, "System32");
const realWhoami = path.join(realSystem32, "whoami.exe");
assert(fs.statSync(realWhoami).isFile(), "The real System32 must provide whoami.exe for these fixtures.");

const ENV_KEYS = ["SystemRoot", "windir", "SystemDrive"];
function withEnv(overrides, run) {
  const saved = new Map(ENV_KEYS.map(key => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      const value = overrides[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
const isolated = root => ({ SystemRoot: root, windir: root, SystemDrive: undefined });

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "yiling-systemtool-test-"));
const elsewhere = path.join(root, "elsewhere");
fs.mkdirSync(elsewhere);
for (const name of ["whoami.exe", "icacls.exe"]) fs.copyFileSync(path.join(realSystem32, name), path.join(elsewhere, name));

let symlinkCase = "ran";
try {
  // 1. Real System32: resolves to the genuine directory and yields the current account SID.
  withEnv(isolated(realRoot), () => {
    const tool = windowsSystemTool("whoami.exe");
    assert(fs.statSync(tool).isFile());
    assert.equal(path.dirname(tool).toLowerCase(), fs.realpathSync(realSystem32).toLowerCase());
    assert.match(currentUserSid(), /^S-1-5-\d+(?:-\d+)+$/u);
  });
  console.log("[pg-tools] real System32 resolves and the account SID is valid");

  // 2. System32 is a junction: the tools behind it exist, but the directory must be refused.
  const junctionRoot = path.join(root, "junction-root");
  fs.mkdirSync(junctionRoot);
  fs.symlinkSync(elsewhere, path.join(junctionRoot, "System32"), "junction");
  assert(fs.existsSync(path.join(elsewhere, "whoami.exe")), "The redirected target must exist, or the refusal proves nothing.");
  assert(fs.lstatSync(path.join(junctionRoot, "System32")).isSymbolicLink());
  withEnv(isolated(junctionRoot), () => {
    assert.throws(() => windowsSystemTool("whoami.exe"), /desktop_pg_system_tool_missing:whoami\.exe/u);
  });
  console.log("[pg-tools] junction System32 refused although the target holds the tools");

  // 3. A plain alternate installation root (for example Windows installed outside C:\Windows).
  const altRoot = path.join(root, "alt-root");
  fs.mkdirSync(path.join(altRoot, "System32"), { recursive: true });
  for (const name of ["whoami.exe", "icacls.exe"]) fs.copyFileSync(path.join(realSystem32, name), path.join(altRoot, "System32", name));
  withEnv(isolated(altRoot), () => {
    const tool = windowsSystemTool("whoami.exe");
    assert.equal(tool.toLowerCase(), fs.realpathSync(path.join(altRoot, "System32", "whoami.exe")).toLowerCase());
  });
  console.log("[pg-tools] alternate install root accepted");

  // 4. The root itself is a junction but System32 inside the target is a plain directory.
  const linkedRoot = path.join(root, "linked-root");
  fs.symlinkSync(altRoot, linkedRoot, "junction");
  assert(fs.lstatSync(linkedRoot).isSymbolicLink());
  withEnv(isolated(linkedRoot), () => {
    const tool = windowsSystemTool("whoami.exe");
    assert(tool.toLowerCase().startsWith(fs.realpathSync(path.join(altRoot, "System32")).toLowerCase() + path.sep));
  });
  console.log("[pg-tools] relocated root accepted when System32 itself is a plain directory");

  // 5. The tool file is a symlink pointing outside its System32 (needs SeCreateSymbolicLinkPrivilege).
  const linkRoot = path.join(root, "file-link-root");
  fs.mkdirSync(path.join(linkRoot, "System32"), { recursive: true });
  try {
    fs.symlinkSync(path.join(elsewhere, "whoami.exe"), path.join(linkRoot, "System32", "whoami.exe"), "file");
  } catch (error) {
    symlinkCase = `skipped (${error.code}: file symlinks need SeCreateSymbolicLinkPrivilege or Developer Mode)`;
  }
  if (symlinkCase === "ran") {
    withEnv(isolated(linkRoot), () => {
      assert.throws(() => windowsSystemTool("whoami.exe"), /desktop_pg_system_tool_missing:whoami\.exe/u);
    });
    console.log("[pg-tools] file-level symlink refused");
  } else {
    console.log("[pg-tools] file-level symlink " + symlinkCase);
  }

  // 6. Known limitation: a hardlink keeps a genuine path inside System32 and is accepted.
  // Path checks cannot see it; closing this needs file identity or signing, which is out of scope.
  const hardRoot = path.join(root, "hard-link-root");
  fs.mkdirSync(path.join(hardRoot, "System32"), { recursive: true });
  fs.linkSync(path.join(elsewhere, "whoami.exe"), path.join(hardRoot, "System32", "whoami.exe"));
  assert(!fs.lstatSync(path.join(hardRoot, "System32", "whoami.exe")).isSymbolicLink());
  withEnv(isolated(hardRoot), () => {
    const tool = windowsSystemTool("whoami.exe");
    assert(tool.toLowerCase().startsWith(fs.realpathSync(path.join(hardRoot, "System32")).toLowerCase() + path.sep),
      "hardlinks inside a plain System32 are accepted today; this documents the known limitation");
  });
  console.log("[pg-tools] hardlink accepted as documented limitation (no path-based defence)");

  console.log(`System tool resolution passed: real System32, junction System32 refused, alternate root, relocated root, file symlink ${symlinkCase === "ran" ? "refused" : symlinkCase}, hardlink accepted as a known limitation.`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
  assert(!fs.existsSync(root));
}
