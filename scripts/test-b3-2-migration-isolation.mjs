import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import ts from "typescript";
import { buildTestPlan } from "./test-plan.mjs";
import { isolatedSuites } from "./test-isolation-map.mjs";
import { assertProductionPayload, createSourceTextDecoder, decodeJsonReferenceEscapes, includeProductionScript } from "./verify-production-payload.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFile(path.join(ROOT, relative), "utf8");
const guard = "scripts/test-b3-2-migration-isolation.mjs";
const readerFiles = [
  "scripts/b3-2-isolated/a6-observer.mjs",
  "scripts/b3-2-isolated/a6-templates.mjs",
  "scripts/b3-2-isolated/a6-reader-source.mjs",
  "scripts/b3-2-isolated/test-a6-reader.mjs",
  "scripts/test-b32-savepoint-docker.mjs",
];
const snapshotFiles = [
  "scripts/b3-2-isolated/a6-snapshot-adapter.mjs",
  "scripts/b3-2-isolated/a6-snapshot-codec.mjs",
  "scripts/b3-2-isolated/test-a6-snapshot-codec.mjs",
  "scripts/b3-2-isolated/a6-jsonb-semantic.mjs",
  "scripts/b3-2-isolated/a6-jsonb-golden-templates.mjs",
  "scripts/b3-2-isolated/test-a6-jsonb-semantic.mjs",
  "scripts/b3-2-isolated/test-a6-jsonb-golden.mjs",
  "scripts/b3-2-isolated/a6-multiset.mjs",
  "scripts/b3-2-isolated/test-a6-multiset.mjs",
  "scripts/test-b32-5b3-docker.mjs",
];
const isolatedFiles = new Set([
  ...readerFiles, ...snapshotFiles,
  "scripts/b3-2-isolated/b5-templates.mjs",
  "scripts/b3-2-isolated/b5-observer.mjs",
  "scripts/b3-2-isolated/b5-source.mjs",
  "scripts/test-b32-5b4-docker.mjs",
  "scripts/b3-2-isolated/b5-scenarios.mjs",
  "scripts/b3-2-isolated/b5-evidence.mjs",
  "prisma/b3-2-isolated/prisma.config.ts", "prisma/b3-2-isolated/schema.prisma",
  "scripts/test-n5-disposable-docker.mjs", "scripts/test-b32-5b-runtime.mjs", "scripts/b3-2-isolated/disposable.mjs", "scripts/b3-2-isolated/test-disposable.mjs", "scripts/b3-2-isolated/run.mjs", "scripts/b3-2-isolated/target.mjs", "scripts/b3-2-isolated/test-runner.mjs",
  "scripts/b3-2-isolated/foundation-constraints-test.mjs", "scripts/b3-2-isolated/postgres-behavior-test.mjs",
  "scripts/b3-2-isolated/migration-source.mjs", "scripts/b3-2-isolated/migration-cases.mjs",
  "scripts/test-b32-b0-docker.mjs", "scripts/b3-2-isolated/test-b0.mjs",
  "scripts/b3-2-isolated/bootstrap-docker.mjs", "scripts/b3-2-isolated/test-w-permissions.mjs",
  "scripts/test-b32-w-permissions-docker.mjs",
  "scripts/test-b32-proof-head-helper-docker.mjs", "scripts/b3-2-isolated/test-proof-head-helper.mjs",
  "scripts/b3-2-isolated/proof-probe-source.mjs",
  "scripts/b3-2-isolated/ordinary-chain-source.mjs", "scripts/b3-2-isolated/test-ordinary-chain.mjs",
  "scripts/test-b32-ordinary-chain-docker.mjs",
  "scripts/b3-2-isolated/test-ordinary-update-delete.mjs", "scripts/test-b32-ordinary-update-delete-docker.mjs",
  "scripts/test-b32-foundation-docker.mjs", "scripts/b3-2-isolated/paths.mjs", "scripts/b3-2-isolated/migrate.mjs", "scripts/b3-2-isolated/test-foundation.mjs",
]);
const artifactVerifier = "scripts/verify-production-payload.mjs";
const desktopPack = "scripts/desktop-pack.mjs";
const isolatedReference = /b3[-_]2[-_]isolated|yiling_b3_2_|\bb3_2_isolation_fixture\b|\bb3isolationfixture\b|\breadisolatedtarget\b/iu;

function includes(source, fragment, label) {
  assert(source.includes(fragment), `${label}: missing required contract: ${fragment}`);
}
function rejectIsolatedReference(source, label) {
  assert(!isolatedReference.test(source.replaceAll("\\", "/")), `${label}: isolated artifact reference`);
}

// Parse the active export and interpolated property shapes without loading dotenv, Prisma or env files.
function parse(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, `${file}: syntax errors`);
  return tree;
}
function properties(node, expected, label) {
  assert(node && ts.isObjectLiteralExpression(node), `${label}: expected literal object`);
  const result = new Map();
  for (const property of node.properties) {
    assert(ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)),
      `${label}: only direct named property assignments are allowed`);
    assert(!result.has(property.name.text), `${label}: duplicate property ${property.name.text}`);
    result.set(property.name.text, property.initializer);
  }
  assert.deepEqual([...result.keys()].sort(), [...expected].sort(), `${label}: unexpected fields`);
  return result;
}
function literal(node, value, label) {
  assert(node && ts.isStringLiteralLike(node) && node.text === value, `${label}: expected ${value}`);
}
function exactCall(node, name, count, label) {
  assert(node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
    && !node.questionDotToken && node.arguments.length === count, `${label}: expected ${name}`);
  return node.arguments;
}
function validateDefaultConfig(source) {
  const tree = parse("prisma.config.ts", source);
  assert.equal(tree.statements.length, 3, "default Prisma config must only import its dependencies and export its config");
  const [dotenv, imports, config] = tree.statements;
  assert(ts.isImportDeclaration(dotenv) && !dotenv.importClause, "expected dotenv side-effect import");
  literal(dotenv.moduleSpecifier, "dotenv/config", "default dotenv import");
  assert(ts.isImportDeclaration(imports) && imports.importClause && !imports.importClause.name, "expected named Prisma imports");
  literal(imports.moduleSpecifier, "prisma/config", "default Prisma imports");
  const bindings = imports.importClause.namedBindings;
  assert(bindings && ts.isNamedImports(bindings) && !imports.importClause.isTypeOnly && bindings.elements.every(item => !item.propertyName && !item.isTypeOnly));
  assert.deepEqual(bindings.elements.map(item => item.name.text).sort(), ["defineConfig", "env"]);
  assert(ts.isExportAssignment(config) && !config.isExportEquals, "expected default config export");
  const [argument] = exactCall(config.expression, "defineConfig", 1, "default Prisma config");
  const fields = properties(argument, ["schema", "migrations", "datasource"], "default Prisma config");
  literal(fields.get("schema"), "prisma/schema.prisma", "default schema");
  literal(properties(fields.get("migrations"), ["path"], "default migrations").get("path"), "prisma/migrations", "default migrations path");
  const [url] = exactCall(properties(fields.get("datasource"), ["url"], "default datasource").get("url"), "env", 1, "default datasource URL");
  literal(url, "DATABASE_URL", "default datasource environment key");
}

const config = await read("prisma.config.ts");
validateDefaultConfig(config);
for (const mutation of [
  config.replace('schema: "prisma/schema.prisma"', 'schema: "other/schema.prisma" /* schema: "prisma/schema.prisma" */'),
  config.replace('path: "prisma/migrations",', 'path: "prisma/migrations", ...other,'),
  config.replace('env("DATABASE_URL")', 'env("OTHER_URL")'),
]) assert.throws(() => validateDefaultConfig(mutation));

const { scripts } = JSON.parse(await read("package.json"));
assert.equal(scripts["db:migrate:deploy"], "prisma migrate deploy");
assert.equal(scripts["db:migrate:dev"], "prisma migrate dev");
assert.equal(scripts["test:b3-2-migration-isolation"], `node ${guard}`);
const n5Script = "check:n5-disposable-docker";
const n5Command = "node scripts/test-n5-disposable-docker.mjs";
assert.equal(scripts["check:b32-foundation-docker"], "node scripts/test-b32-foundation-docker.mjs");
assert.equal(scripts["check:b32-b0-docker"], "node scripts/test-b32-b0-docker.mjs");
assert.equal(scripts["check:b32-w-permissions-docker"], "node scripts/test-b32-w-permissions-docker.mjs");
assert.equal(scripts["check:b32-proof-head-helper-docker"], "node scripts/test-b32-proof-head-helper-docker.mjs");
assert.equal(scripts["check:b32-ordinary-chain-docker"], "node scripts/test-b32-ordinary-chain-docker.mjs");
assert.equal(scripts["check:b32-ordinary-update-delete-docker"], "node scripts/test-b32-ordinary-update-delete-docker.mjs");
assert.equal(scripts["check:b32-5b-runtime"], "node scripts/test-b32-5b-runtime.mjs");
function validateReaderCommand(commands) {
  assert.equal(commands["check:b32-savepoint-docker"], "node scripts/test-b32-savepoint-docker.mjs");
  assert.equal(commands["check:b32-5b3-docker"], "node scripts/test-b32-5b3-docker.mjs --full");
  assert.equal(commands["check:b32-5b4-docker"], "node scripts/test-b32-5b4-docker.mjs");
  for (const hook of ["pre", "post"]) {
    assert(!Object.hasOwn(commands, hook + "check:b32-5b3-docker"));
    assert(!Object.hasOwn(commands, hook + "check:b32-5b4-docker"));
  }
}
validateReaderCommand(scripts);
for (const value of [undefined, "echo skipped", "node scripts/test-b32-5b3-docker.mjs --milestone-2"]) {
  assert.throws(() => validateReaderCommand({ ...scripts, "check:b32-5b3-docker": value }), assert.AssertionError);
}
for (const value of [undefined, "echo skipped", "node scripts/test-b32-5b4-docker.mjs --milestone-3",
  "node scripts/test-b32-5b4-docker.mjs --milestone-2", "node scripts/test-b32-5b4-docker.mjs --full",
  "node scripts/test-b32-5b4-docker.mjs --unknown"]) {
  assert.throws(() => validateReaderCommand({ ...scripts, "check:b32-5b4-docker": value }), assert.AssertionError);
}
for (const hook of ["pre", "post"]) {
  assert.throws(() => validateReaderCommand({ ...scripts, [hook + "check:b32-5b4-docker"]: "echo skipped" }), assert.AssertionError);
}
assert.throws(() => validateReaderCommand({}), assert.AssertionError);
assert.throws(() => validateReaderCommand({ "check:b32-savepoint-docker": "echo skipped" }), assert.AssertionError);
// Import verifies all four Git blobs without opening Docker or any database connection.
const { chainSql } = await import("./b3-2-isolated/ordinary-chain-source.mjs");
const ordinarySql = trace => chainSql("b32_ordinary_0123456789abcdef", "b3_2_table_owner", "b3_2_writer", trace);
for (const trace of [false, true, "5A"]) {
  const sql = ordinarySql(trace);
  assert.equal(sql.includes("RAISE NOTICE 'ordinary|"), Boolean(trace));
  assert.equal(sql.includes("ordinary|targetLock|"), trace === "5A");
  if (trace) assert(sql.replace(/RAISE NOTICE 'ordinary\|[^;]+;\n/gu, "") === ordinarySql(false),
    "ORDINARY instrumentation may only add fixed NOTICE statements");
  assert(!/\bpublic\./iu.test(sql));
  assert.equal(sql.match(/CREATE CONSTRAINT TRIGGER b32_proof_commit_gate/gu)?.length, 1);
}
const pinnedImage = "postgres:16.15-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139";
const m4NodeImage = "node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb";
const m4PageImage = "alpine@sha256:be2656061b536c1883c4034790e21d0a09c5aaaf51968b89368a3c0371ea2c9a";
const expectedN5Steps = [
  { uses: "actions/checkout@v4" },
  { uses: "actions/setup-node@v4", with: { "node-version": "22.23.5", cache: "yarn" } },
  { run: "yarn install --frozen-lockfile --ignore-scripts" },
  { run: "yarn nuxt prepare" },
  { run: "yarn check:b32-5b-runtime" },
  { run: `docker pull ${pinnedImage}` },
  { run: `yarn ${n5Script}` },
  { run: "yarn check:b32-foundation-docker" },
  { run: "yarn check:b32-b0-docker" },
  { run: "yarn check:b32-w-permissions-docker" },
  { run: "yarn check:b32-proof-head-helper-docker" },
  { run: "yarn check:b32-ordinary-chain-docker" },
  { run: "yarn check:b32-ordinary-update-delete-docker" },
  { run: "yarn check:b32-savepoint-docker" },
  { run: "yarn check:b32-5b3-docker" },
];
includes(await read("scripts/b3-2-isolated/disposable.mjs"), `export const imageTag = "${pinnedImage}";`, "pinned PostgreSQL");
assert.equal(scripts[n5Script], n5Command);
for (const [name, command] of Object.entries(scripts)) rejectIsolatedReference(command, `package script ${name}`);
const plan = buildTestPlan(scripts, isolatedSuites, { only: /^test:b3-2-migration-isolation$/u });
assert.deepEqual(plan.tasks.map(task => task.file), [guard], "B3-2 shared test plan must contain only the source guard");
const sharedFiles = new Set(buildTestPlan(scripts, isolatedSuites).coverage);
for (const file of isolatedFiles) {
  assert(!sharedFiles.has(file), `${file}: isolated code entered test:all`);
  if (file.startsWith("scripts/")) {
    assert(!includeProductionScript(path.join(ROOT, "scripts"), path.join(ROOT, file)),
      `${file}: isolated code entered desktop production scripts`);
  }
}
for (const [suite, files] of Object.entries(isolatedSuites)) {
  rejectIsolatedReference([suite, ...files].join(" "), "shared test isolation map");
}

const isolatedMigrationRoot = "prisma/b3-2-isolated/migrations";
const migrationMarker = "B3-2-ISOLATED-MIGRATION";
const isolatedAssetRoots = new Set(["prisma/b3-2-isolated", "scripts/b3-2-isolated"]);
const migrationFolder = /^\d{14}_[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const sourceExtension = /\.(?:[cm]?[jt]sx?|vue|html?|css|scss|less|svg|jsonc?|ya?ml|sql|prisma|toml|ini|cfg|conf|config|properties|xml|txt|map|ps1|psm1|bat|cmd|sh|bash|zsh|fish|py|rb|lua|go)$/iu;

async function scanSources(root, sourceRoots) {
  const scanned = new Set();
  async function walk(relative, item) {
    assert(!item.isSymbolicLink(), `${relative}: unreviewed source symlink or junction`);
    const migrationEntry = relative.startsWith(`${isolatedMigrationRoot}/`)
      ? relative.slice(isolatedMigrationRoot.length + 1).split("/") : null;
    if (item.isDirectory()) {
      if (migrationEntry) {
        assert(migrationEntry.length === 1 && migrationFolder.test(migrationEntry[0]), `${relative}: invalid isolated migration directory`);
      } else if (relative !== isolatedMigrationRoot && !isolatedAssetRoots.has(relative)) {
        rejectIsolatedReference(relative, relative);
      }
      const children = await fs.readdir(path.join(root, relative), { withFileTypes: true });
      if (migrationEntry) {
        assert.deepEqual(children.map(child => child.name), ["migration.sql"], `${relative}: invalid isolated migration directory contents`);
      }
      for (const child of children) {
        const skipGenerated = !relative.startsWith("prisma") && !relative.startsWith("tools")
          && /^(?:node_modules|\.nuxt|\.output|\.cache|\.data|dist)$/u.test(child.name);
        if (!skipGenerated || !child.isDirectory()) await walk(`${relative}/${child.name}`, child);
      }
      return;
    }
    if (migrationEntry) {
      const [folder, filename] = migrationEntry;
      const marker = folder === "migration_lock.toml" && migrationEntry.length === 1 ? `# ${migrationMarker}`
        : migrationEntry.length === 2 && migrationFolder.test(folder) && filename === "migration.sql" ? `-- ${migrationMarker}` : null;
      assert(marker && item.isFile(), `${relative}: invalid isolated migration file`);
      const content = await fs.readFile(path.join(root, relative), "utf8");
      assert.equal(content.split(/\r?\n/u, 1)[0], marker, `${relative}: missing isolated migration marker on first line`);
      return;
    }
    if (isolatedFiles.has(relative)) {
      assert(item.isFile(), `${relative}: expected regular file`);
      scanned.add(relative);
      return;
    }
    if (relative === guard || relative === artifactVerifier) return;
    rejectIsolatedReference(relative, relative);
    if (relative.startsWith("prisma/migrations/")) {
      assert(item.isFile(), `${relative}: production migrations must be regular files`);
      assert(!/b3[-_]2/iu.test(relative), `${relative}: B3-2 migration found in production history`);
    }
    const tool = relative.startsWith("tools/");
    const envExample = /(?:^|\/)\.env\.example$/iu.test(relative);
    assert(!tool || envExample || !/(?:^|\/)\.env(?:\.|$)/iu.test(relative), `${relative}: private tool environment file must not be scanned as source`);
    const toolWithoutExtension = tool && path.posix.extname(relative) === "";
    if (item.isFile() && (sourceExtension.test(relative) || toolWithoutExtension || (tool && envExample))) {
      const bytes = await fs.readFile(path.join(root, relative));
      const contents = createSourceTextDecoder(bytes).decode(bytes);
      assert(!contents.includes("\0"), `${relative}: NUL in source text`);
      const checked = relative === "scripts/test-test-plan.mjs"
        ? contents.replace('file.startsWith("scripts/b3-2-isolated/")', 'file.startsWith("fixture-only/")') : contents;
      rejectIsolatedReference(/\.(?:jsonc?|map)$/iu.test(relative) ? decodeJsonReferenceEscapes(checked) : checked, relative);
    }
  }
  for (const item of await fs.readdir(root, { withFileTypes: true })) {
    assert(!sourceRoots.includes(item.name.toLowerCase()) || sourceRoots.includes(item.name),
      `${item.name}: noncanonical source root casing`);
  }
  for (const relative of sourceRoots) {
    const item = await fs.lstat(path.join(root, relative)).catch(error => {
      if (relative === "tools" && error.code === "ENOENT") return null;
      throw error;
    });
    if (item) await walk(relative, item);
  }
  return scanned;
}
for (const item of await fs.readdir(ROOT, { withFileTypes: true })) {
  if (item.isFile() && sourceExtension.test(item.name)) {
    const source = await read(item.name);
    rejectIsolatedReference(source, item.name);
  }
}
const scanned = await scanSources(ROOT, [".github", "server", "shared", "app", "public", "desktop", "scripts", "prisma", "src", "tools"]);
function validatePaths(files) {
  assert.deepEqual(files, isolatedFiles, "B3-2 isolated files must remain at their canonical paths");
}
for (const file of [...readerFiles, ...snapshotFiles]) {
  const missing = new Set(isolatedFiles);
  assert(missing.delete(file));
  assert.throws(() => validatePaths(missing), /canonical paths/u);
  missing.add(`scripts/moved/${path.basename(file)}`);
  assert.throws(() => validatePaths(missing), /canonical paths/u);
}
const isolatedSchema = await read("prisma/b3-2-isolated/schema.prisma");
assert.match(isolatedSchema, /\boutput\s*=\s*"\.\.\/\.\.\/\.data\/b3-2-isolated\/generated"/u,
  "isolated generated Prisma client must stay outside the production source tree");

const productionEntrypoints = [
  ["scripts/launch-prod.mjs", '"migrate", "deploy"'],
  ["scripts/desktop-pg-migrations.mjs", 'path.join(root, "prisma", "migrations")'],
  ["scripts/desktop-pg-migrations.mjs", 'path.join(root, "prisma", "schema.prisma")'],
  ["scripts/setup.ts", "npx prisma migrate deploy"],
];
for (const [file, fragment] of productionEntrypoints) includes(await read(file), fragment, file);

// Only N5 creates A6 evidence. Its exact step list ends at verification.
// Other jobs may use the existing Yarn dependency cache, never a custom path.
function validateEvidenceBoundary(jobs) {
  for (const [id, job] of Object.entries(jobs)) {
    assert(!Object.hasOwn(job, "uses"), "unreviewed reusable workflow");
    for (const step of job.steps) {
      if (!Object.hasOwn(step, "uses")) continue;
      assert(["actions/checkout@v4", "actions/setup-node@v4"].includes(step.uses), "unreviewed publishing or cache action");
      if (step.uses === "actions/setup-node@v4") {
        assert.deepEqual(step.with, { "node-version": step.with["node-version"], cache: "yarn" });
      } else assert(!Object.hasOwn(step, "with"));
    }
    if (id === "n5-disposable-docker") continue;
    // Exempt only the browser sandbox's fixed mktemp expression, not its entire step.
    const text = JSON.stringify(job, (_, value) => typeof value === "string"
      ? value.replace('chrome_home=$(mktemp -d "$RUNNER_TEMP/yiling-chrome.XXXXXX")', "") : value);
    assert(!/runner\W*_*\W*temp|b32-a6-evidence|b32-(?:savepoint|5b3)-docker|(?:^|[^\w])(?:O|M|F2)\.json\b|GITHUB_STEP_SUMMARY|ACTIONS_(?:CACHE|RESULTS|RUNTIME)_URL/iu.test(text),
      `A6 evidence must stay private to the N5 runner: ${id}`);
    assert(!/\*\*|\*\.json|\bgh\s+(?:release|api)\b|\b(?:curl|wget)\b[^"\n]*\s(?:-T|--upload-file|--post-file)\b|\b(?:cp|mv|rsync|Copy-Item)\b[^\n]*\bpublic[\\/]/u.test(text),
      `unreviewed bulk export in ${id}`);
  }
}

function validateWorkflow(source) {
  const workflow = load(source);
  const docker = workflow?.jobs?.["docker-payload"];
  assert(docker, "missing docker-payload job");
  assert(!Object.hasOwn(workflow, "defaults") && !Object.hasOwn(workflow, "env"),
    "workflow-wide shell, directory or environment overrides must not affect the Docker job");
  assert(Object.keys(docker).every(key => ["name", "runs-on", "steps"].includes(key)),
    "docker-payload job must not be conditional, optional or dependent on another job");
  assert.equal(docker["runs-on"], "ubuntu-latest");
  assert(Array.isArray(docker.steps), "expected Docker checkout, build and final verification steps");
  const [checkout, build, verify] = docker.steps;
  assert.equal(docker.steps.length, 3, "expected Docker checkout, build and final verification steps");
  assert.equal(checkout.uses, "actions/checkout@v4");
  assert.equal(build.run, "docker build --target runtime -t yiling-space:ci-payload .");
  assert.equal(verify.run, "docker run --rm --network none --entrypoint node yiling-space:ci-payload scripts/verify-production-payload.mjs /app");
  for (const [step, action] of [[checkout, "uses"], [build, "run"], [verify, "run"]]) {
    assert(Object.keys(step).every(key => key === "name" || key === action),
      "Docker checkout, build and final verification steps must be unconditional and fail on error");
  }
  const n5 = workflow.jobs["n5-disposable-docker"];
  assert(n5 && n5["runs-on"] === "ubuntu-latest" && Object.keys(n5).every(key => ["name", "runs-on", "steps"].includes(key)),
    "N5 Docker job must run unconditionally");
  assert.deepEqual(n5.steps, expectedN5Steps, "N5 must end with unconditional A6 verification and no evidence export");
  validateEvidenceBoundary(workflow.jobs);
  const runs = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).map(step => step.run ?? "");
  assert.equal(runs.filter(run => run === "yarn run test:all").length, 1, "CI must use a single shared test suite");
  assert(runs.every(run => !run.includes("test:b3-2-migration-isolation")), "CI must not independently run the B3-2 gate twice");
  for (const trigger of ["pull_request", "push"]) {
    const event = workflow.on?.[trigger];
    const { paths, branches } = event ?? {};
    assert(Array.isArray(paths) && paths.every(pattern => typeof pattern === "string" && !pattern.startsWith("!"))
      && !Object.hasOwn(event, "paths-ignore"), `${trigger}: validation paths cannot cancel protected inputs`);
    for (const value of ["Dockerfile", ".dockerignore", ".github/workflows/**", "scripts/**", "tools/**", "prisma/**", "shared/**", "src/**", "public/**", "package.json", "tsconfig.server.json"]) {
      assert(paths.includes(value), `${trigger}: missing validation trigger for ${value}`);
    }
    assert(!Object.hasOwn(event, "branches-ignore"), `${trigger}: validation must cover main`);
    if (trigger === "push" || branches !== undefined) {
      assert(Array.isArray(branches) && branches.includes("main")
        && branches.every(pattern => typeof pattern === "string" && !pattern.startsWith("!")), `${trigger}: validation must cover main`);
    }
    if (trigger === "pull_request" && event.types !== undefined) {
      assert(Array.isArray(event.types) && ["opened", "reopened", "synchronize"].every(type => event.types.includes(type)),
        "pull_request: validation must cover new and updated pull requests");
    }
  }
}
const workflow = await read(".github/workflows/phase-0-validation.yml");
function validateOriginalValidationWorkflow(source) {
  assert.equal(createHash("sha256").update(source.replace(/\r\n/gu, "\n")).digest("hex"),
    "9b61a97ccd8cd89dab70e8fcdaa780036b20b4b5a14b210febc8fd126fb9a858",
    "original validation workflow must remain byte-for-byte unchanged");
  validateWorkflow(source);
}
validateOriginalValidationWorkflow(workflow);
validateWorkflow(JSON.stringify(load(workflow)));
assert.throws(() => validateOriginalValidationWorkflow(`${workflow}\n# unreviewed change\n`), assert.AssertionError);

const m4HashNode = `const c=require("node:crypto"); process.stdout.write("M4-"+c.createHash("sha256").update([process.env.GITHUB_RUN_ID,process.env.GITHUB_RUN_ATTEMPT,process.env.GITHUB_SHA].join("/")).digest("hex").slice(0,32))`;
const m4Derived = `derived="$(node -e '${m4HashNode}')"`;
const m4PullRun = `docker pull ${m4NodeImage}\ndocker pull ${m4PageImage}\n`;
const m4BatchRun = [
  "set -eu",
  m4Derived,
  `printf '%s\\n' "$derived" | grep -Eq '^M4-[0-9a-f]{32}$'`,
  `printf 'B5_M4_BATCH=%s\\n' "$derived" >> "$GITHUB_ENV"`,
].join("\n") + "\n";
const m4CleanupRun = [
  "set -eu",
  m4Derived,
  `printf '%s\\n' "$derived" | grep -Eq '^M4-[0-9a-f]{32}$'`,
  'if [ -n "${B5_M4_BATCH:-}" ] && [ "$B5_M4_BATCH" != "$derived" ]; then',
  "  echo 'M4 batch label mismatch' >&2",
  "  exit 1",
  "fi",
  'batch="$derived"',
  'containers="$(docker ps --all --quiet --no-trunc --filter "label=yiling.b5.batch=$batch")" || exit 1',
  "for id in $containers; do",
  `  actual="$(docker inspect --format '{{index .Config.Labels "yiling.b5.batch"}}' "$id" 2>/dev/null)" || exit 1`,
  '  [ "$actual" = "$batch" ] || exit 1',
  '  docker rm --force --volumes "$id" >/dev/null 2>&1 || exit 1',
  "done",
  'networks="$(docker network ls --quiet --no-trunc --filter "label=yiling.b5.batch=$batch")" || exit 1',
  "for id in $networks; do",
  `  actual="$(docker network inspect --format '{{index .Labels "yiling.b5.batch"}}' "$id" 2>/dev/null)" || exit 1`,
  '  [ "$actual" = "$batch" ] || exit 1',
  '  docker network rm "$id" >/dev/null 2>&1 || exit 1',
  "done",
  'remaining_containers="$(docker ps --all --quiet --no-trunc --filter "label=yiling.b5.batch=$batch")" || exit 1',
  '[ -z "$remaining_containers" ] || exit 1',
  'remaining_networks="$(docker network ls --quiet --no-trunc --filter "label=yiling.b5.batch=$batch")" || exit 1',
  '[ -z "$remaining_networks" ] || exit 1',
  "echo 'M4 batch containers and networks absent'",
].join("\n") + "\n";
const expectedM4Steps = [
  ...expectedN5Steps,
  { name: "拉取固定摘要的 M4 镜像", "timeout-minutes": 5, run: m4PullRun },
  { name: "派生本批隔离资源标签", run: m4BatchRun },
  { name: "M4 四十个独立隔离实例与向量", "timeout-minutes": 323, run: "yarn check:b32-5b4-docker" },
  { name: "清除仅带本批标签的残留隔离资源", if: "always()", "timeout-minutes": 5, run: m4CleanupRun },
];
function validateMainWorkflow(source) {
  const parsed = load(source);
  assert.deepEqual(Object.keys(parsed ?? {}).sort(), ["jobs", "name", "on"], "M4 workflow has unexpected top-level settings");
  assert.equal(parsed.name, "B3-2 5B-4 M4 main 回归");
  assert.deepEqual(parsed.on, { push: { branches: ["main"] } }, "M4 is only authorized for main push");
  assert.deepEqual(Object.keys(parsed.jobs), ["n5-disposable-docker"], "M4 must not add another CI job");
  const job = parsed.jobs["n5-disposable-docker"];
  assert.deepEqual(Object.keys(job).sort(), ["env", "environment", "name", "runs-on", "steps", "timeout-minutes"],
    "M4 job must remain unconditional with reviewed timeout and approval binding");
  assert.equal(job.name, "B3-2 N5 一次性 PostgreSQL（M4 main）");
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.environment, "b32-5b4-main", "M4 must use the reviewed gated environment");
  assert.equal(job["timeout-minutes"], 348, "M4 job timeout differs from approved budget");
  assert.deepEqual(job.env, { B5_M4_APPROVED_SHA: "${{ vars.B5_M4_APPROVED_SHA }}" },
    "M4 job environment must contain only the approved SHA variable binding");
  assert(Array.isArray(job.steps) && job.steps.length === expectedM4Steps.length,
    "M4 must preserve the full N5 prefix and exactly one unconditional M4 runner");
  assert.deepEqual(job.steps.slice(0, expectedN5Steps.length), expectedN5Steps, "M4 changed the reviewed N5 prefix");
  assert.deepEqual(job.steps, expectedM4Steps, "M4 changed its runner, image preparation, batch label or cleanup contract");
  assert.equal(job.steps.filter(step => step.run === "yarn check:b32-5b4-docker").length, 1,
    "M4 must have exactly one argument-free runner invocation");
}
const mainWorkflow = await read(".github/workflows/b32-5b4-main.yml");
validateMainWorkflow(mainWorkflow);
validateMainWorkflow(JSON.stringify(load(mainWorkflow)));
const mainWorkflowMutations = [
  (_, workflow) => { workflow.on.pull_request = { branches: ["main"] }; },
  (_, workflow) => { workflow.on.workflow_dispatch = {}; },
  (_, workflow) => { workflow.on.push.branches.push("docs/project-blueprint"); },
  (_, workflow) => { workflow.on.push.paths = ["scripts/**"]; },
  (_, workflow) => { delete workflow.jobs["n5-disposable-docker"].environment; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].environment = "production"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].env.B5_M4_APPROVED_SHA = "${{ github.sha }}"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].env.B5_M4_BATCH = "M4-approved"; },
  (_, workflow) => { delete workflow.jobs["n5-disposable-docker"]["timeout-minutes"]; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"]["timeout-minutes"] = 349; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[15]["timeout-minutes"] = 6; },
  (_, workflow) => { delete workflow.jobs["n5-disposable-docker"].steps[15]["timeout-minutes"]; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17]["timeout-minutes"] = 324; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17]["continue-on-error"] = true; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17].if = "${{ false }}"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17].run = "yarn check:b32-5b4-docker --full"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17].run = "yarn check:b32-5b4-docker || true"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[17].run = "echo skipped"; },
  (_, workflow) => { delete workflow.jobs["n5-disposable-docker"].steps[18]; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[18].if = "${{ success() }}"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[18]["timeout-minutes"] = 6; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[18].run = workflow.jobs["n5-disposable-docker"].steps[18].run
    .replaceAll('--filter "label=yiling.b5.batch=$batch"', ""); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[18].run = workflow.jobs["n5-disposable-docker"].steps[18].run
    .replaceAll(">/dev/null", ""); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[18].run = workflow.jobs["n5-disposable-docker"].steps[18].run
    .replace('[ "$actual" = "$batch" ] || exit 1', "true"); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(15, 2, workflow.jobs["n5-disposable-docker"].steps[16], workflow.jobs["n5-disposable-docker"].steps[15]); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(7, 1); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[4].run = "echo skipped"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[1].with["node-version"] = 22; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[0].uses = "actions/checkout@v5"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-1, 0,
    { uses: "actions/upload-artifact@v4", with: { path: "**" } }); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-1, 0,
    { uses: "actions/cache@v4", with: { path: "${{ runner.temp }}", key: "all" } }); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-1, 0,
    { run: 'cp -r "$RUNNER_TEMP"/* public/' }); },
  (_, workflow) => { workflow.defaults = { run: { shell: "true {0}" } }; },
  (_, workflow) => { workflow.env = { BASH_ENV: "./fixture.sh" }; },
];
for (const mutate of mainWorkflowMutations) {
  const variant = load(mainWorkflow);
  mutate(variant.jobs["n5-disposable-docker"], variant);
  assert.throws(() => validateMainWorkflow(JSON.stringify(variant)));
}
console.log(`B3-2 M4 main workflow fixtures passed: exact main-push gate and ${mainWorkflowMutations.length} rejected mutations.`);
const workflowMutations = [
  ...[{ name: "alternate" }, { if: "${{ false }}" }, { run: "yarn check:b32-savepoint-docker" },
    { run: "yarn check:b32-5b3-docker || true" }, { shell: "true {0}" }].map(change => (_, workflow) => {
    Object.assign(workflow.jobs["n5-disposable-docker"].steps.at(-1), change);
  }),
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-4, 1); },
  (_, workflow) => {
    const steps = workflow.jobs["n5-disposable-docker"].steps;
    steps.splice(-4, 2, steps.at(-3), steps.at(-4));
  },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-3, 1); },
  (_, workflow) => {
    const steps = workflow.jobs["n5-disposable-docker"].steps;
    steps.splice(-3, 2, steps.at(-2), steps.at(-3));
  },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(-2, 1); },
  (_, workflow) => {
    const steps = workflow.jobs["n5-disposable-docker"].steps;
    steps.splice(-2, 2, steps.at(-1), steps.at(-2));
  },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.push({ run: "yarn test:all" }); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.pop(); },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-1).if = false; },
  (_, workflow) => { delete workflow.jobs["n5-disposable-docker"]; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].if = false; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-2).if = false; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-2).if = "${{ false }}"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-2).run = "echo skipped"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-2)["continue-on-error"] = true; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-1).run = "echo skipped"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.at(-1)["continue-on-error"] = true; },
  ...["n5-disposable-docker", "validate", "fresh-clone", "windows-install-engine"].flatMap(id => [
    ...["O.json", "M.json", "F2.json", "*.json.sha256", "**/*"].map(file => ({
      uses: "actions/upload-artifact@v4", if: "always()", with: { path: "${{ runner.temp }}/b32-a6-evidence/" + file },
    })),
    { uses: "actions/upload-artifact@main", with: { path: "**" } },
    { uses: "other/publish@v1", with: { files: "**/*.json" } },
    { uses: "actions/cache/save@v4", with: { path: "**", key: "public" } },
    { uses: "actions/cache@v4", with: { path: "${{ runner.temp }}", key: "all" } },
    { run: 'cp -r "$RUNNER_TEMP"/* public/' },
    { run: 'cp /home/runner/work/_temp/* public/' },
    { run: 'gh release upload build **/*.json' },
    { run: 'curl --upload-file *.json https://example.invalid' },
    { run: 'cat "${{ runner.temp }}"/**/O.json >> "$GITHUB_STEP_SUMMARY"' },
    { run: 'echo "${{ runner[\'temp\'] }}"' },
    { run: "yarn check:b32-savepoint-docker" },
    { run: "yarn check:b32-5b3-docker" },
  ].map(step => (_, workflow) => workflow.jobs[id].steps.push(step))),
  (_, workflow) => { workflow.jobs.export = { uses: "org/repo/.github/workflows/publish.yml@main" }; },
  (_, workflow) => { workflow.jobs.validate.env.ARCHIVE = "${{ runner.temp }}/**"; },
  (_, workflow) => { workflow.jobs.validate.steps[1].with["cache-dependency-path"] = "**"; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps[1].with["node-version"] = 22; },
  (_, workflow) => { workflow.jobs["n5-disposable-docker"].steps.splice(4, 1); },
  (_, workflow) => { delete workflow.jobs["docker-payload"]; },
  (_, workflow) => { workflow.defaults = { run: { shell: "true {0}" } }; },
  (_, workflow) => { workflow.env = { BASH_ENV: "./fixture.sh" }; },
  job => job.steps.splice(1, 1),
  job => job.steps.pop(),
  job => { job.if = false; },
  job => { job.steps[1].if = "${{ false }}"; },
  job => { job.steps[2].if = "${{ false }}"; },
  (_, workflow) => { workflow.on.pull_request.paths.push("!**"); workflow.on.push.paths.push("!**"); },
  (_, workflow) => { workflow.on.push.branches = ["unrelated"]; },
  (_, workflow) => { workflow.on.pull_request.types = ["closed"]; },
  (_, workflow) => { workflow.on.push.paths = workflow.on.push.paths.filter(pattern => pattern !== "tools/**"); },
];
for (const mutate of workflowMutations) {
  const variant = load(workflow);
  mutate(variant.jobs["docker-payload"], variant);
  assert.throws(() => validateWorkflow(JSON.stringify(variant)));
}
console.log(`B3-2 N2 workflow fixtures passed: original workflow and ${workflowMutations.length} rejected Docker validation mutations.`);
validatePaths(scanned);

function parseDockerCopies(source) {
  const commands = source.replace(/\\\r?\n/gu, " ").split(/\r?\n/u);
  let phase;
  const copies = [];
  for (const raw of commands) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [, operation, argument] = /^(\S+)\s+(.*)$/u.exec(line) ?? [];
    if (operation?.toUpperCase() === "FROM") {
      phase = /\s+AS\s+(\w+)\s*$/iu.exec(argument)?.[1].toLowerCase();
      assert(["build", "runtime"].includes(phase), "expected named Docker build/runtime stages");
    }
    if (!["COPY", "ADD"].includes(operation?.toUpperCase())) continue;
    assert(phase, "Docker copy outside an expected stage");
    let body = argument;
    let from;
    if (body.startsWith("--")) {
      const flags = /^--from=(\w+)\s+(.*)$/u.exec(body);
      assert(flags, "unreviewed Docker COPY/ADD flags");
      [, from, body] = flags;
    }
    const paths = body.startsWith("[") ? JSON.parse(body) : body.split(/\s+/u);
    assert(Array.isArray(paths) && paths.length > 1 && paths.every(item => typeof item === "string" && /^[a-z0-9._/-]+$/iu.test(item)),
      "unreviewed Docker COPY/ADD path expression");
    copies.push({ phase, operation: operation.toUpperCase(), from, paths });
  }
  return copies;
}
function validateDocker(source, ignoreSource) {
  const copies = parseDockerCopies(source);
  const buildExpected = [["package.json", "yarn.lock", "./"], [".", "."]];
  const build = copies.filter(entry => entry.phase === "build");
  assert.deepEqual(build.map(entry => entry.paths), buildExpected, "unreviewed Docker build copy");
  assert(build.every(entry => entry.operation === "COPY" && !entry.from), "Docker build only copies from the filtered context");
  const allowed = ["node_modules", ".output", "package.json", "prisma/schema.prisma", "prisma/migrations", "prisma.config.ts", "server", "shared", "src/generated/prisma", "scripts", "tsconfig.json", "tsconfig.server.json"];
  const runtime = copies.filter(entry => entry.phase === "runtime");
  assert(runtime.every(entry => entry.operation === "COPY" && entry.from === "build" && entry.paths.length === 2),
    "Docker runtime may only copy individually approved build-stage paths");
  assert.deepEqual(runtime.map(entry => entry.paths.join(" ")).sort(), allowed.map(file => `/app/${file} ./${file}`).sort(),
    "unreviewed Docker runtime copy");
  const rules = ignoreSource.split(/\r?\n/u).map(line => line.trim()).filter(line => line && !line.startsWith("#"));
  for (const value of ["prisma/b3-2-isolated", "scripts/b3-2-isolated", ".data", "scripts/**/[Tt][Ee][Ss][Tt]-*"]) {
    assert(rules.includes(value), `.dockerignore must exclude ${value}`);
  }
  assert.deepEqual(rules.filter(value => value.startsWith("!")).sort(), ["!.env.example", "!prod.env.example"],
    "review Docker ignore exceptions before changing the isolated boundary");
  const runs = source.replace(/\\\r?\n/gu, " ").split(/\r?\n/u);
  const verifierIndex = runs.findIndex(line => line.trim() === "RUN node scripts/verify-production-payload.mjs /app");
  const lastCopy = runs.findLastIndex(line => /^\s*(?:COPY|ADD)\s/iu.test(line));
  assert(verifierIndex > lastCopy, "Docker production artifact assertion must follow the final copy");
}
const dockerfile = await read("Dockerfile");
const dockerignore = await read(".dockerignore");
validateDocker(dockerfile, dockerignore);
for (const mutation of [
  `${dockerfile}\nAdD --from=build [\"/app/prisma\", \"./prisma\"]`,
  dockerfile.replace("/app/prisma/schema.prisma", "/app/Prisma/B3-2-Isolated/schema.prisma"),
  `${dockerfile}\nCOPY --from=build /app/scripts/b3-2-isolated/run.mjs ./renamed.mjs`,
]) assert.throws(() => validateDocker(mutation, dockerignore));
assert.throws(() => validateDocker(dockerfile, `${dockerignore}\n!scripts/**`));

function dottedName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) && !node.questionDotToken) return `${dottedName(node.expression)}.${node.name.text}`;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return `${dottedName(node.expression)}.${node.argumentExpression.text}`;
  }
  return "";
}
function validateDesktopPack(source) {
  const tree = parse(desktopPack, source);
  const items = tree.statements.flatMap(statement => ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [])
    .find(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === "items");
  assert(items?.initializer && ts.isArrayLiteralExpression(items.initializer), "expected desktop production copy list");
  assert(items.initializer.elements.every(element => ts.isStringLiteral(element)), "desktop copy list must be explicit");
  assert.deepEqual(items.initializer.elements.map(element => element.text),
    [".output", "server", "scripts", "shared", "src/generated/prisma", "package.json", "yarn.lock", "prisma.config.ts", "LICENSE", "README.md"],
    "desktop package must copy only explicit production paths");
  const verifier = tree.statements.find(statement => ts.isImportDeclaration(statement)
    && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === "./verify-production-payload.mjs");
  const bindings = verifier?.importClause?.namedBindings;
  assert(bindings && ts.isNamedImports(bindings) && bindings.elements.every(item => !item.propertyName && !item.isTypeOnly));
  assert.deepEqual(bindings.elements.map(item => item.name.text).sort(), ["assertProductionPayload", "includeProductionScript"]);
  const copies = [], checks = [], publish = [];
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const callee = dottedName(node.expression);
      if (callee === "fs.cpSync" || callee === "fs.copyFileSync") copies.push(node);
      if (callee === "assertProductionPayload") checks.push(node);
      if (callee === "fs.renameSync" && node.arguments[0]?.getText() === "staging") publish.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  const text = node => node.getText().replace(/\s+/gu, " ");
  assert.deepEqual(copies.map(text), [
    'fs.cpSync(source, path.join(app, item), { recursive: true, filter: sourcePath => includeProductionScript(source, sourcePath) })',
    'fs.cpSync(source, path.join(app, item), { recursive: true })',
    'fs.cpSync(path.join(ROOT, "prisma", "schema.prisma"), path.join(app, "prisma", "schema.prisma"))',
    'fs.cpSync(path.join(ROOT, "prisma", "migrations"), path.join(app, "prisma", "migrations"), { recursive: true })',
    'fs.cpSync(path.join(ROOT, "desktop"), path.join(app, "desktop"), { recursive: true, filter: source => !source.split(path.sep).includes("node_modules") })',
    'fs.cpSync(path.join(ROOT, "desktop", "node_modules", "electron"), path.join(app, "desktop", "node_modules", "electron"), { recursive: true })',
    'fs.copyFileSync(process.execPath, path.join(staging, "runtime", "node.exe"))',
    'fs.copyFileSync(nodeLicense, path.join(staging, "runtime", "NODE-LICENSE.txt"))',
    'fs.copyFileSync(engine, path.join(app, "node_modules", "@prisma", "engines", "schema-engine-windows.exe"))',
  ], "desktop source copy escaped the production allowlist");
  const filterBranch = copies[0].parent.parent.parent;
  assert(ts.isIfStatement(filterBranch) && text(filterBranch.expression) === 'item === "scripts"'
    && filterBranch.thenStatement === copies[0].parent.parent && filterBranch.elseStatement === copies[1].parent.parent,
  "desktop scripts must be filtered in the actual copy branch");
  const copyLoop = filterBranch.parent.parent;
  assert(ts.isForOfStatement(copyLoop) && copyLoop.expression.getText() === "items" && ts.isBlock(copyLoop.statement)
    && text(copyLoop.statement.statements[0]) === "const source = path.join(ROOT, item);", "desktop copies must resolve from the explicit list");
  assert(checks.length === 1 && text(checks[0]) === "assertProductionPayload(app)"
    && checks[0].parent.parent === tree && checks[0].pos > copies.at(-1).end
    && publish.length === 1 && checks[0].end < publish[0].pos,
  "desktop must assert the final application payload before publishing it");
}
const desktopSource = await read(desktopPack);
validateDesktopPack(desktopSource);
for (const mutation of [
  desktopSource.replace('const items = [".output", "server"', 'const items = [".output", "prisma", "server"'),
  `${desktopSource}\nfs.cpSync(path.join(ROOT, "Prisma"), app, { recursive: true });`,
  desktopSource.replace('if (item === "scripts")', 'if (item === "server")'),
  desktopSource.replace("assertProductionPayload(app);", "if (false) assertProductionPayload(app);"),
]) assert.throws(() => validateDesktopPack(mutation));

const sourceFixture = await fs.mkdtemp(path.join(os.tmpdir(), "yiling-b32-source-"));
try {
  const migration = "20990101000000_fixture/migration.sql";
  const sql = `-- ${migrationMarker}\nSELECT 1;\n`;
  async function writeFixture(root, file, content) {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  const valid = path.join(sourceFixture, "valid");
  for (const file of isolatedFiles) await writeFixture(valid, file, "// isolated source fixture\n");
  await writeFixture(valid, `${isolatedMigrationRoot}/${migration}`, sql);
  await writeFixture(valid, `${isolatedMigrationRoot}/migration_lock.toml`, `# ${migrationMarker}\nprovider = "postgresql"\n`);
  await writeFixture(valid, "tools/nested/utility.py", "print('ordinary utility')\n");
  assert.deepEqual(await scanSources(valid, ["prisma", "scripts", "tools"]), isolatedFiles);

  const invalidSources = [
    [`${isolatedMigrationRoot}/${migration}`, "SELECT 1;\n", /missing isolated migration marker/u],
    [`${isolatedMigrationRoot}/${migration}`, `SELECT 1;\n${sql}`, /missing isolated migration marker/u],
    [`prisma/migrations/${migration}`, sql, /isolated artifact reference/u],
    [`prisma/other/${migration}`, sql, /isolated artifact reference/u],
    [`${isolatedMigrationRoot}/nested/${migration}`, sql, /invalid isolated migration directory/u],
    [`${isolatedMigrationRoot}/${migration.replace("/migration.sql", "/nested/migration.sql")}`, sql, /invalid isolated migration directory/u],
    [`${isolatedMigrationRoot.replace("/migrations", "/Migrations")}/${migration}`, sql, /isolated artifact reference/u],
    [`${isolatedMigrationRoot}/${migration.replace("migration.sql", "Migration.SQL")}`, sql, /invalid isolated migration directory contents/u],
    [`${isolatedMigrationRoot}/migration_lock.toml`, 'provider = "postgresql"\n', /missing isolated migration marker/u],
    ["tools/runner.mjs", 'import "../scripts/b3-2-isolated/run.mjs";\n', /isolated artifact reference/u],
    ["tools/nested/config.INI", 'runner = "scripts/B3-2-Isolated/run.mjs"\n', /isolated artifact reference/u],
    ["tools/nested/launch", 'node scripts/b3-2-isolated/run.mjs\n', /isolated artifact reference/u],
    ["tools/mock/example.html", '<script src="scripts/b3-2-isolated/run.mjs"></script>', /isolated artifact reference/u],
    ["tools/nested/.env.example", 'RUNNER=scripts/b3-2-isolated/run.mjs\n', /isolated artifact reference/u],
    ["tools/nested/.env", 'RUNNER=scripts/b3-2-isolated/run.mjs\n', /private tool environment file/u],
    ["tools/nested/launch.ps1", Buffer.from("\ufeffnode scripts/b3-2-isolated/run.mjs\n", "utf16le"), /isolated artifact reference/u],
    ["tools/nested/launch.json", '{"runner":"scripts/b3\\u002d2\\u002disolated/run.mjs"}', /isolated artifact reference/u],
  ];
  for (const [index, [file, contents, error]] of invalidSources.entries()) {
    const root = path.join(sourceFixture, `invalid-${index}`);
    await writeFixture(root, file, contents);
    await assert.rejects(scanSources(root, [file.split("/")[0]]), error);
  }

  const alternateRoot = path.join(sourceFixture, "alternate-root");
  await writeFixture(alternateRoot, `Prisma/B3-2-Isolated/migrations/${migration}`, sql);
  await assert.rejects(scanSources(alternateRoot, ["prisma"]), /noncanonical source root casing/u);

  const emptyMigration = path.join(sourceFixture, "empty");
  await fs.mkdir(path.join(emptyMigration, isolatedMigrationRoot, path.dirname(migration)), { recursive: true });
  await assert.rejects(scanSources(emptyMigration, ["prisma"]), /invalid isolated migration directory contents/u);

  const linked = path.join(sourceFixture, "linked");
  const outside = path.join(sourceFixture, "outside");
  await writeFixture(outside, "migration.sql", sql);
  const migrationDirectory = path.join(linked, isolatedMigrationRoot, path.dirname(migration));
  await fs.mkdir(path.dirname(migrationDirectory), { recursive: true });
  await fs.symlink(outside, migrationDirectory, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(scanSources(linked, ["prisma"]), /unreviewed source symlink or junction/u);
  if (process.platform !== "win32") {
    const linkedFileRoot = path.join(sourceFixture, "linked-file");
    const linkedFile = path.join(linkedFileRoot, isolatedMigrationRoot, migration);
    await fs.mkdir(path.dirname(linkedFile), { recursive: true });
    await fs.symlink(path.join(outside, "migration.sql"), linkedFile, "file");
    await assert.rejects(scanSources(linkedFileRoot, ["prisma"]), /unreviewed source symlink or junction/u);
  }
  console.log(`B3-2 N1/N4 filesystem fixtures passed: canonical assets and migration, ${invalidSources.length} rejected mutations, and linked migration rejection.`);
} finally {
  assert(path.isAbsolute(sourceFixture) && path.basename(sourceFixture).startsWith("yiling-b32-source-"));
  await fs.rm(sourceFixture, { recursive: true, force: true });
}

const payload = await fs.mkdtemp(path.join(os.tmpdir(), "yiling-production-payload-"));
try {
  for (const dir of ["prisma/migrations", "src/generated/prisma", "scripts", ".output/server"]) {
    await fs.mkdir(path.join(payload, dir), { recursive: true });
  }
  for (const file of ["prisma/schema.prisma", "src/generated/prisma/client.ts", "scripts/launch-prod.mjs"]) {
    await fs.writeFile(path.join(payload, file), "// synthetic production fixture\n");
  }
  const scriptsDir = path.join(payload, "scripts");
  assert(includeProductionScript(scriptsDir, path.join(scriptsDir, "launch-prod.mjs")));
  assert(!includeProductionScript(scriptsDir, path.join(scriptsDir, "B3-2-Isolated", "run.mjs")));
  const nestedTest = path.join(scriptsDir, "lib", "Test-fixture.mjs");
  assert(!includeProductionScript(scriptsDir, nestedTest));
  assertProductionPayload(payload);
  const snapshotRunner = path.join(scriptsDir, "test-b32-5b3-docker.mjs");
  await fs.writeFile(snapshotRunner, "// synthetic N5 entry\n");
  assert.throws(() => assertProductionPayload(payload), /Test-only script entry/u);
  await fs.unlink(snapshotRunner);
  await fs.mkdir(path.dirname(nestedTest), { recursive: true });
  await fs.writeFile(nestedTest, "// synthetic test fixture\n");
  assert.throws(() => assertProductionPayload(payload), /Test-only script entry/u);
  await fs.unlink(nestedTest);
  for (const [name, content] of [
    ["client.json", '{"schema":"prisma/schema.prisma"}'],
    ["client.map", '{"version":3,"sources":["src/generated/prisma/client.ts"]}'],
    ["NOTICE.txt", Buffer.from("\ufeffProduction migration history in prisma/migrations.", "utf16le")],
  ]) await fs.writeFile(path.join(payload, ".output/server", name), content);
  assertProductionPayload(payload);
  const badPayloads = [
    ["leak.json", '{"runner":"scripts/b3-2-isolated/run.mjs"}'],
    ["leak.map", '{"version":3,"sources":["prisma/b3-2-isolated/schema.prisma"]}'],
    ["leak.txt", "Use YILING_B3_2_ISOLATED_DATABASE_URL"],
    ["leak.JSON", '{"runner":"SCRIPTS/B3-2-ISOLATED/RUN.MJS"}'],
    ["leak.MAP", '{"version":3,"sources":["PRISMA/B3-2-ISOLATED/SCHEMA.PRISMA"]}'],
    ["leak.TXT", "-- B3-2-ISOLATED-MIGRATION"],
    ["unicode-le.txt", Buffer.from(`\ufeff${" ".repeat(32762)}${migrationMarker}`, "utf16le")],
    ["unicode-be.txt", Buffer.from(`\ufeff${migrationMarker}`, "utf16le").swap16()],
    ["unicode-without-bom.txt", Buffer.from("scripts/b3-2-isolated/run.mjs", "utf16le"), /NUL in production text asset/u],
    ["escaped.json", `{"runner":"${" ".repeat(65510)}scripts/b3\\u002d2\\u002disolated/run.mjs"}`],
    ["malformed.JSON", Buffer.from([0x7b, 0xff, 0x7d]), TypeError],
    ["truncated.TXT", Buffer.from([0xef, 0xbb, 0xbf, 0xc3]), TypeError],
    ["escaped.map", '{"version":3,"sources":["scripts/b3\\u002d2\\u002disolated/run.mjs"]}'],
  ];
  for (const [name, content, error = /Isolated B3-2 content/u] of badPayloads) {
    const file = path.join(payload, ".output/server", name);
    await fs.writeFile(file, content);
    assert.throws(() => assertProductionPayload(payload), error);
    await fs.unlink(file);
  }
  console.log(`B3-2 N3 artifact fixtures passed: clean payload and ${badPayloads.length} rejected text artifacts.`);
  const renamed = path.join(payload, ".output/server/chunk.mjs");
  await fs.writeFile(renamed, 'const key = "YILING_B3_2_ISOLATED_DATABASE_URL";\n');
  assert.throws(() => assertProductionPayload(payload), "renamed isolated code must be rejected in the emitted payload");
} finally {
  await fs.rm(payload, { recursive: true, force: true });
}

// The only executable B3-2 dependency in test:all injects fake probe and spawn functions.
const fake = spawnSync(process.execPath, ["scripts/b3-2-isolated/test-runner.mjs"], { cwd: ROOT, stdio: "inherit" });
assert.ifError(fake.error);
assert.equal(fake.status, 0, "B3-2 synthetic runner tests failed");
console.log("B3-2 isolation guard passed: effective Prisma config, shared test ingress, production references, canonical assets, CI triggers and Docker copy boundaries. No database or gateway used.");
