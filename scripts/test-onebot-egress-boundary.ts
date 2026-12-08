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
const coordinator = `${onebot}egress-coordinator.ts`;
const ledger = `${onebot}egress-ledger.ts`;
const egressDelegates = new Set(["onebotEgressRequest", "onebotEgressRecipientFence", "onebotEgressGate", "onebotEgressFreeze"]);
const egressTables = /\bonebot_egress_(?:requests|recipient_fences|gate|freezes)\b/iu;
const ledgerMutators = new Set(["prepareEgressRequest", "claimEgressRequest", "cancelEgressRequest", "reclaimExpiredEgressRequest",
  "markEgressHandoffPossible", "recordEgressOutcome", "markExpiredEgressHandoffUnknown"]);
const readOperations = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findMany", "count"]);
const scopedFenceDelete = "{ where: { requestId, leaseToken } }";
const expectedWrites = [
  `${ledger}:prepareEgressRequest:onebotEgressRequest.createMany`,
  `${ledger}:claimEgressRequest:UPDATE:CLAIMED`,
  `${ledger}:reclaimExpiredEgressRequest:UPDATE:PREPARED`,
  `${ledger}:cancelEgressRequest:UPDATE:CANCELLED`,
  `${ledger}:markEgressHandoffPossible:UPDATE:HANDOFF_POSSIBLE`,
  `${ledger}:recordEgressOutcome:UPDATE:parameter`,
  `${ledger}:markExpiredEgressHandoffUnknown:UPDATE:UNKNOWN`,
  `${coordinator}:releaseUnmarked:onebotEgressRecipientFence.deleteMany`,
  `${coordinator}:createLocalEgressCoordinator/claim:onebotEgressRecipientFence.create`,
  `${coordinator}:createLocalEgressCoordinator/freeze:onebotEgressFreeze.create`,
  `${coordinator}:createLocalEgressCoordinator/claim:prepareEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/claim:cancelEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/claim:claimEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/mark:cancelEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/mark:markEgressHandoffPossible`,
  `${coordinator}:createLocalEgressCoordinator/record:recordEgressOutcome`,
  `${coordinator}:createLocalEgressCoordinator/cancel:cancelEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/reconcile:markExpiredEgressHandoffUnknown`,
  `${coordinator}:createLocalEgressCoordinator/reconcile:cancelEgressRequest`,
  `${coordinator}:createLocalEgressCoordinator/reconcile:reclaimExpiredEgressRequest`,
].sort();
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
  `${proactive}:runProactiveTick:beginBusinessEgressSimulation`,
  `${social}:runSocialProactiveContactTick:beginBusinessEgressSimulation`,
  `${coordinator}:beginBusinessEgressSimulation:createLocalEgressCoordinator`,
  `${coordinator}:beginBusinessEgressSimulation/submit:simulateLocalEgress`,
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
  `${social}:runSocialProactiveContactTick/verifyMember:verifyOnebotGroupMember`,
].sort();
const protectedNames = new Map<string, Set<string>>([
  [ledger, ledgerMutators],
  [coordinator, new Set(["createLocalEgressCoordinator", "simulateLocalEgress", "beginBusinessEgressSimulation"])],
  [client, new Set(["sendOnebotPrivateMessage", "sendOnebotGroupMessage", "sendOnebotGroupNotice", "sendOnebotCustomFace", "callOnebotAction", "verifyOnebotGroupMember"])],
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
    if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) && p.name && ts.isIdentifier(p.name)) names.unshift(p.name.text);
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent)) names.unshift(p.parent.name.getText());
  }
  return names.join("/") || "<module>";
}

const businessArguments = new Map([
  [`${api}try.post.ts:<module>:runProactiveTick`, ["{ characterId, force: true }"]],
  [`${worker}:main:runProactiveTick`, []],
  [`${worker}:main:runSocialProactiveContactTick`, []],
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
  const writes: string[] = [];
  function member(node: ts.Node): string | undefined {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (ts.isElementAccessExpression(node)) return staticKey(node.argumentExpression);
  }
  function checkPersistence(node: ts.Node, file: string, key: string) {
    const name = member(node);
    if (name && egressDelegates.has(name)) {
      const operation = member(node.parent);
      const call = node.parent.parent;
      if (!operation || !ts.isPropertyAccessExpression(node) || !ts.isPropertyAccessExpression(node.parent) ||
        node.questionDotToken || node.parent.questionDotToken || !ts.isCallExpression(call) || call.expression !== node.parent || call.questionDotToken) {
        fail(node, `indirect egress persistence reference to ${name}`);
      } else if (!readOperations.has(operation)) {
        if (name === "onebotEgressRecipientFence" && operation === "deleteMany" &&
          (call.arguments.length !== 1 || call.arguments[0]?.getText().replace(/\s+/gu, " ") !== scopedFenceDelete)) {
          fail(node, "recipient fence release must filter by request ID and lease token");
        }
        writes.push(`${key}:${name}.${operation}`);
      }
    }
    if (ts.isBindingElement(node)) {
      const property = node.propertyName ?? node.name;
      const bound = ts.isComputedPropertyName(property) ? staticKey(property.expression)
        : ts.isIdentifier(property) || ts.isStringLiteralLike(property) ? property.text : undefined;
      if (bound && egressDelegates.has(bound)) fail(node, `indirect egress persistence reference to ${bound}`);
    }
    const template = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(" ? ")
      : ts.isStringLiteralLike(node) ? node.text : ts.isBinaryExpression(node) ? staticKey(node) : undefined;
    // Reject table names hidden in SQL fragments, unsafe calls, or non-parameterized templates.
    if (!template || !egressTables.test(template)) return;
    const query = node.parent;
    if (!ts.isTaggedTemplateExpression(query) || query.template !== node) {
      fail(node, "egress SQL must be a direct tagged template");
      return;
    }
    const method = member(query.tag);
    const sql = template.trim().replace(/\s+/gu, " ");
    const commands = sql.match(/\b(?:UPDATE(?!\s*$)|INSERT|DELETE|TRUNCATE|MERGE|ALTER|DROP|CREATE)\b/giu) ?? [];
    if (method === "$queryRaw" && (file === coordinator || file === ledger) && /^SELECT\b/iu.test(sql) &&
      !/[;]/u.test(sql) && commands.length === 0) return;
    const status = /^(?:WITH timing AS \(SELECT clock_timestamp\(\) AS now\) )?UPDATE "onebot_egress_requests" SET "status" = (?:'([A-Z_]+)'|\?)/u.exec(sql);
    if (method === "$executeRaw" && file === ledger && status && commands.length === 1 && !sql.includes(";") &&
      / WHERE "requestId" = \? ::uuid AND "status" (?:= '[A-Z_]+'|IN \('[A-Z_]+', '[A-Z_]+'\))/u.test(sql)) {
      writes.push(`${key}:UPDATE:${status[1] ?? "parameter"}`);
    } else {
      fail(node, "egress SQL mutation outside the structural allowlist");
    }
  }
  function visit(node: ts.Node) {
    const source = node.getSourceFile(), file = pathOf(source.fileName);
    const key = `${file}:${enclosing(node)}`;
    checkPersistence(node, file, key);
    function record(call: ts.CallExpression, operation: string) {
      const site = `${key}:${operation}`;
      const args = businessArguments.get(site);
      if (args && JSON.stringify(call.arguments.map(arg => arg.getText())) !== JSON.stringify(args)) fail(call, `unexpected business arguments for ${operation}`);
      if (operation === "beginBusinessEgressSimulation") {
        const guard = call.parent.parent;
        const supplied = call.arguments[0];
        const captured = supplied && ts.isIdentifier(supplied) ? origin(supplied)?.declaration : undefined;
        if (!ts.isAwaitExpression(call.parent) || !ts.isBinaryExpression(guard) || guard.right !== call.parent ||
          guard.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken || origin(guard.left)?.declaration !== captured ||
          call.arguments.length !== 1 || !captured || !ts.isVariableDeclaration(captured) ||
          !(captured.parent.flags & ts.NodeFlags.Const) || captured.initializer?.getText() !== "options.simulation && { ...options.simulation }") {
          fail(call, "business egress simulation requires an explicitly supplied simulation");
        }
      }
      if (operation === "verifyOnebotGroupMember" && (!ts.isReturnStatement(call.parent) ||
        !ts.isIfStatement(call.parent.parent) || call.parent.parent.thenStatement !== call.parent ||
        call.parent.parent.expression.getText() !== "!simulation")) {
        fail(call, "real roster lookup requires the production branch");
      }
      calls.push(site);
      locations.push(`${file}:${source.getLineAndCharacterOfPosition(call.getStart()).line + 1} ${operation}`);
    }
    if (ts.isIdentifier(node) && (trackedIdentifiers.has(node.text) || (ts.isImportSpecifier(node.parent) && !!node.parent.propertyName))) {
      const target = origin(node);
      if (target && protectedNames.get(target.file)?.has(target.name)) {
        const parent = node.parent;
        if (ts.isFunctionDeclaration(parent) && parent.name === node) { /* definition */ }
        else if (ts.isTypeQueryNode(parent) && parent.exprName === node) { /* type-only reference */ }
        else if (ts.isImportSpecifier(parent) && !parent.propertyName && !parent.isTypeOnly) { /* named import */ }
        else if (ts.isCallExpression(parent) && parent.expression === node && !parent.questionDotToken && node.text === target.name) {
          let operation = target.name;
          if (operation === "callOnebotAction" || operation === "callAction") {
            const action = parent.arguments[1];
            if (!action || !ts.isStringLiteral(action)) fail(node, "gateway action must be a literal");
            else operation += `:${action.text}`;
          }
          if (target.file === ledger) writes.push(`${key}:${operation}`);
          else record(parent, operation);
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
              if (target === coordinator && protectedNames.get(coordinator)?.has(name) &&
                (name !== "beginBusinessEgressSimulation" || ![proactive, social].includes(file))) {
                fail(item, "unexpected production coordinator dependency");
              }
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
  return { calls: calls.sort(), urlReads: urlReads.sort(), writes: writes.sort(), errors, locations: locations.sort(), sources: sources.length - 1, program };
}

function verify(result: ReturnType<typeof scan>) {
  assert.deepEqual(result.errors, [], "forbidden AST references");
  assert.deepEqual(result.writes, expectedWrites, "egress write whitelist drift");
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

rejects(pipeline, text => `${text}\nawait db.onebotEgressRequest.deleteMany();`, /egress write whitelist drift/u);
rejects(pipeline, text => `${text}\nconst { onebotEgressRecipientFence: fence } = db; await fence.deleteMany();`, /indirect egress persistence reference/u);
rejects(pipeline, text => `${text}\nawait db["onebotEgress" + "Freeze"].deleteMany();`, /indirect egress persistence reference/u);
rejects(pipeline, text => `${text}\nawait db.$queryRaw\`WITH moved AS (DELETE FROM public.onebot_egress_requests RETURNING *) SELECT * FROM moved\`;`, /egress SQL mutation outside/u);
rejects(pipeline, text => `${text}\nawait db.$executeRawUnsafe('TRUNCATE TABLE "onebot_egress_recipient_fences"');`, /egress SQL must be a direct tagged template/u);
rejects(ledger, text => text.replace('SET "status" = \'CANCELLED\'', 'SET "status" = \'PREPARED\''), /egress write whitelist drift/u);

rejects(coordinator, text => text.replace('deleteMany({ where: { requestId, leaseToken } })', 'deleteMany({ where: { requestId } })'), /recipient fence release must filter/u);
rejects(ledger, text => text.replace('WHERE "requestId" = ${claim.requestId}::uuid AND "status" = \'CLAIMED\'', 'WHERE "status" = \'CLAIMED\''), /egress SQL mutation outside/u);

rejects(pipeline, text => `${text}\nimport { cancelEgressRequest } from "./onebot/egress-ledger"; await cancelEgressRequest(db, id);`, /egress write whitelist drift/u);

rejects(pipeline, text => `${text}\nimport { createLocalEgressCoordinator } from "./onebot/egress-coordinator"; void createLocalEgressCoordinator(db);`, /unexpected production coordinator dependency/u);
rejects(pipeline, text => `${text}\nimport { simulateLocalEgress } from "./onebot/egress-coordinator"; void simulateLocalEgress;`, /unexpected production coordinator dependency/u);
rejects(proactive, text => text.replace('simulationOptions && await beginBusinessEgressSimulation(simulationOptions)', 'await beginBusinessEgressSimulation(simulationOptions)'), /requires an explicitly supplied simulation/u);
rejects(worker, text => text.replace('runProactiveTick()', 'runProactiveTick({ simulation })'), /unexpected business arguments/u);

rejects(social, text => text.replace('if (!simulation) return verifyOnebotGroupMember', 'return verifyOnebotGroupMember'), /real roster lookup requires the production branch/u);

console.log(`OneBot egress AST: ${baseline.sources} server sources + proactive runner; ${baseline.calls.length} tracked calls; ${baseline.urlReads.length} URL reads; ${baseline.writes.length} direct or indirect egress write sites; 30 rejected mutations.`);
console.log(baseline.locations.join("\n"));
