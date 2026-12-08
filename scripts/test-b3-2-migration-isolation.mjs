import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { buildTestPlan } from "./test-plan.mjs";
import { isolatedSuites } from "./test-isolation-map.mjs";
import { assertProductionPayload, includeProductionScript } from "./verify-production-payload.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = relative => fs.readFile(path.join(ROOT, relative), "utf8");
const guard = "scripts/test-b3-2-migration-isolation.mjs";
const isolatedFiles = new Set([
  "prisma/b3-2-isolated/prisma.config.ts", "prisma/b3-2-isolated/schema.prisma",
  "scripts/b3-2-isolated/run.mjs", "scripts/b3-2-isolated/target.mjs", "scripts/b3-2-isolated/test-runner.mjs",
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
for (const [name, command] of Object.entries(scripts)) rejectIsolatedReference(command, `package script ${name}`);
const plan = buildTestPlan(scripts, isolatedSuites, { only: /^test:b3-2-migration-isolation$/u });
assert.deepEqual(plan.tasks.map(task => task.file), [guard], "B3-2 shared test plan must contain only the source guard");
for (const [suite, files] of Object.entries(isolatedSuites)) {
  rejectIsolatedReference([suite, ...files].join(" "), "shared test isolation map");
}

async function walk(relative, visit) {
  for (const item of await fs.readdir(path.join(ROOT, relative), { withFileTypes: true })) {
    const child = `${relative}/${item.name}`;
    if (item.isDirectory()) {
      if (!/^(?:node_modules|\.nuxt|\.output|\.cache|\.data|dist)$/u.test(item.name)) await walk(child, visit);
    } else await visit(child, item);
  }
}
const sourceExtension = /\.(?:[cm]?[jt]sx?|vue|json|ya?ml|sql|prisma|toml|ps1|bat|sh)$/iu;
for (const item of await fs.readdir(ROOT, { withFileTypes: true })) {
  if (item.isFile() && sourceExtension.test(item.name)) {
    const source = await read(item.name);
    rejectIsolatedReference(source, item.name);
  }
}
const scanned = new Set();
for (const relative of [".github", "server", "shared", "app", "public", "desktop", "scripts", "prisma", "src"]) {
  await walk(relative, async (file, item) => {
    if (isolatedFiles.has(file)) {
      assert(item.isFile(), `${file}: expected regular file`);
      scanned.add(file);
      return;
    }
    if (file === guard || file === artifactVerifier) return;
    rejectIsolatedReference(file, file);
    if (file.startsWith("prisma/migrations/")) {
      assert(item.isFile(), `${file}: production migrations must not be symlinks`);
      assert(!/b3[-_]2/iu.test(file), `${file}: B3-2 migration found in production history`);
    }
    assert(!item.isSymbolicLink(), `${file}: unreviewed source symlink`);
    if (item.isFile() && sourceExtension.test(file)) {
      const contents = await read(file);
      // The test-plan regression names the forbidden prefix in its coverage assertion.
      const checked = file === "scripts/test-test-plan.mjs"
        ? contents.replace('file.startsWith("scripts/b3-2-isolated/")', 'file.startsWith("fixture-only/")') : contents;
      rejectIsolatedReference(checked, file);
    }
  });
}
assert.deepEqual(scanned, isolatedFiles, "B3-2 isolated files must remain at their canonical paths");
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

const workflow = await read(".github/workflows/phase-0-validation.yml");
assert.match(workflow, /^\s*run: yarn run test:all\s*$/mu, "CI must use the shared test suite");
assert(!/^\s*run:.*test:b3-2-migration-isolation/mu.test(workflow), "CI must not independently run the B3-2 gate twice");
const [triggers] = workflow.split(/^jobs:/mu);
for (const trigger of ["pull_request", "push"]) {
  const block = new RegExp(`^  ${trigger}:\\r?\\n((?: {4,}[^\\r\\n]*\\r?\\n)*)`, "mu").exec(triggers)?.[1];
  for (const value of ["Dockerfile", ".dockerignore", ".github/workflows/**", "shared/**", "src/**", "public/**", "tsconfig.server.json"]) {
    includes(block ?? "", `- "${value}"`, `${trigger} validation path trigger`);
  }
}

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
  await fs.mkdir(path.dirname(nestedTest), { recursive: true });
  await fs.writeFile(nestedTest, "// synthetic test fixture\n");
  assert.throws(() => assertProductionPayload(payload), /Test-only script entry/u);
  await fs.unlink(nestedTest);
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
