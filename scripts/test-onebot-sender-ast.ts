import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const pathOf = (file: string) => relative(root, file).replaceAll("\\", "/");
const pipeline = "server/utils/channel-adapter/pipeline.ts";
const onebot = "server/utils/channel-adapter/onebot/";
const client = `${onebot}client.ts`, serve = `${onebot}serve.ts`, handoff = `${onebot}message-handoff.ts`;
const customFace = "server/utils/qq-custom-face.ts";
const files = readdirSync(resolve(root, "server"), { recursive: true, encoding: "utf8" })
  .filter(file => file.endsWith(".ts")).map(file => resolve(root, "server", file));
const program = ts.createProgram(files, { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler });
const checker = program.getTypeChecker();
const serverSources = program.getSourceFiles().filter(source => pathOf(source.fileName).startsWith("server/"));

function visit(node: ts.Node, inspect: (node: ts.Node) => void) {
  inspect(node);
  ts.forEachChild(node, child => visit(child, inspect));
}

function declaration(expression: ts.Expression, seen = new Set<ts.Symbol>()): ts.Declaration | undefined {
  let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expression) ? expression.name : expression);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  if (!symbol || seen.has(symbol)) return;
  seen.add(symbol);
  const found = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (found && (ts.isVariableDeclaration(found) || ts.isPropertyAssignment(found)) && found.initializer
    && (ts.isIdentifier(found.initializer) || ts.isPropertyAccessExpression(found.initializer))) return declaration(found.initializer, seen);
  return found;
}

function containsGatewayUrl(node: ts.Node, seen = new Set<ts.Node>()): boolean {
  if (seen.has(node)) return false;
  seen.add(node);
  if (ts.isIdentifier(node)) {
    if (/^(?:httpUrl|ONEBOT_(?:DEFAULT_)?HTTP_URL)$/u.test(node.text)) return true;
    const variable = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (variable && ts.isVariableDeclaration(variable) && variable.initializer && containsGatewayUrl(variable.initializer, seen)) return true;
  }
  return ts.forEachChild(node, child => containsGatewayUrl(child, seen) || undefined) === true;
}

function enclosingFunction(node: ts.Node, name: string): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionDeclaration(parent) && parent.name?.text === name) return true;
  }
  return false;
}

const transport = new Map([
  ["sendOnebotGroupMessage", new Set([serve, "server/utils/group-initiative.ts", "server/utils/social-proactive-contact.ts"])],
  ["sendOnebotPrivateMessage", new Set([serve, "server/utils/proactive.ts"])],
  ["sendOnebotCustomFace", new Set([serve])],
  ["sendOnebotGroupNotice", new Set([`${onebot}announcement.ts`])],
]);
const sendActions = new Set(["send_group_msg", "send_private_msg", "send_custom_face", "_send_group_notice"]);
const transportSeen = new Map<string, Set<string>>();
const gatewayFetchSites: string[] = [];
const stickerActions: string[] = [];
let inspectCount = 0, wrapperPassCount = 0, turnRunCount = 0, a1SubmitCount = 0, a1WireCount = 0;
const a2Sites: string[] = [];
const a3Sites: string[] = [];
const vision = "server/utils/image-understanding.ts";
const quotedVision = "server/utils/channel-adapter/quoted-image-observation.ts";
const imageAssets = "server/utils/image-assets.ts";
const count = "batch.length";
const compact = (node: ts.Node) => node.getText().replace(/\s+/gu, "");

for (const source of serverSources) visit(source, node => {
  if (!ts.isCallExpression(node) && !ts.isStringLiteral(node)) return;
  const file = pathOf(source.fileName);
  if (ts.isStringLiteral(node)) {
    if (sendActions.has(node.text) || /^send_[a-z][a-z_]*(?<!_failed)$/u.test(node.text)) {
      assert.equal(file, client, `send action literal outside OneBot client in ${file}`);
    }
    return;
  }
  const origin = declaration(node.expression);
  const name = origin && ts.isNamedDeclaration(origin) && origin.name && ts.isIdentifier(origin.name) ? origin.name.text : undefined;
  const originPath = origin && pathOf(origin.getSourceFile().fileName);
  if (name && originPath === client && transport.has(name)) {
    assert(transport.get(name)!.has(file), `${name} is forbidden in ${file}`);
    if (file === serve) assert(enclosingFunction(node, "createReplySender"), `${name} must stay in createReplySender`);
    if (!transportSeen.has(name)) transportSeen.set(name, new Set());
    transportSeen.get(name)!.add(file);
  }
  if (name === "callOnebotAction" && originPath === client) {
    assert.equal(file, client, "raw OneBot actions must stay in the client");
    const action = node.arguments[1];
    assert(action && ts.isStringLiteral(action), `dynamic OneBot action in ${file}`);
  }
  if (name === "callAction" && originPath === customFace) {
    const action = node.arguments[1];
    assert(action && ts.isStringLiteral(action), "custom-face actions must stay statically known");
    stickerActions.push(action.text);
  }
  if (name === "fetch" || node.expression.getText() === "fetch") {
    const url = node.arguments[0];
    if (url && containsGatewayUrl(url)) {
      const expected = enclosingFunction(node, "callOnebotAction") ? `${client}:callOnebotAction`
        : enclosingFunction(node, "connectOnebot") ? `${client}:connectOnebot`
        : enclosingFunction(node, "callAction") ? `${customFace}:callAction` : "";
      assert(expected.startsWith(`${file}:`), `gateway fetch outside the permitted entry in ${file}`);
      gatewayFetchSites.push(expected);
    }
  }
  if (name === "createReplySender" && originPath === serve) assert.equal(file, serve);
  if ((name === "handleChannelBatch" || name === "handleChannelMessage") && originPath === pipeline) {
    assert.equal(file, serve);
    const argument = node.arguments[0];
    assert(argument && ts.isObjectLiteralExpression(argument));
    const entry = name === "handleChannelBatch" ? "onebotHandoff" : "onebotSource";
    const handoffProperty = argument.properties.find(property => property.name?.getText() === entry);
    assert(handoffProperty && ts.isPropertyAssignment(handoffProperty) && ts.isObjectLiteralExpression(handoffProperty.initializer),
      `${name} must always pass a OneBot handoff`);
    assert(handoffProperty.initializer.properties.some(property => ts.isPropertyAssignment(property)
      && property.name.getText() === "runtime" && property.initializer.getText() === "replyTurns"));
  }
  if (name === "inspectSenderDelivery") {
    assert(file === serve && enclosingFunction(node, "createReplySender"));
    assert.equal(node.arguments[0]?.getText(), "baseSender");
    inspectCount++;
  }
  if (originPath === vision && name === "describeImages") assert.fail(`unguarded direct batch vision call in ${file}`);
  if (originPath === vision && name === "describeImageBuffer") assert([vision, imageAssets].includes(file), `unexpected vision call in ${file}`);
  if (name === "attachQuotedImageDescriptions" && originPath === quotedVision) {
    assert(file === pipeline && enclosingFunction(node, "prepareChannelTurnModel"));
    const setup = compact(node.arguments[1]!);
    assert.equal(setup, "{prisma,scope:imageScope,settings:visionSettings,budget:mediaBudget,requests,lineage}");
    const body = node.getSourceFile().text;
    assert(body.indexOf("const requests = prepareQuotedImageRequests(messages") < body.indexOf("messages = await attachImageDescriptions(messages"));
    a2Sites.push("wire");
  }
  if (name === "projectQuotedTurnHistory" && originPath === quotedVision) {
    assert(file === pipeline && enclosingFunction(node, "runPreparedChannelTurn"));
    assert(ts.isVariableDeclaration(node.parent) && node.parent.name.getText() === "recentMessages", "all turns project recent history by default");
    const body = node.getSourceFile().text;
    assert.match(body, /const protectImageHistory = quotedImageRequest \|\| latestImageIntent;/u);
    assert.match(body, /const conversationSummary = !protectImageHistory/u);
    assert.match(body, /summary: !protectImageHistory && workingEvidence/u);
    assert.match(body, /if \(!protectImageHistory && !currentTurnVisualReply\) pendingWorkingContext = value/u);
    assert.equal(compact(node.arguments[0]!), "window.recentMessages");
    assert.equal(compact(node.arguments[1]!), "latestImageIntent&&!quotedImageRequest");
    a2Sites.push("history");
  }
  if (name === "buildChannelTurnChatInput" && originPath === pipeline) {
    const argument = node.arguments[0];
    assert(argument && ts.isObjectLiteralExpression(argument));
    assert(argument.properties.some(property => ts.isShorthandPropertyAssignment(property) && property.name.text === "recentMessages"),
      "the real model payload must use the projected history");
  }
  if (originPath === imageAssets && name === "executeA2GeneratedImageAsset") assert.fail(`unguarded A2 asset execution in ${file}`);
  if (originPath === imageAssets && name === "inspectGeneratedImageAsset") {
    assert(file === pipeline && enclosingFunction(node, "runPreparedChannelTurn"),
      `legacy asset inspection belongs to A9 only: ${file}`);
    a2Sites.push(`legacy:${file}`);
  }
  if (name === "inspectLatestGeneratedImageForQuestion" && originPath === quotedVision) {
    assert(file === pipeline && enclosingFunction(node, "prepareChannelTurnModel"));
    assert.equal(compact(node.arguments[0]!), "latestRequest.source");
    assert.equal(compact(node.arguments[1]!), "{prisma,scope:imageScope,settings:visionSettings,budget:mediaBudget,request:latestRequest}");
    assert.equal(node.arguments.length, 2);
    a3Sites.push("wire");
  }
  if (name === "prepareLatestImageRequest" && originPath === quotedVision) {
    assert(file === pipeline && enclosingFunction(node, "prepareChannelTurnModel"));
    assert.equal(node.arguments[0]?.getText(), "messages");
    assert(node.getStart() < source.text.indexOf("messages = await attachImageDescriptions(messages"));
    a3Sites.push("plan");
  }
  if (originPath === imageAssets && name === "executeA3GeneratedImageAsset") assert.fail(`unguarded A3 asset execution in ${file}`);
  if (file === quotedVision && node.expression.getText() === "services.execute") {
    assert(enclosingFunction(node, "inspectLatestGeneratedImageForQuestion"));
    const statement = node.parent.parent.parent.parent;
    assert(ts.isVariableStatement(statement) && ts.isBlock(statement.parent));
    const block = statement.parent;
    const index = block.statements.indexOf(statement);
    const guard = block.statements.slice(index - 5, index).map(compact);
    assert.deepEqual(guard, [
      "constgrant=request.turn.authorize({identity,capability,trigger,addressedToSelf});",
      "if(!grant.allowed||(!hit&&budget.remaining<1)||!isCurrent()||!request.turn.consume(grant,expected))returnfacts;",
      "submittedLatestRequests.add(source);",
      "if(hit&&cached)returnisCurrent()?cached:facts;",
      "if(!budget.consume())returnfacts;",
    ]);
    assert.equal(compact(node), "services.execute(asset,settings,isCurrent)");
    a3Sites.push("execute");
  }
  if (originPath === vision && name === "describeImageBuffer" && file === imageAssets && enclosingFunction(node, "executeA3GeneratedImageAsset")) {
    assert.equal(compact(node.arguments[4]!), "()=>currentA3Turn(isCurrent)");
    a3Sites.push("provider");
  }
  if (file === quotedVision && /^(?:services\.describe|services\.executeAsset)$/u.test(node.expression.getText())) {
    assert(enclosingFunction(node, "attachQuotedImageDescriptions"));
    const statement = node.parent.parent.parent.parent;
    assert(ts.isVariableStatement(statement) && ts.isBlock(statement.parent) && ts.isTryStatement(statement.parent.parent));
    const block = statement.parent;
    const tryStatement = block.parent as ts.TryStatement;
    assert.equal(block.statements.indexOf(statement), 1);
    assert.equal(compact(block.statements[0]!), "if(!budget.consume()){project();continue;}");
    let branch: ts.Node = tryStatement;
    if (node.expression.getText() === "services.describe") branch = tryStatement.parent.parent;
    assert(ts.isBlock(branch.parent) && ts.isStatement(branch));
    const prior = branch.parent.statements.slice(0, branch.parent.statements.indexOf(branch));
    assert.match(prior.map(compact).join(""), /constgrant=turn\.authorize\(\{identity,capability,trigger,addressedToSelf:source\.addressedToSelf===true\}\);if\(!grant\.allowed\|\|\((?:!hit|!cached)&&budget\.remaining<1\)\|\|!turn\.consume\(grant,expected\)\)\{project\(\);continue;\}prepared\.submitted=true;/u);
    a2Sites.push(node.expression.getText());
  }
  if (name === "attachImageDescriptions" && originPath === pipeline) {
    assert(file === pipeline && enclosingFunction(node, "prepareChannelTurnModel"));
    assert.equal(node.arguments[3]?.getText(), "mediaBudget");
    assert.equal(node.arguments[4]?.getText(), "input.attachmentVision");
    assert.equal(compact(node.arguments[2]!), "{resolveSettings:async()=>visionSettings,describe:describeImages}");
    a1WireCount++;
  }
  if (file === pipeline && enclosingFunction(node, "attachImageDescriptions") && name === "describe") {
    assert.equal(node.expression.getText(), "services.describe");
    const awaited = node.parent;
    assert(ts.isAwaitExpression(awaited));
    const assign = awaited.parent;
    assert(ts.isBinaryExpression(assign) && ts.isExpressionStatement(assign.parent));
    const block = assign.parent.parent;
    assert(ts.isBlock(block) && ts.isTryStatement(block.parent));
    assert.equal(block.statements.length, 1, "A1 guarded submission must have no intervening hooks or awaits");
    const preceding = block.parent.parent;
    assert(ts.isBlock(preceding));
    const index = preceding.statements.indexOf(block.parent);
    assert.equal(compact(preceding.statements[index - 2]!), `if(!grant.allowed||budget.remaining<${count}||!authority.turn.consume(grant,expected))continue;`);
    assert.equal(compact(preceding.statements[index - 1]!), `try{if(!budget.consume(${count}))continue;}catch{continue;}`);
    assert.equal(compact(preceding.statements[index - 4]!), "constgrant=authority.turn.authorize({identity,capability,trigger,addressedToSelf:source.addressedToSelf===true});");
    a1SubmitCount++;
  }
  if (file === pipeline) {
    assert.notEqual(node.expression.getText(), "input.sendReply", "pipeline must pass the base sender without calling it");
    if (name === "runPreparedOnebotTurn" && originPath === handoff) {
      assert.equal(node.arguments[4]?.getText(), "input.sendReply");
      const callback = node.arguments[3];
      assert(callback && ts.isArrowFunction(callback) && /\bturn\.replySender\b/u.test(callback.body.getText()));
      wrapperPassCount++;
    }
  }
  if (name === "run" && originPath === `${onebot}capability-turn.ts` && (ts.isMethodSignature(origin!) || ts.isPropertySignature(origin!))) {
    assert.equal(file, handoff);
    const callback = node.arguments[0];
    assert(callback && ts.isArrowFunction(callback) && /\brun\(control\.turn, getIdentity, getQuotedRequest, getLatestImageRequest\)/u.test(callback.body.getText()));
    turnRunCount++;
  }
});

for (const [name, expected] of transport) assert.deepEqual(transportSeen.get(name), expected, `unexpected ${name} call sites`);
assert.deepEqual(gatewayFetchSites.sort(), [`${client}:callOnebotAction`, `${client}:connectOnebot`, `${customFace}:callAction`].sort());
assert.deepEqual(stickerActions.sort(), ["add_custom_face", "delete_custom_face", "fetch_custom_face_detail", "modify_custom_face"]);
assert.deepEqual(a2Sites.sort(), [`legacy:${pipeline}`, "history", "services.describe", "services.executeAsset", "wire"].sort());
assert.deepEqual(a3Sites.sort(), ["execute", "plan", "provider", "wire"]);
assert.deepEqual([inspectCount, wrapperPassCount, turnRunCount, a1SubmitCount, a1WireCount], [1, 1, 1, 1, 1]);

const forbiddenDependencies = new Set([...transport.values()].flatMap(sites => [...sites]).filter(file => file !== serve));
const checked = new Set<string>();
function inspectDependencies(source: ts.SourceFile) {
  const file = pathOf(source.fileName);
  if (checked.has(file)) return;
  assert(!forbiddenDependencies.has(file), `channel pipeline transitively depends on ${file}`);
  checked.add(file);
  visit(source, node => {
    const specifier = ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && !node.isTypeOnly) ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require")
        ? node.arguments[0] : undefined;
    if (!specifier || !ts.isStringLiteral(specifier) || (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly)) return;
    const imported = checker.getSymbolAtLocation(specifier)?.declarations?.find(ts.isSourceFile);
    if (imported && pathOf(imported.fileName).startsWith("server/")) inspectDependencies(imported);
  });
}
const main = program.getSourceFile(resolve(root, pipeline));
assert(main);
inspectDependencies(main);
console.log("OneBot sender AST passed: W14 transport sites, gateway fetches, face actions, pipeline dependencies and turn wiring.");
