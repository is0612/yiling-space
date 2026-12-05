import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { isOwnerActor } from "../server/utils/channel-adapter/onebot/identity";
import { buildStoredMessageMetadata, resolveOwnerPrivateScopeRepair } from "../server/utils/channel-adapter/pipeline";
import { readSourceMessageIsOwner } from "../server/utils/conversation-message";

/**
 * 提炼/忆泡侧的两条确定性判据：
 * - 桌面对话没有渠道账号，USER 消息按主人算，否则私聊忆泡的 participantRefs 少一个「对方」；
 * - 主人私聊的老会话来自身份范围时要归位到 USER_PRIVATE，非主人绝不搬回去。
 */

assert.equal(
  readSourceMessageIsOwner({ source: "yiling-chat-ui" }, { origin: "本地对话", role: "USER" }),
  true,
  "桌面对话的 USER 消息就是主人说的。",
);
assert.equal(
  readSourceMessageIsOwner({ source: "yiling-chat-ui" }, { origin: "本地对话", role: "ASSISTANT" }),
  false,
  "她自己的消息不能标成主人。",
);
assert.equal(
  readSourceMessageIsOwner({ authorOpenId: "556" }, { origin: "私聊", role: "USER" }),
  false,
  "渠道私聊里的普通用户不是主人，仍然只认 isOwner。",
);
assert.equal(
  readSourceMessageIsOwner({ isOwner: true }, { origin: "QQ群 123456", role: "USER" }),
  true,
  "群聊里渠道明确标了 isOwner 的才是主人。",
);

assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: "owner-scope", currentScopeId: "external-scope" }),
  "owner-scope",
  "主人发言时，挂在外部身份范围上的老会话要迁到主人私人范围。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: "owner-scope", currentScopeId: "owner-scope" }),
  null,
  "已经在主人范围里就不用再写。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: false, ownerPrivateScopeId: "owner-scope", currentScopeId: "external-scope" }),
  null,
  "不是主人的私聊绝不往主人范围搬 —— 猜错等于把主人的私聊暴露给外人。",
);
assert.equal(
  resolveOwnerPrivateScopeRepair({ isOwnerTurn: true, ownerPrivateScopeId: null, currentScopeId: "external-scope" }),
  null,
  "没有主人私人范围时什么都不做。",
);

// 253: the configured QQ account decides ownership, independent of the call site.
assert.equal(isOwnerActor("123456789", "123456789"), true);
assert.equal(isOwnerActor("123456789", "987654321"), false);
assert.equal(isOwnerActor(" 123456789 ", "123456789"), true);
assert.equal(isOwnerActor("123456789", " 123456789 "), false, "do not normalize the protocol sender");

// 255: the storage boundary keeps the supplied classification independent of the owner flag.
for (const kind of ["UNKNOWN", "HUMAN", "AI"] as const) {
  for (const authorOpenId of ["123456789", "987654321"]) {
    const isOwner = isOwnerActor("123456789", authorOpenId);
    const metadata = buildStoredMessageMetadata({ platform: "qq-onebot", storedReason: "replied", message: {
      authorOpenId, content: "synthetic message", kind, speaker: { isOwner },
    } });
    assert.equal(metadata.kind, kind);
    assert.equal(readSourceMessageIsOwner(metadata, { origin: "群聊", role: "USER" }), isOwner);
  }
}

// 258: missing or blank configuration never matches, even with an empty sender.
for (const missing of [undefined, null, "", " \t"]) {
  for (const sender of [undefined, null, "", " \t", "123456789"]) {
    assert.equal(isOwnerActor(missing, sender), false);
  }
}

// K1: direct has no consumer yet. Assert the wiring without exposing it in prompts or storage.
const serve = readFileSync(new URL("../server/utils/channel-adapter/onebot/serve.ts", import.meta.url), "utf8");
const pipeline = readFileSync(new URL("../server/utils/channel-adapter/pipeline.ts", import.meta.url), "utf8");
assert.match(serve, /const direct = isGroupMessage && \(event\.poke !== undefined \|\| isSelfMentioned\(/u);

// Inspect the returned per-message object and the batch call in the same flush scope.
const source = ts.createSourceFile("serve.ts", serve, ts.ScriptTarget.Latest, true);
function findGroupFlush(node: ts.Node): ts.Block | undefined {
  if (ts.isVariableDeclaration(node) && node.name.getText() === "flushGroupRound"
    && node.initializer && ts.isArrowFunction(node.initializer) && ts.isBlock(node.initializer.body)) {
    return node.initializer.body;
  }
  return ts.forEachChild(node, findGroupFlush);
}
const declarations = (block: ts.Block) => block.statements.flatMap(statement =>
  ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []);
function awaitedObjectArgument(block: ts.Block, callee: string): ts.ObjectLiteralExpression {
  for (const { initializer } of declarations(block)) {
    if (!initializer || !ts.isAwaitExpression(initializer) || !ts.isCallExpression(initializer.expression)
      || initializer.expression.expression.getText() !== callee) continue;
    const argument = initializer.expression.arguments[0];
    assert.ok(argument && ts.isObjectLiteralExpression(argument), `${callee} must receive an object literal`);
    return argument;
  }
  assert.fail(`${callee} must be called in the same scope`);
}
const propertyValue = (object: ts.ObjectLiteralExpression, name: string) => object.properties.filter(ts.isPropertyAssignment)
  .find(property => property.name.getText() === name)?.initializer;
const flush = findGroupFlush(source);
assert.ok(flush, "production group flush must be present");
const projected = declarations(flush).find(declaration => declaration.name.getText() === "messages");
assert.ok(projected && (projected.parent.flags & ts.NodeFlags.Const));
const mapCall = projected.initializer;
assert.ok(mapCall && ts.isCallExpression(mapCall));
assert.equal(mapCall.expression.getText(), "items.map");
const mapper = mapCall.arguments[0];
assert.ok(mapper && ts.isArrowFunction(mapper) && ts.isBlock(mapper.body));
const item = mapper.parameters[0]?.name;
assert.ok(item && ts.isIdentifier(item));
const returnedMessage = mapper.body.statements.find(ts.isReturnStatement)?.expression;
assert.ok(returnedMessage && ts.isIdentifier(returnedMessage));
const message = declarations(mapper.body).find(declaration => declaration.name.getText() === returnedMessage.text)?.initializer;
assert.ok(message && ts.isObjectLiteralExpression(message));
assert.equal(propertyValue(message, "direct")?.getText(), `${item.text}.direct`);
const addressed = propertyValue(message, "addressedToSelf");
assert.ok(addressed && ts.isBinaryExpression(addressed));
assert.equal(addressed.operatorToken.kind, ts.SyntaxKind.BarBarToken);
assert.equal(addressed.left.getText(), `${item.text}.direct`);
assert.ok(ts.isPropertyAccessExpression(addressed.right) && addressed.right.name.text === "namedAddressed");
const named = addressed.right.expression;
assert.ok(ts.isCallExpression(named) && named.expression.getText() === "readOnebotAddressedCommandText");
assert.equal(named.arguments[0]?.getText(), `${item.text}.event.data`);

const batchInput = awaitedObjectArgument(flush, "handleChannelBatch");
const messagesArg = batchInput.properties.find(property => property.name?.getText() === "messages");
assert.ok(messagesArg);
const passedMessages = ts.isShorthandPropertyAssignment(messagesArg) ? messagesArg.name
  : ts.isPropertyAssignment(messagesArg) ? messagesArg.initializer : undefined;
assert.ok(passedMessages && ts.isIdentifier(passedMessages));
assert.equal(passedMessages.text, projected.name.getText(), "the per-message projection must be passed to handleChannelBatch");

assert.match(serve, /return handleChannelMessage\(\{[\s\S]*?direct: true,\s*addressedToSelf: true/u);
assert.match(pipeline, /function handleChannelBatch\([\s\S]*?runChannelTurn\(\{[\s\S]*?messages: input\.messages/u);

// The single-message projection also moved outside its call in the same change.
const single = ts.createSourceFile("pipeline.ts", pipeline, ts.ScriptTarget.Latest, true).statements
  .filter(ts.isFunctionDeclaration).find(fn => fn.name?.text === "handleChannelMessage")?.body;
assert.ok(single);
const singleMessage = declarations(single).find(declaration => declaration.name.getText() === "message")?.initializer;
assert.ok(singleMessage && ts.isObjectLiteralExpression(singleMessage));
for (const field of ["direct", "addressedToSelf"]) {
  const forward = `(input.${field}!==undefined?{${field}:input.${field}}:{})`;
  assert.ok(singleMessage.properties.filter(ts.isSpreadAssignment).some(property =>
    property.expression.getText().replace(/\s+/gu, "") === forward), `the single message preserves input.${field}`);
}
const singleArg = propertyValue(awaitedObjectArgument(single, "runChannelTurn"), "messages");
assert.ok(singleArg && ts.isArrayLiteralExpression(singleArg));
assert.deepEqual(singleArg.elements.map(element => element.getText()), ["message"]);

console.log("渠道主人与消息寻址测试通过：253、255（落库边界）、258、K1，以及原有主人私聊范围回归。");
