import { runCase } from "./b3-2-isolated/bootstrap-docker.mjs";
import { cases, testPermissions } from "./b3-2-isolated/test-w-permissions.mjs";

try {
  for (const variant of cases) {
    await runCase({ run: variant.run, experiment: ctx => testPermissions(ctx, variant) });
  }
  console.log("W permissions: both tables and four isolated revocation controls passed.");
} catch {
  console.error("W permission experiment stopped. See first failed step and cleanup evidence.");
  process.exitCode = 1;
}
