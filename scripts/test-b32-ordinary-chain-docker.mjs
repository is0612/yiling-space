import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";
import { buildReference, scenarios, testOrdinary } from "./b3-2-isolated/test-ordinary-chain.mjs";

async function getReference() {
  let expectedCatalog;
  await runCase({ run: "reference", experiment: async ctx => { expectedCatalog = await buildReference(ctx); } });
  return expectedCatalog;
}

const expectedCatalog = await getReference().catch(() => {
  console.error("ORDINARY catalog reference failed. See first failed step and destruction evidence.");
  process.exitCode = 1;
});

let failed = false;
for (const scenario of expectedCatalog && !process.exitCode ? Object.keys(scenarios) : []) {
  for (const trace of [false,true]) {
    const run = scenario + (trace ? "-events" : "-plain");
    try {
      await runCase({ run, experiment: ctx => testOrdinary(ctx,scenario,trace,expectedCatalog) });
    } catch {
      // Never reuse a failed instance, or print PostgreSQL diagnostics and parameters.
      console.error("ORDINARY failed:",run);
      failed = true;
    }
  }
}
if (failed || !expectedCatalog || process.exitCode) process.exitCode = 1;
else console.log("ORDINARY: two INSERTs committed and three commit rejections verified in both builds.");
