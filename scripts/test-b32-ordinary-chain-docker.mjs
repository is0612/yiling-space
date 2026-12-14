import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";
import { scenarios, testOrdinary } from "./b3-2-isolated/test-ordinary-chain.mjs";

let failed = false;
for (const scenario of Object.keys(scenarios)) {
  for (const trace of [false,true]) {
    const run = scenario + (trace ? "-events" : "-plain");
    try {
      await runCase({ run, experiment: ctx => testOrdinary(ctx,scenario,trace) });
    } catch {
      // Never reuse a failed instance, or print PostgreSQL diagnostics and parameters.
      console.error("ORDINARY failed:",run);
      failed = true;
    }
  }
}
if (failed) process.exitCode = 1;
else console.log("ORDINARY: two INSERTs committed and three commit rejections verified in both builds.");
