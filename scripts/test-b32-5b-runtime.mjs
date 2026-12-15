import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";

for (const key of Object.keys(process.env)) {
  if (/^(?:PG|DATABASE_URL|DIRECT_URL)$/iu.test(key)) delete process.env[key];
}

const target = { version: "v22.23.5", platform: "linux", arch: "x64" };
assert.equal(process.version, target.version, "5B protocol evidence requires the exact Node version");
assert.equal(process.platform, target.platform, "5B protocol evidence requires Linux");
assert.equal(process.arch, target.arch, "5B protocol evidence requires x64");

const require = createRequire(import.meta.url);
const pg = require("pg");
const pgPackage = require("pg/package.json");
const pgDirectory = path.dirname(require.resolve("pg"));
const protocolEntry = require.resolve("pg-protocol");
const protocolDirectory = path.dirname(protocolEntry);
const protocolPackage = JSON.parse(await fs.readFile(path.resolve(protocolDirectory, "../package.json"), "utf8"));

assert.equal(pgPackage.version, "8.23.1", "unexpected pg package version");
assert.equal(protocolPackage.version, "1.16.1", "unexpected pg-protocol package version");
assert.equal(typeof pg.Client, "function", "pg.Client is unavailable");

const expectedFiles = [
  ["pg/lib/client.js", path.join(pgDirectory, "client.js"), "ad6aa93c26b0bf26db1f2ebe74216212790a04c41af5585c63760f9fa8322a32"],
  ["pg/lib/query.js", path.join(pgDirectory, "query.js"), "ecf885185f0ad8b82c680a184d65bc08462fd2adee047218268c35dade9f8913"],
  ["pg/lib/connection.js", path.join(pgDirectory, "connection.js"), "f93e914bf408657f2301393489da561a5a464e9c30f4f51b681b18a21a5f1c84"],
  ["pg/lib/result.js", path.join(pgDirectory, "result.js"), "6d7193da53f8557600a065e4356626026e8c5baf12c477dc19e439d8f204225c"],
  ["pg-protocol/dist/index.js", protocolEntry, "e7a99ac02633393d8c3ef16cd6385b8246100d28c838b02420844068429a46c9"],
  ["pg-protocol/dist/parser.js", path.join(protocolDirectory, "parser.js"), "6f841aabda7240df44e1b08bbe8e202502ead969576c1ecc17311af48f57f2ef"],
  ["pg-protocol/dist/serializer.js", path.join(protocolDirectory, "serializer.js"), "0c81a499cd210334e14bc65ee514b2ecf842588e27533f5e9a461f914d0b9623"],
];

const sha256 = value => createHash("sha256").update(value).digest("hex");
const sourceEvidence = [];
for (const [label, filename, expected] of expectedFiles) {
  const actualPath = await fs.realpath(filename);
  const digest = sha256(await fs.readFile(actualPath));
  assert.equal(digest, expected, label + ": source digest drift");
  sourceEvidence.push({ label, path: actualPath, sha256: digest });
}
const executablePath = await fs.realpath(process.execPath);
const executableSha256 = sha256(await fs.readFile(executablePath));

function backend(tag, payload = Buffer.alloc(0)) {
  const frame = Buffer.alloc(5 + payload.length);
  frame[0] = tag.charCodeAt(0);
  frame.writeInt32BE(payload.length + 4, 1);
  payload.copy(frame, 5);
  return frame;
}

function cstring(value) {
  return Buffer.concat([Buffer.from(value, "utf8"), Buffer.from([0])]);
}

function ready(status) {
  return backend("Z", Buffer.from(status, "ascii"));
}

function commandComplete(command) {
  return backend("C", cstring(command));
}

function rowDescription() {
  const name = cstring("value");
  const payload = Buffer.alloc(2 + name.length + 4 + 2 + 4 + 2 + 4 + 2);
  let offset = 0;
  payload.writeUInt16BE(1, offset);
  offset += 2;
  name.copy(payload, offset);
  offset += name.length;
  payload.writeUInt32BE(0, offset);
  offset += 4;
  payload.writeInt16BE(0, offset);
  offset += 2;
  payload.writeUInt32BE(23, offset);
  offset += 4;
  payload.writeInt16BE(4, offset);
  offset += 2;
  payload.writeInt32BE(-1, offset);
  offset += 4;
  payload.writeInt16BE(0, offset);
  return backend("T", payload);
}

function dataRow() {
  const payload = Buffer.alloc(2 + 4 + 1);
  payload.writeUInt16BE(1, 0);
  payload.writeInt32BE(1, 2);
  payload[6] = 0x31;
  return backend("D", payload);
}

function authenticationResponse() {
  const auth = Buffer.alloc(4);
  auth.writeInt32BE(0, 0);
  const key = Buffer.alloc(8);
  key.writeInt32BE(12345, 0);
  key.writeInt32BE(67890, 4);
  const parameter = (name, value) => backend("S", Buffer.concat([cstring(name), cstring(value)]));
  return Buffer.concat([
    backend("R", auth),
    parameter("server_version", "16.15"),
    parameter("client_encoding", "UTF8"),
    parameter("DateStyle", "ISO, YMD"),
    parameter("integer_datetimes", "on"),
    parameter("standard_conforming_strings", "on"),
    backend("K", key),
    ready("I"),
  ]);
}

function errorResponse() {
  return backend("E", Buffer.concat([
    cstring("SERROR"),
    cstring("C23514"),
    cstring("Mb32 controlled protocol error"),
    Buffer.from([0]),
  ]));
}

function asBuffer(chunk) {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === "string") return Buffer.from(chunk);
  if (ArrayBuffer.isView(chunk)) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  if (chunk instanceof ArrayBuffer) return Buffer.from(chunk);
  return null;
}

function frontendFrames(chunk) {
  const bytes = asBuffer(chunk);
  if (!bytes || bytes.length < 5) return [];
  const known = new Set(["Q", "P", "B", "D", "E", "S"]);
  const tags = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 5 > bytes.length) return [];
    const tag = String.fromCharCode(bytes[offset]);
    if (!known.has(tag)) return [];
    const length = bytes.readUInt32BE(offset + 1);
    if (length < 4 || offset + 1 + length > bytes.length) return [];
    tags.push(tag);
    offset += 1 + length;
  }
  return offset === bytes.length ? tags : [];
}

const serverSockets = new Set();
let serverFailure = null;
const server = net.createServer(socket => {
  serverSockets.add(socket);
  socket.on("close", () => serverSockets.delete(socket));
  socket.on("error", () => {});
  let input = Buffer.alloc(0);
  let startupReceived = false;
  let transactionStatus = "I";

  socket.on("data", chunk => {
    input = Buffer.concat([input, chunk]);
    try {
      while (true) {
        if (!startupReceived) {
          if (input.length < 4) return;
          const length = input.readInt32BE(0);
          assert(length >= 8 && length <= 65536, "invalid startup packet length");
          if (input.length < length) return;
          input = input.subarray(length);
          startupReceived = true;
          socket.write(authenticationResponse());
          continue;
        }

        if (input.length < 5) return;
        const length = input.readInt32BE(1);
        assert(length >= 4 && length <= 65536, "invalid frontend frame length");
        const total = length + 1;
        if (input.length < total) return;
        const tag = String.fromCharCode(input[0]);
        const payload = input.subarray(5, total);
        input = input.subarray(total);

        if (tag === "Q") {
          const sql = payload.subarray(0, Math.max(0, payload.length - 1)).toString("utf8").trim();
          if (sql.includes("/* b32-error */")) {
            transactionStatus = "E";
            socket.write(errorResponse());
            setTimeout(() => {
              if (!socket.destroyed) socket.write(ready(transactionStatus));
            }, 5);
            continue;
          }
          const normalized = sql.toUpperCase();
          let command;
          if (/^BEGIN(?:\s|$)/u.test(normalized)) {
            transactionStatus = "T";
            command = "BEGIN";
          } else if (/^SAVEPOINT(?:\s|$)/u.test(normalized)) {
            transactionStatus = "T";
            command = "SAVEPOINT";
          } else if (/^ROLLBACK\s+TO(?:\s|$)/u.test(normalized)) {
            transactionStatus = "T";
            command = "ROLLBACK";
          } else if (/^RELEASE(?:\s|$)/u.test(normalized)) {
            transactionStatus = "T";
            command = "RELEASE";
          } else if (/^ROLLBACK(?:\s|$)/u.test(normalized)) {
            transactionStatus = "I";
            command = "ROLLBACK";
          } else if (/^SELECT(?:\s|$)/u.test(normalized)) {
            socket.write(Buffer.concat([rowDescription(), dataRow(), commandComplete("SELECT 1"), ready(transactionStatus)]));
            continue;
          } else {
            throw new Error("unrecognized fixed simple-query vector");
          }
          socket.write(Buffer.concat([commandComplete(command), ready(transactionStatus)]));
          continue;
        }

        if (tag === "P") {
          socket.write(backend("1"));
          continue;
        }
        if (tag === "B") {
          socket.write(backend("2"));
          continue;
        }
        if (tag === "D") {
          socket.write(rowDescription());
          continue;
        }
        if (tag === "E") {
          socket.write(Buffer.concat([dataRow(), commandComplete("SELECT 1")]));
          continue;
        }
        if (tag === "S") {
          socket.write(ready(transactionStatus));
          continue;
        }
        if (tag === "X") {
          socket.end();
          continue;
        }
        throw new Error("unexpected frontend message " + tag);
      }
    } catch (error) {
      serverFailure ??= error;
      socket.destroy();
    }
  });
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});

const client = new pg.Client({
  host: "127.0.0.1",
  port: server.address().port,
  user: "b32_5b_protocol_probe",
  database: "b32_5b_protocol_probe",
  ssl: false,
  connectionTimeoutMillis: 3000,
  statement_timeout: 2000,
});
const counters = { queryCalls: 0, queuePushes: 0, pulseCalls: 0, socketWriteCalls: 0, frontendTags: [] };
const writeObservations = [];
const protocolEvents = [];
const clientErrors = [];

assert(Array.isArray(client._queryQueue) && Array.isArray(client._sentQueryQueue), "pg Client queue hooks are unavailable");
assert.equal(typeof client._pulseQueryQueue, "function", "pg Client queue dispatch hook is unavailable");
assert.equal(typeof client.connection.on, "function", "pg Connection message hook is unavailable");

function installSocketWriteHook(socket) {
  assert(socket && typeof socket.write === "function", "connected pg Client socket write hook is unavailable");
  const originalWrite = socket.write;
  const wrappedWrite = function (chunk, ...args) {
    const tags = frontendFrames(chunk);
    const bytes = asBuffer(chunk);
    writeObservations.push({
      kind: Buffer.isBuffer(chunk) ? "Buffer" : chunk?.constructor?.name ?? typeof chunk,
      byteLength: bytes?.length ?? null,
      prefixHex: bytes ? bytes.subarray(0, 5).toString("hex") : null,
      tags,
    });
    if (tags.length) {
      counters.socketWriteCalls += 1;
      counters.frontendTags.push(...tags);
    }
    return originalWrite.call(this, chunk, ...args);
  };
  socket.write = wrappedWrite;
  assert.strictEqual(socket.write, wrappedWrite, "socket.write hook did not attach to the connected socket");
  return { socket, wrappedWrite };
}
const originalPush = client._queryQueue.push;
client._queryQueue.push = function (...items) {
  counters.queuePushes += items.length;
  return originalPush.apply(this, items);
};
const originalPulse = client._pulseQueryQueue;
client._pulseQueryQueue = function (...args) {
  counters.pulseCalls += 1;
  return originalPulse.apply(this, args);
};
const originalQuery = client.query;
client.query = function (...args) {
  counters.queryCalls += 1;
  return originalQuery.apply(this, args);
};
assert.equal(client.connection._emitMessage, false, "Connection message observer should start disabled");
client.connection.on("message", message => {
  protocolEvents.push({
    name: message.name,
    status: message.name === "readyForQuery" ? message.status : null,
  });
});
assert.equal(client.connection._emitMessage, true, "Connection message hook did not activate");
client.on("error", error => clientErrors.push(error));

const tick = () => new Promise(resolve => setImmediate(resolve));
async function settle(expectedStatus) {
  await tick();
  assert.equal(client._txStatus, expectedStatus, "driver transaction status differs from Parser RFQ");
  assert.equal(client.readyForQuery, true, "driver did not return to ready state");
  assert(client._activeQuery === null || client._activeQuery === undefined, "driver retained an active query after RFQ");
  assert.equal(client._queryQueue.length, 0, "driver query queue did not drain");
  assert.equal(client._sentQueryQueue.length, 0, "driver sent-query queue did not drain");
}

async function waitUntil(predicate) {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    assert(Date.now() < deadline, "timed out waiting for the same-cycle ReadyForQuery");
    await new Promise(resolve => setTimeout(resolve, 1));
  }
}

function snapshot() {
  return {
    queryCalls: counters.queryCalls,
    queuePushes: counters.queuePushes,
    pulseCalls: counters.pulseCalls,
    socketWriteCalls: counters.socketWriteCalls,
    frontendTags: counters.frontendTags.length,
    writeObservations: writeObservations.length,
    protocolEvents: protocolEvents.length,
  };
}

function assertQueryCycle(before, expectedTags, expectedStatus) {
  assert.equal(counters.queryCalls - before.queryCalls, 1, "client.query call count mismatch");
  assert.equal(counters.queuePushes - before.queuePushes, 1, "_queryQueue.push count mismatch");
  assert(counters.pulseCalls - before.pulseCalls >= 2, "_pulseQueryQueue did not show enqueue and RFQ drain");
  const tags = counters.frontendTags.slice(before.frontendTags);
  assert.deepEqual(tags, expectedTags, "actual socket-write frame sequence mismatch: " + JSON.stringify(writeObservations.slice(before.writeObservations)));
  assert.equal(counters.socketWriteCalls - before.socketWriteCalls, expectedTags.length, "actual socket.write call count mismatch");
  const events = protocolEvents.slice(before.protocolEvents);
  const readyEvents = events.filter(event => event.name === "readyForQuery");
  assert.equal(readyEvents.length, 1, "query cycle must contain exactly one new ReadyForQuery");
  assert.equal(readyEvents[0].status, expectedStatus, "ReadyForQuery transaction status mismatch");
  return events.map(event => event.name);
}

let connected = false;
try {
  await client.connect();
  connected = true;
  await settle("I");
  assert(protocolEvents.some(event => event.name === "readyForQuery" && event.status === "I"),
    "startup ReadyForQuery was not observed");
  const socket = client.connection.stream;
  const socketHook = installSocketWriteHook(socket);

  let before = snapshot();
  const simple = await client.query("SELECT 1");
  await settle("I");
  const simpleEvents = assertQueryCycle(before, ["Q"], "I");
  assert.equal(simple.command, "SELECT");
  assert.equal(simple.rowCount, 1);
  assert.deepEqual(simple.rows, [{ value: 1 }]);
  assert.deepEqual(simpleEvents.slice(-4), ["rowDescription", "dataRow", "commandComplete", "readyForQuery"]);

  before = snapshot();
  const extended = await client.query({ text: "SELECT $1::int", values: [1], rowMode: "array" });
  await settle("I");
  const extendedEvents = assertQueryCycle(before, ["P", "B", "D", "E", "S"], "I");
  assert.equal(extended.command, "SELECT");
  assert.equal(extended.rowCount, 1);
  assert.deepEqual(extended.rows, [[1]]);
  assert.deepEqual(extendedEvents.slice(-6), [
    "parseComplete", "bindComplete", "rowDescription", "dataRow", "commandComplete", "readyForQuery",
  ]);

  for (const [sql, status, command] of [
    ["BEGIN", "T", "BEGIN"],
    ["SAVEPOINT a6_execute", "T", "SAVEPOINT"],
  ]) {
    before = snapshot();
    const result = await client.query(sql);
    await settle(status);
    assertQueryCycle(before, ["Q"], status);
    assert.equal(result.command, command);
  }

  before = snapshot();
  const readyBeforeError = protocolEvents.filter(event => event.name === "readyForQuery").length;
  await assert.rejects(client.query("SELECT 1 /* b32-error */"), error => error.code === "23514");
  assert.equal(counters.queryCalls - before.queryCalls, 1);
  assert.equal(counters.queuePushes - before.queuePushes, 1);
  assert.deepEqual(counters.frontendTags.slice(before.frontendTags), ["Q"]);
  const errorIndex = protocolEvents.findIndex((event, index) => index >= before.protocolEvents && event.name === "error");
  assert(errorIndex >= 0, "ErrorResponse was not observed");
  await waitUntil(() => protocolEvents.filter(event => event.name === "readyForQuery").length === readyBeforeError + 1);
  await settle("E");
  const errorEvents = protocolEvents.slice(before.protocolEvents).map(event => event.name);
  assert(errorEvents.indexOf("error") >= 0 && errorEvents.indexOf("error") < errorEvents.indexOf("readyForQuery"),
    "ErrorResponse must precede its same-cycle ReadyForQuery");
  assert.equal(counters.socketWriteCalls - before.socketWriteCalls, 1);

  for (const [sql, status, command] of [
    ["ROLLBACK TO SAVEPOINT a6_execute", "T", "ROLLBACK"],
    ["RELEASE SAVEPOINT a6_execute", "T", "RELEASE"],
    ["ROLLBACK", "I", "ROLLBACK"],
  ]) {
    before = snapshot();
    const result = await client.query(sql);
    await settle(status);
    assertQueryCycle(before, ["Q"], status);
    assert.equal(result.command, command);
  }

  assert.strictEqual(client.connection.stream, socketHook.socket, "Client changed socket after hook attachment");
  assert.equal(serverFailure, null, "controlled PostgreSQL peer failed");
  assert.deepEqual(clientErrors, [], "unexpected client transport error");
} finally {
  if (connected) {
    await client.end().catch(() => {});
  } else {
    client.connection?.stream?.destroy();
  }
  for (const socket of serverSockets) socket.destroy();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}

assert.equal(serverFailure, null, "controlled PostgreSQL peer failed");
console.log(JSON.stringify({
  test: "B3-2 5B runtime gate",
  runtime: {
    version: process.version,
    platform: process.platform,
    arch: process.arch,
    execPath: executablePath,
    execPathSha256: executableSha256,
  },
  packages: {
    pg: { version: pgPackage.version, entry: require.resolve("pg") },
    pgProtocol: { version: protocolPackage.version, entry: protocolEntry },
    sourceEvidence,
  },
  hooks: {
    queryCalls: counters.queryCalls,
    queuePushes: counters.queuePushes,
    pulseCalls: counters.pulseCalls,
    socketWriteCalls: counters.socketWriteCalls,
    frontendTags: counters.frontendTags,
    protocolEvents,
    finalTransactionStatus: "I",
    queuesEmpty: client._queryQueue.length === 0 && client._sentQueryQueue.length === 0
      && (client._activeQuery === null || client._activeQuery === undefined),
  },
}));
