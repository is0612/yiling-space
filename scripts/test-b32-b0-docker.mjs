import assert from "node:assert/strict";
import { assertVersion } from "./b3-2-isolated/disposable.mjs";
import { NegativeCaseStopped } from "./b3-2-isolated/test-b0.mjs";
import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";

try {
  for (const bad of ["16.16\n160015", "16.15\n160016", "16.15-beta\n160015", "16.15"]) {
    assert.throws(() => assertVersion(bad), /Expected PostgreSQL/u);
  }
  console.log("B0 version mismatch controls: 4 rejected");
  await assert.rejects(runCase({ negative: true }), NegativeCaseStopped);
  await runCase({});
  console.log("B0: PostgreSQL 16.15 bootstrap and cleanup verified");
} catch {
  // Never forward assertions, PostgreSQL errors, URLs or child process buffers.
  console.error("B0 failed. See the first failed step and cleanup evidence above.");
  process.exitCode = 1;
}
