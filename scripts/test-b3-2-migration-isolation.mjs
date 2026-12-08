import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTestPlan } from "./test-plan.mjs";
import { isolatedSuites } from "./test-isolation-map.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFile(path.join(ROOT, relative), "utf8");
const packageJson = JSON.parse(await read("package.json"));
const workflowDir = path.join(ROOT, ".github", "workflows");

function includes(source, fragment, label) {
  assert(source.includes(fragment), `${label}: missing required contract: ${fragment}`);
}
function excludes(source, fragment, label) {
  assert(!source.includes(fragment), `${label}: forbidden isolated reference: ${fragment}`);
}

// This is a source-only guard: it must never read env files, open sockets, or invoke Prisma.
const config = await read("prisma.config.ts");
includes(config, 'schema: "prisma/schema.prisma"', "default Prisma config");
includes(config, 'path: "prisma/migrations"', "default Prisma config");
includes(config, 'url: env("DATABASE_URL")', "default Prisma config");

assert.equal(packageJson.scripts["db:migrate:deploy"], "prisma migrate deploy");
assert.equal(packageJson.scripts["db:migrate:dev"], "prisma migrate dev");
assert.equal(packageJson.scripts["test:b3-2-migration-isolation"], "node scripts/test-b3-2-migration-isolation.mjs");

const plan = buildTestPlan(packageJson.scripts, isolatedSuites, { only: /^test:b3-2-migration-isolation$/u });
assert(plan.tasks.some(task => task.file === "scripts/test-b3-2-migration-isolation.mjs"),
  "test:all must discover the B3-2 migration isolation guard");

const productionEntrypoints = [
  ["scripts/launch-prod.mjs", await read("scripts/launch-prod.mjs")],
  ["scripts/desktop-supervisor.mjs", await read("scripts/desktop-supervisor.mjs")],
  ["scripts/desktop-pg-migrations.mjs", await read("scripts/desktop-pg-migrations.mjs")],
  ["scripts/setup.ts", await read("scripts/setup.ts")],
];
for (const [label, source] of productionEntrypoints) {
  excludes(source, "b3-2-isolated", label);
  excludes(source, "YILING_B3_2_ISOLATED_DATABASE_URL", label);
}
includes(productionEntrypoints[0][1], '"migrate", "deploy"', "Docker production migration");
includes(productionEntrypoints[2][1], 'path.join(root, "prisma", "migrations")', "desktop production migration");
includes(productionEntrypoints[2][1], 'path.join(root, "prisma", "schema.prisma")', "desktop production schema");
includes(productionEntrypoints[3][1], "npx prisma migrate deploy", "development setup migration");

const workflowFiles = (await fs.readdir(workflowDir)).filter(file => /\.(?:yml|yaml)$/iu.test(file));
assert(workflowFiles.length > 0, "expected CI workflow files");
for (const file of workflowFiles) {
  const source = await fs.readFile(path.join(workflowDir, file), "utf8");
  excludes(source, "b3-2-isolated", `CI workflow ${file}`);
  excludes(source, "YILING_B3_2_ISOLATED_DATABASE_URL", `CI workflow ${file}`);
}
const workflow = await read(".github/workflows/phase-0-validation.yml");
includes(workflow, "yarn run test:b3-2-migration-isolation", "CI isolation guard step");
assert.equal((workflow.match(/- "Dockerfile"/gu) ?? []).length, 2,
  "Dockerfile changes must trigger both pull-request and main-push validation");

const migrationsRoot = path.join(ROOT, "prisma", "migrations");
for (const entry of await fs.readdir(migrationsRoot, { withFileTypes: true })) {
  if (entry.isDirectory()) {
    assert(!/b3[-_]2/iu.test(entry.name), `B3-2 migration found in production directory: ${entry.name}`);
  }
}

// Production artifacts may contain only the production schema/history and must omit
// the B3-2-only runner even after those isolated directories are created.
const dockerfile = await read("Dockerfile");
includes(dockerfile, "COPY --from=build /app/prisma/schema.prisma ./prisma/schema.prisma", "Docker production payload");
includes(dockerfile, "COPY --from=build /app/prisma/migrations ./prisma/migrations", "Docker production payload");
excludes(dockerfile, "COPY --from=build /app/prisma ./prisma", "Docker production payload");
includes(dockerfile, "RUN rm -rf /app/scripts/b3-2-isolated", "Docker production payload");

const desktopPack = await read("scripts/desktop-pack.mjs");
includes(desktopPack, 'fs.cpSync(path.join(ROOT, "prisma", "schema.prisma"), path.join(app, "prisma", "schema.prisma"))',
  "desktop production payload");
includes(desktopPack, 'fs.cpSync(path.join(ROOT, "prisma", "migrations"), path.join(app, "prisma", "migrations"), { recursive: true })',
  "desktop production payload");
includes(desktopPack, 'relative[0] !== "b3-2-isolated"', "desktop production scripts filter");
assert(!/const items = \[[^\]]*["']prisma["']/su.test(desktopPack),
  "desktop pack must not copy the entire prisma directory");

console.log("B3-2 migration isolation guard passed: default Prisma paths, production/setup/desktop/CI entrypoints, test discovery, migration directory and production payload exclusions. No database or gateway used.");
