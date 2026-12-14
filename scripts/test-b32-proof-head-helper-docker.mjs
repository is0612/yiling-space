import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";
import { testProof, variants } from "./b3-2-isolated/test-proof-head-helper.mjs";

try {
  for (const variant of variants) {
    for (const trace of [false, true]) {
      const run = variant + (trace ? "-events" : "-plain");
      await runCase({ run, experiment: ctx => testProof(ctx, variant, trace) });
    }
  }
  console.log("A5: proof-head locking and isolated helper controls passed.");
} catch {
  console.error("A5 stopped. See first failed step and destruction evidence.");
  process.exitCode = 1;
}
