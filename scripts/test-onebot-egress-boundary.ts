import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

// Static source boundary only. Never import application modules or execute a send.
const root = resolve(import.meta.dirname, "..");
const pathOf = (file: string) => relative(root, file).replaceAll("\\", "/");
const onebot = "server/utils/channel-adapter/onebot/";
const client = `${onebot}client.ts`;
const serve = `${onebot}serve.ts`;
const pipeline = "server/utils/channel-adapter/pipeline.ts";
const face = "server/utils/qq-custom-face.ts";
const proactive = "server/utils/proactive.ts";
const group = "server/utils/group-initiative.ts";
const social = "server/utils/social-proactive-contact.ts";
const api = "server/api/characters/[id]/proactive/";
const files = readdirSync(resolve(root, "server"), { recursive: true, encoding: "utf8" })
  .filter(file => /\.[cm]?[jt]sx?$/u.test(file)).map(file => resolve(root, "server", file));
const worker = "scripts/run-proactive.ts";
files.push(resolve(root, worker));
const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true, skipLibCheck: true, types: [],
  // Nuxt project-root aliases; don't depend on generated .nuxt files for this test.
  paths: { "~~/*": [resolve(root, "*")], "@@/*": [resolve(root, "*")], "#server/*": [resolve(root, "server/*")] } };

// Exact AST call counts, by source file, named enclosing function and operation.
const expected = [
  `${serve}:createReplySender/baseSender/send:sendOnebotGroupMessage`,
  `${serve}:createReplySender/baseSender/send:sendOnebotPrivateMessage`,
  `${serve}:createReplySender/baseSender:sendOnebotCustomFace`,
  `${proactive}:deliverIntent:sendOnebotPrivateMessage`,
  `${group}:speakInGroup:sendOnebotGroupMessage`,
  `${social}:runSocialProactiveContactTick:sendOnebotGroupMessage`,
  `${onebot}announcement.ts:publishPendingAnnouncement:sendOnebotGroupNotice`,
  `${client}:resolveOnebotPrivateQuote:callOnebotAction:get_msg`,
  `${client}:readOnebotGroupQuote:callOnebotAction:get_msg`,
  `${client}:fillOnebotImageUrls:callOnebotAction:get_msg`,
  ...Array<string>(3).fill(`${client}:sendOnebotPrivateMessage:callOnebotAction:send_private_msg`),
  `${client}:sendOnebotGroupNotice:callOnebotAction:_send_group_notice`,
  `${client}:sendOnebotGroupMessage:callOnebotAction:send_group_msg`,
  `${client}:sendOnebotCustomFace:callOnebotAction:send_custom_face`,
  `${client}:verifyOnebotGroupMember:callOnebotAction:get_group_member_info`,
  `${face}:fetchQqCustomFaces:callAction:fetch_custom_face_detail`,
  `${face}:addQqCustomFace:callAction:add_custom_face`,
  `${face}:modifyQqCustomFaceDesc:callAction:modify_custom_face`,
  `${face}:deleteQqCustomFace:callAction:delete_custom_face`,
  `${client}:connectOnebot/startProbe:fetch:config.httpUrl + "/get_status"`,
  `${client}:callOnebotAction:fetch:config.httpUrl + "/" + action`,
  `${face}:callAction:fetch:` + '`${config.httpUrl}/${action}`',
  `${serve}:createOnebotMessageHandler/flushGroupRound:createReplySender`,
  `${serve}:createOnebotMessageHandler/handleRoutedEvent:createReplySender`,
  `${serve}:createOnebotMessageHandler/handleBoundEvent:createReplySender`,
  `${serve}:createOnebotMessageHandler/flushGroupRound:handleChannelBatch`,
  `${serve}:createOnebotMessageHandler/handleRoutedEvent:handleChannelMessage`,
  `${serve}:createOnebotMessageHandler/handleRoutedEvent:handleRoleplayChannel`,
  `${serve}:createOnebotMessageHandler/handleBoundEvent:handleRoleplayChannel`,
  `${serve}:handleAnnouncementConfirm:publishPendingAnnouncement`,
  `${proactive}:runProactiveTick:deliverIntent`,
  `${group}:runGroupInitiativeTick:speakInGroup`,
  `${api}try.post.ts:<module>:runProactiveTick`,
  `${api}group-try.post.ts:<module>:runGroupInitiativeTick`,
  `${worker}:main:runProactiveTick`,
  `${worker}:main:runGroupInitiativeTick`,
  `${worker}:main:runSocialProactiveContactTick`,
  `${social}:runSocialProactiveContactTick:buildSocialProactiveContactSegments`,
].sort();
const protectedNames = new Map<string, Set<string>>([
  [client, new Set(["sendOnebotPrivateMessage", "sendOnebotGroupMessage", "sendOnebotGroupNotice", "sendOnebotCustomFace", "callOnebotAction"])],
  [face, new Set(["callAction"])],
  [serve, new Set(["createReplySender"])],
  [`${onebot}announcement.ts`, new Set(["publishPendingAnnouncement"])],
  [pipeline, new Set(["handleChannelBatch", "handleChannelMessage"])],
  ["server/utils/roleplay-channel.ts", new Set(["handleRoleplayChannel"])],
  [proactive, new Set(["deliverIntent", "runProactiveTick"])],
  [group, new Set(["speakInGroup", "runGroupInitiativeTick"])],
  [social, new Set(["runSocialProactiveContactTick"])],
  ["server/utils/social-proactive-contact-policy.ts", new Set(["buildSocialProactiveContactSegments"])],
]);
const trackedIdentifiers = new Set([...protectedNames.values()].flatMap(names => [...names]));

// All statically named URL reads (including non-network uses) are accounted for. This catches
// handing the URL to another HTTP client, storing it, or destructuring it before I/O.
const expectedUrlReads = [
  `${client}:connectOnebot/startProbe:config.httpUrl`,
  `${client}:callOnebotAction:config.httpUrl`,
  `${face}:callAction:config.httpUrl`,
  `${serve}:createReplySender/baseSender:config.httpUrl @ groupAtKey(quote?.selfQq || config.httpUrl, target.groupId, qq)`,
  `${onebot}panel.ts:provisionOnebotNodes:options.httpUrl @ portFromUrl(options.httpUrl, options.httpPortFallback)`,
  `${onebot}autostart.ts:runEnsure:connection.config.httpUrl @ provisionOnebotNodes.httpUrl`,
  ...Array<string>(2).fill("server/api/admin/channels/onebot/runtime/provision.post.ts:<module>:primary.config.httpUrl @ portFromUrl(primary.config.httpUrl, 3002)"),
  "server/api/admin/channels/onebot/runtime/provision.post.ts:<module>:primary.config.httpUrl @ provisionOnebotNodes.httpUrl",
  `${onebot}configure.ts:readConfig:parsed.httpUrl @ typeof`,
  `${onebot}configure.ts:readConfig:parsed.httpUrl @ parsed.httpUrl.trim()`,
  `${onebot}configure.ts:readConfig:parsed.httpUrl @ parsed.httpUrl.trim()`,
  `${onebot}configure.ts:readConfig:ONEBOT_CREDENTIAL_DEFAULTS.httpUrl @ httpUrl initializer`,
  "server/api/admin/channels/index.post.ts:createOnebotConnection:body?.httpUrl @ readTrimmedString(body?.httpUrl, \"HTTP API 地址\", 500)",
].sort();

function enclosing(node: ts.Node): string {
  const names: string[] = [];
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) && p.name) names.unshift(p.name.text);
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent)) names.unshift(p.parent.name.getText());
  }
  return names.join("/") || "<module>";
}

const businessArguments = new Map([
  [`${proactive}:deliverIntent:sendOnebotPrivateMessage`, ["target.config", "target.userId", "content"]],
  [`${group}:speakInGroup:sendOnebotGroupMessage`, ["candidate.connection.config", "candidate.groupId", "content"]],
  [`${social}:runSocialProactiveContactTick:sendOnebotGroupMessage`, ["freshGroup.connection.config", "freshGroup.groupId", "buildSocialProactiveContactSegments(identity.platformUid, generated.content)"]],
]);

function scan(overrides = new Map<string, string>(), previous?: ts.Program) {
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion, onError, createNew) => {
    const replacement = overrides.get(pathOf(file));
    return replacement === undefined ? previous?.getSourceFile(file) ?? original(file, languageVersion, onError, createNew)
      : ts.createSourceFile(file, replacement, languageVersion, true);
  };
  const program = ts.createProgram({ rootNames: files, options, host, oldProgram: previous });
  const checker = program.getTypeChecker();
  const resolutionCache = ts.createModuleResolutionCache(root, host.getCanonicalFileName, options);
  function modulePath(specifier: ts.StringLiteralLike) {
    const resolved = ts.resolveModuleName(specifier.text, specifier.getSourceFile().fileName, options, host, resolutionCache).resolvedModule;
    return resolved && pathOf(resolved.resolvedFileName);
  }
  const sources = program.getSourceFiles().filter(source => pathOf(source.fileName).startsWith("server/") || pathOf(source.fileName) === worker);
  const calls: string[] = [], urlReads: string[] = [], errors: string[] = [], locations: string[] = [];
  const fail = (node: ts.Node, message: string) => errors.push(`${pathOf(node.getSourceFile().fileName)}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`);
  function origin(node: ts.Node) {
    let symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    return declaration && { file: pathOf(declaration.getSourceFile().fileName), name: symbol!.getName(), declaration };
  }
  function staticKey(node: ts.Expression, seen = new Set<ts.Node>()): string | undefined {
    if (seen.has(node)) return;
    seen.add(node);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return staticKey(node.expression, seen);
    if (ts.isIdentifier(node)) {
      const decl = origin(node)?.declaration;
      if (decl && ts.isVariableDeclaration(decl) && decl.parent.flags & ts.NodeFlags.Const && decl.initializer) return staticKey(decl.initializer, seen);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = staticKey(node.left, new Set(seen)), right = staticKey(node.right, seen);
      if (left !== undefined && right !== undefined) return left + right;
    }
  }
  function visit(node: ts.Node) {
    const source = node.getSourceFile(), file = pathOf(source.fileName);
    const key = `${file}:${enclosing(node)}`;
    function record(call: ts.CallExpression, operation: string) {
      const site = `${key}:${operation}`;
      const args = businessArguments.get(site);
      if (args && JSON.stringify(call.arguments.map(arg => arg.getText())) !== JSON.stringify(args)) fail(call, `unexpected business arguments for ${operation}`);
      calls.push(site);
      locations.push(`${file}:${source.getLineAndCharacterOfPosition(call.getStart()).line + 1} ${operation}`);
    }
    if (ts.isIdentifier(node) && (trackedIdentifiers.has(node.text) || (ts.isImportSpecifier(node.parent) && !!node.parent.propertyName))) {
      const target = origin(node);
      if (target && protectedNames.get(target.file)?.has(target.name)) {
        const parent = node.parent;
        if (ts.isFunctionDeclaration(parent) && parent.name === node) { /* definition */ }
        else if (ts.isImportSpecifier(parent) && !parent.propertyName && !parent.isTypeOnly) { /* named import */ }
        else if (ts.isCallExpression(parent) && parent.expression === node && !parent.questionDotToken && node.text === target.name) {
          let operation = target.name;
          if (operation === "callOnebotAction" || operation === "callAction") {
            const action = parent.arguments[1];
            if (!action || !ts.isStringLiteral(action)) fail(node, "gateway action must be a literal");
            else operation += `:${action.text}`;
          }
          record(parent, operation);
        } else fail(node, `indirect or aliased reference to ${target.name}`);
      }
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isCallExpression(node)) {
      const specifier = ts.isCallExpression(node)
        ? (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require" ? node.arguments[0] : undefined)
        : ts.isImportEqualsDeclaration(node) ? (ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression : undefined)
          : node.moduleSpecifier;
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const target = modulePath(specifier);
        if (target && protectedNames.has(target)) {
          if (!ts.isImportDeclaration(node) || !node.importClause || node.importClause.name || !node.importClause.namedBindings || !ts.isNamedImports(node.importClause.namedBindings)) {
            fail(node, "protected module requires explicit named imports");
          } else if (!node.importClause.isTypeOnly) {
            for (const item of node.importClause.namedBindings.elements) {
              if (item.isTypeOnly) continue;
              const name = (item.propertyName ?? item.name).text;
              // Keep business modules separate, retaining only existing read helpers.
              if (target === proactive && file !== proactive) {
                const allowed = file === worker ? ["runProactiveTick"] : file === group ? ["rankMemoryLines"] : file === `${api}try.post.ts` ? ["runProactiveTick", "describeProactiveReason"] : file === `${api}index.get.ts` ? ["describeProactiveReason", "findDeliveryTarget", "maskProactiveRecipient"] : [];
                if (!allowed.includes(name)) fail(item, "unexpected proactive dependency");
              }
              if (target === group && !(([`${api}group-try.post.ts`, worker].includes(file) && name === "runGroupInitiativeTick") || (file === `${api}index.get.ts` && name === "readGroupInitiativeStatus"))) fail(item, "unexpected group initiative dependency");
              if (target === social && !(file === worker && name === "runSocialProactiveContactTick")) fail(item, "unexpected social proactive dependency");
            }
          }
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === "httpUrl") {
      let consumer: string | undefined;
      for (let parent = node.parent; parent && !ts.isStatement(parent); parent = parent.parent) {
        if (ts.isTypeOfExpression(parent)) { consumer = "typeof"; break; }
        if (ts.isVariableDeclaration(parent) && parent.initializer === node) { consumer = `${parent.name.getText()} initializer`; break; }
        if (ts.isCallExpression(parent)) {
          if (parent.expression.getText() === "fetch" && parent.arguments[0] && node.getStart() >= parent.arguments[0].getStart() && node.end <= parent.arguments[0].end) {
            record(parent, `fetch:${parent.arguments[0].getText()}`);
          } else if (parent.expression.getText() === "provisionOnebotNodes" && ts.isPropertyAssignment(node.parent) && node.parent.name.getText() === "httpUrl" && node.parent.parent === parent.arguments[0]) {
            consumer = "provisionOnebotNodes.httpUrl";
          } else consumer = parent.getText();
          break;
        }
      }
      urlReads.push(`${key}:${node.getText()}${consumer ? ` @ ${consumer}` : ""}`);
    }
    if ((ts.isElementAccessExpression(node) && staticKey(node.argumentExpression) === "httpUrl") ||
      (ts.isBindingElement(node) && (node.propertyName && ts.isComputedPropertyName(node.propertyName)
        ? staticKey(node.propertyName.expression) : (node.propertyName ?? node.name).getText().replace(/["']/gu, "")) === "httpUrl")) fail(node, "indirect gateway URL reference");
    ts.forEachChild(node, visit);
  }
  for (const source of sources) visit(source);
  return { calls: calls.sort(), urlReads: urlReads.sort(), errors, locations: locations.sort(), sources: sources.length - 1, program };
}

function verify(result: ReturnType<typeof scan>) {
  assert.deepEqual(result.errors, [], "forbidden AST references");
  assert.deepEqual(result.calls, expected, "call-site whitelist drift");
  assert.deepEqual(result.urlReads, expectedUrlReads, "gateway URL read whitelist drift");
}

const baseline = scan();
verify(baseline);

// Overlay changes on real production files. Each test must fail the same gate
// that passes the unmodified tree, and for the expected reason.
function rejects(file: string, change: (text: string) => string, reason: RegExp) {
  const original = baseline.program.getSourceFile(resolve(root, file))!.text;
  const modified = change(original);
  assert.notEqual(modified, original, `mutation did not apply to ${file}`);
  assert.throws(() => verify(scan(new Map([[file, modified]]), baseline.program)), reason);
}

const groupSend = "await sendOnebotGroupMessage(candidate.connection.config, candidate.groupId, content);";
const senderPath = "#server/utils/channel-adapter/onebot/client";
const rejectReference = /indirect or aliased reference to sendOnebotGroupMessage/u;
rejects(group, text => text.replace(groupSend, `${groupSend}\n    ${groupSend}`), /call-site whitelist drift/u);
rejects(group, text => text.replace("import { sendOnebotGroupMessage }", "import { sendOnebotGroupMessage as send }"), rejectReference);
rejects(group, text => text.replace(groupSend, `const send = sendOnebotGroupMessage.bind(null);\n    ${groupSend}`), rejectReference);
rejects(group, text => text.replace(groupSend, `const { sendOnebotGroupMessage: send } = { sendOnebotGroupMessage };\n    ${groupSend}`), rejectReference);
rejects(pipeline, text => `${text}\nvoid import(\"${senderPath}\").then(({ sendOnebotGroupMessage: send }) => send());`, /requires explicit named imports/u);
rejects(pipeline, text => `${text}\nconst { callOnebotAction: action } = require(\"${senderPath}\"); void action();`, /requires explicit named imports/u);
rejects(client, text => text.replace('config, "get_msg",', 'config, getAction(),'), /gateway action must be a literal/u);
rejects(client, text => text.replace('config, "get_msg",', 'config, "get_status",'), /call-site whitelist drift/u);
rejects(face, text => text.replace("await fetch(", "await globalThis.fetch("), /call-site whitelist drift/u);
rejects(pipeline, text => `${text}\nfunction newRequest(config: { httpUrl: string }) { const url = config.httpUrl; return fetch(url); }`, /gateway URL read whitelist drift/u);
rejects(pipeline, text => `${text}\nfunction newRequest(config: { httpUrl: string }) { const key = "http" + "Url"; return fetch(config[key]); }`, /indirect gateway URL reference/u);
rejects(pipeline, text => `${text}\nfunction newRequest({ httpUrl: url }: { httpUrl: string }) { return fetch(url); }`, /indirect gateway URL reference/u);
rejects(pipeline, text => `${text}\nimport { runProactiveTick } from "../proactive"; void runProactiveTick();`, /unexpected proactive dependency/u);
rejects(pipeline, text => `${text}\nimport { runSocialProactiveContactTick } from "../social-proactive-contact"; void runSocialProactiveContactTick();`, /unexpected social proactive dependency/u);
rejects(group, text => text.replace(groupSend, groupSend.replace(", content);", ', [{ type: "at" }, { type: "text" }]);')), /unexpected business arguments/u);
rejects(social, text => text.replace("buildSocialProactiveContactSegments(identity.platformUid, generated.content)", "generated.content"), /unexpected business arguments/u);

console.log(`OneBot egress AST: ${baseline.sources} server sources + proactive runner; ${baseline.calls.length} tracked calls; ${baseline.urlReads.length} URL reads; 16 rejected mutations.`);
console.log(baseline.locations.join("\n"));
