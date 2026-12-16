import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";

for (const key of Object.keys(process.env)) {
  if (/^(?:PG.*|DATABASE_URL|DIRECT_URL)$/iu.test(key)) delete process.env[key];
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

const { serialize } = require("pg-protocol");
const now = () => performance.now();
const tick = () => new Promise(resolve => setImmediate(resolve));
const ms = { startup: 5000, cycle: 25000, recovery: 5000, work: 300000, end: 4000, force: 1000 };

// The peer only speaks a fixed, in-memory protocol transcript. No SQL executor.
const templates = {
  select: "SELECT 1",
  extended: "SELECT $1::int",
  begin: "BEGIN",
  save: "SAVEPOINT a6_execute",
  error: "SELECT 1 /* b32-error */",
  restore: "ROLLBACK TO SAVEPOINT a6_execute",
  reader: "SELECT 1",
  release: "RELEASE SAVEPOINT a6_execute",
  rollback: "ROLLBACK",
  commit: "COMMIT",
};
const transaction = ["begin", "commit"];
const recovery = ["begin", "save", "error", "restore"];
// Last column is the observer verdict, not a simulated driver's return value.
const vectors = [
  ["V01", ["select"], "success", "fragment"],
  ["V02", ["select"], "success", "coalesce"],
  ["V03", ["extended"], "success", "backpressure"],
  ["V04", ["begin"], "result_unknown", "early-rfq"],
  ["V05", ["begin"], "result_unknown", "duplicate-terminal"],
  ["V06", ["begin"], "result_unknown", "truncated"],
  ["V07", transaction, "result_unknown", "disconnect"],
  ["V08", transaction, "result_unknown", "deadline"],
  ["V09", ["select"], "result_unknown", "stray-rfq"],
  ["V10", [...recovery, "release", "rollback"], "success", "hold-E"],
  ["V11", [...recovery, "reader", "release", "rollback"], "success", "hold-T"],
  ["V12", transaction, "commit_rejected", "hold-I"],
  ["V13", transaction, "commit_returned_rollback", "rollback-tag"],
  ["V14", transaction, "result_unknown", "commit-tail-conflict"],
];

function requestFrames(op) {
  if (op !== "extended") return [serialize.query(templates[op])];
  return [
    serialize.parse({ text: templates.extended }), serialize.bind({ values: ["1"] }),
    serialize.describe({ type: "P" }), serialize.execute(), serialize.sync(),
  ];
}

function response(op, id) {
  const rows = [rowDescription(), dataRow(), commandComplete("SELECT 1")];
  switch (op) {
    case "select": return [...rows, ready("I")];
    case "reader": return [...rows, ready("T")];
    case "extended": return [backend("1"), backend("2"), ...rows, ready("I")];
    case "error": return [errorResponse(), ready("E")];
    case "save": return [commandComplete("SAVEPOINT"), ready("T")];
    case "restore": return [commandComplete("ROLLBACK"), ready("T")];
    case "release": return [commandComplete("RELEASE"), ready("T")];
    case "rollback": return [commandComplete("ROLLBACK"), ready("I")];
    case "begin": return [commandComplete("BEGIN"), ready("T")];
    case "commit":
      if (id === "V12") return [errorResponse(), ready("I")];
      if (id === "V13") return [commandComplete("ROLLBACK"), ready("I")];
      return [commandComplete("COMMIT"), ready("I")];
    default: assert.fail("unregistered peer operation");
  }
}

// Acceptance rules are separate from the peer's construction of the bytes.
function classify(op, before, terminal, status) {
  if (op === "commit" && before === "T" && status === "I") {
    if (terminal === "ROLLBACK") return "commit_returned_rollback";
    if (terminal === "23514") return "commit_rejected";
    if (terminal === "COMMIT") return "commit_success";
  }
  const rule = {
    begin: ["I", "BEGIN", "T"], save: ["T", "SAVEPOINT", "T"],
    error: ["T", "23514", "E"], restore: ["E", "ROLLBACK", "T"],
    reader: ["T", "SELECT 1", "T"], release: ["T", "RELEASE", "T"],
    rollback: ["T", "ROLLBACK", "I"], select: ["I", "SELECT 1", "I"],
    extended: ["I", "SELECT 1", "I"],
  }[op];
  if (rule && rule[0] === before && rule[1] === terminal && rule[2] === status) return "success";
  return null;
}

// Timers may wake early. Only the monotonic clock can expire a deadline.
function alarm(deadline, expire) {
  let timer;
  function arm() {
    const left = deadline - now();
    if (left <= 0) expire();
    else timer = setTimeout(arm, Math.ceil(left));
  }
  arm();
  return () => clearTimeout(timer);
}

async function bounded(promise, deadline, name) {
  const timeout = Promise.withResolvers();
  const cancel = alarm(deadline, () => timeout.reject(new Error(name)));
  try {
    const result = await Promise.race([promise, timeout.promise]);
    assert(now() < deadline, name);
    return result;
  } finally {
    cancel();
  }
}

function traceFor([id, plan, expected, vector]) {
  return { id, plan, expected, vector, actual: null, start: now(), startup: {},
    counts: { query: 0, push: 0, write: 0, pulse: 0, submit: 0, connections: 0, clientEnd: 0, connectionEnd: 0 },
    cycles: [], writes: [], peerFrames: [], chunks: [], messages: [], drains: [], barriers: [], denied: [],
    transport: [], close: {}, w0: null, firstDeviation: null };
}

async function exercise(trace) {
  const { id, plan, counts, close } = trace;
  // V09 has a valid, registered second SELECT pending when the stale RFQ arrives.
  const allowed = id === "V09" ? [...plan,"select"] : plan;
  const generation = Number(id.slice(1));
  const socket = new net.Socket(id === "V03" ? { writableHighWaterMark: 1 } : {});
  const failure = Promise.withResolvers();
  const closed = Promise.withResolvers();
  const forced = Promise.withResolvers();
  const peerClosed = Promise.withResolvers();
  const startup = Promise.withResolvers();
  const socketDrain = Promise.withResolvers();
  const firstChunk = Promise.withResolvers();
  const terminalSeen = Promise.withResolvers();
  const requestSeen = Promise.withResolvers();
  const hardStop = trace.start + ms.work;
  let peer, active, queued, state, failed, frozen, blockedAt, cancelCycle, held, currentChunk;
  let phase = "startup";
  let next = 0;
  let recoveryDeadline = hardStop;
  let inDispatch = false;
  let wire = Buffer.alloc(0);
  let authenticated = false;
  const baseline = () => ({ query: counts.query, push: counts.push, write: counts.write });
  const delta = before => Object.fromEntries(Object.entries(baseline()).map(([k,v]) => [k, v - before[k]]));
  const zeros = { query: 0, push: 0, write: 0 };
  const fail = err => {
    if (failed) return;
    failed = err;
    phase = "failed";
    socket.destroy();
    failure.reject(err);
  };
  // Keep assertion failures inside the async vector, never in an uncaughtEvent handler.
  const watch = fn => (...args) => {
    try { fn(...args); } catch (err) { fail(err); }
  };
  const wait = promise => Promise.race([promise, failure.promise]);
  failure.promise.catch(() => {});

  function unknown(reason) {
    if (frozen || failed) return;
    phase = "blocked";
    blockedAt = now();
    frozen = baseline();
    trace.w0 ??= blockedAt;
    trace.firstDeviation = { reason, at: blockedAt, cycle: active?.cycle ?? null };
    trace.actual = "result_unknown";
    trace.atBlock = { ...frozen };
    cancelCycle?.();
    close.forceAt = now();
    socket.destroy();
    forced.resolve();
  }

  function transport(event, detail = {}) {
    trace.transport.push({ event, at: now(), ...detail });
    if (phase === "startup") fail(new Error("early transport " + event));
    else if (phase !== "ending" && !frozen) unknown(event);
  }
  socket.on("error", watch(() => transport("socket-error")));
  socket.on("end", watch(() => transport("eof")));
  socket.on("close", watch(hadError => {
    Object.assign(close, { at: now(), hadError, same: client.connection.stream === socket, closed: socket.closed });
    transport("close");
    closed.resolve();
  }));
  socket.on("connect", () => { trace.startup.connected = true; });
  socket.on("drain", watch(() => {
    if (phase === "startup") return;
    const record = { source: "socket", at: now(), cycle: active?.cycle, needDrain: socket.writableNeedDrain,
      ...baseline(), pulse: counts.pulse };
    trace.drains.push(record);
    socketDrain.resolve(record);
  }));

  // Receive whole frontend frames independently of the client's write boundaries.
  const server = net.createServer(watch(s => {
    counts.connections++;
    if (peer) { s.destroy(); assert.fail("second connection"); }
    peer = s;
    s.setNoDelay(true);
    s.on("error", watch(() => { if (!frozen) fail(new Error("peer error")); }));
    s.on("close", () => peerClosed.resolve());
    s.on("data", watch(bytes => {
      wire = Buffer.concat([wire, bytes]);
      if (!authenticated) {
        if (wire.length < 4) return;
        const size = wire.readUInt32BE(0);
        assert(size >= 8 && size <= 65536);
        if (wire.length < size) return;
        assert.equal(wire.readUInt32BE(4), 196608);
        wire = wire.subarray(size);
        authenticated = true;
        s.write(authenticationResponse());
      }
      while (wire.length >= 5) {
        const size = wire.readUInt32BE(1) + 1;
        assert(size >= 5 && size <= 65536);
        if (wire.length < size) return;
        const frame = wire.subarray(0, size);
        wire = wire.subarray(size);
        const tag = String.fromCharCode(frame[0]);
        trace.peerFrames.push(tag);
        if (tag === "X") {
          assert(phase === "ending" && frame.equals(serialize.end()));
          s.end();
          continue;
        }
        assert(active && !frozen);
        const frames = requestFrames(active.op);
        assert(frame.equals(frames[active.received++]), "peer template mismatch");
        if (active.received === frames.length) respond(active);
      }
    }));
  }));
  server.on("error", fail);
  const listening = Promise.withResolvers();
  server.listen(0, "127.0.0.1", listening.resolve);
  let client;

  function respond(cycle) {
    const frames = response(cycle.op, id);
    const [c,z] = frames;
    cycle.receivedAt = now();
    if (cycle.op === "begin") {
      if (id === "V04") return peer.write(Buffer.concat([z,c]));
      if (id === "V05") return peer.write(Buffer.concat([c,c,z]));
      if (id === "V06") {
        trace.partial = { declared: c.length, sent: 7 };
        return peer.write(c.subarray(0, 7));
      }
    }
    if (cycle.op === "commit") {
      if (id === "V07") return peer.end();
      if (id === "V08") return;
      if (id === "V14") return peer.write(Buffer.concat([c, ready("T"), z]));
    }
    if (id === "V01") {
      held = Buffer.concat([c.subarray(7), ...frames.slice(1)]);
      trace.partial = { declared: c.length, sent: 7 };
      return peer.write(c.subarray(0,7));
    }
    if (id === "V03") {
      held = Buffer.concat(frames);
      requestSeen.resolve();
      return;
    }
    if (id === "V10" && cycle.op === "error" || id === "V11" && cycle.op === "restore"
      || id === "V12" && cycle.op === "commit") {
      held = z;
      return peer.write(c);
    }
    peer.write(Buffer.concat(frames));
  }

  function tail(status) {
    assert(client.connection.stream === socket);
    const evidence = { status: client.getTransactionStatus(), ready: client.readyForQuery,
      active: client._activeQuery != null, queued: client._queryQueue.length, sent: client._sentQueryQueue.length };
    assert.deepEqual(evidence, { status, ready: true, active: false, queued: 0, sent: 0 });
    return evidence;
  }

  // Only this post-data boundary can grant permission for the following command.
  function accept(cycle) {
    if (failed || frozen) return;
    assert(cycle === active);
    if (now() >= cycle.deadline) return unknown("deadline");
    const verdict = classify(cycle.op, cycle.before, cycle.terminal, cycle.rfq);
    if (!verdict) return unknown("commit-tail-conflict");
    try { cycle.tail = tail(cycle.rfq); } catch { return unknown("driver-conflict"); }
    if (now() >= cycle.deadline) return unknown("deadline");
    cancelCycle();
    cycle.acceptedAt = now();
    cycle.verdict = verdict;
    state = cycle.rfq;
    if (cycle.op === "restore") recoveryDeadline = hardStop;
    active = null;
    queued = null;
    phase = next === allowed.length ? "finished" : "idle";
    trace.actual = verdict;
    cycle.done.resolve();
  }

  function receive(message) {
    const { name, length } = message;
    if (phase === "startup") {
      if (name === "readyForQuery") {
        assert.equal(trace.startup.status,undefined);
        trace.startup.status = message.status;
        assert.equal(message.status,"I");
        startup.resolve();
      }
      return;
    }
    const cycle = active;
    const event = { cycle: cycle?.cycle ?? null, seq: (cycle ? ++cycle.seq : null),
      at: now(), chunk: currentChunk.index, name, length };
    if (name === "readyForQuery") event.status = message.status;
    if (name === "commandComplete") event.tag = message.text;
    if (name === "error") {
      assert(message.code === "23514" && message.message === "b32 controlled protocol error");
      event.code = message.code;
      event.label = message.message;
    }
    trace.messages.push(event);
    if (frozen || !cycle) {
      event.stray = true;
      return unknown(name === "readyForQuery" ? "stray-rfq" : "stray-message");
    }
    if (event.at >= cycle.deadline) return unknown("deadline");
    if (cycle.rfq) return unknown("duplicate-rfq");
    if (name === "commandComplete" || name === "error") {
      if (cycle.terminal) return unknown("duplicate-terminal");
      cycle.terminal = event.code ?? event.tag;
      cycle.terminalAt = event.at;
      if (name === "error") {
        trace.w0 ??= event.at;
        recoveryDeadline = Math.min(cycle.deadline,hardStop,trace.w0 + ms.recovery);
        cycle.deadline = recoveryDeadline;
        setDeadline(cycle);
      }
      if (held && ["V10","V11","V12"].includes(id)) terminalSeen.resolve();
    } else if (name === "readyForQuery") {
      if (!cycle.terminal) return unknown("early-rfq");
      cycle.rfq = message.status;
      cycle.rfqAt = event.at;
      if (cycle.op === "commit" && cycle.rfq !== "I") return unknown("commit-tail-conflict");
      setImmediate(watch(() => accept(cycle)));
    } else if (cycle.terminal || !["parseComplete","bindComplete","rowDescription","dataRow"].includes(name)) {
      unknown("unexpected-message");
    }
  }

  function setDeadline(cycle) {
    cancelCycle?.();
    cancelCycle = alarm(cycle.deadline, () => unknown("deadline"));
  }

  function installHooks() {
    const con = client.connection;
    assert(con.stream === socket);
    assert(!client.pipeline && !client.binary && !client.ssl && !client.connectionParameters.query_timeout);
    assert(Array.isArray(client._queryQueue) && Array.isArray(client._sentQueryQueue));
    assert.equal(con._emitMessage,false);
    con.on("message",watch(receive));
    assert.equal(con._emitMessage,true);
    client.on("error",watch(() => transport("client-error")));
    client.on("drain", () => {
      if (phase !== "startup") trace.drains.push({ source:"client", cycle:active?.cycle ?? null, at:now() });
    });
    socket.on("data",watch(bytes => {
      if (phase === "startup") return;
      currentChunk = { index: trace.chunks.length + 1, bytes: bytes.length, at: now(),
        before: trace.messages.length, cycle: active?.cycle ?? null };
      trace.chunks.push(currentChunk);
    }));

    const query = client.query;
    client.query = function (...args) {
      counts.query++;
      assert(inDispatch && active && !frozen && this === client);
      return query.apply(this,args);
    };
    const push = client._queryQueue.push;
    client._queryQueue.push = function (...args) {
      counts.push++;
      assert(inDispatch && !queued && args.length === 1 && !this.length);
      queued = args[0];
      assert.equal(queued.text,templates[active.op]);
      assert(!queued.name && !queued.rows && !queued.binary);
      const submit = queued.submit;
      queued.submit = function (connection) {
        counts.submit++;
        assert(inDispatch && this === queued && this === client._activeQuery && connection === con);
        assert(!client.readyForQuery && !client._sentQueryQueue.length && !client._queryQueue.length);
        return submit.call(this,connection);
      };
      return push.apply(this,args);
    };
    const pulse = client._pulseQueryQueue;
    client._pulseQueryQueue = function (...args) {
      if (phase !== "startup") counts.pulse++;
      if (this._queryQueue.length) {
        assert(inDispatch && this.readyForQuery && !this._sentQueryQueue.length);
        assert(this._queryQueue.length === 1 && this._queryQueue[0] === queued);
      }
      return pulse.apply(this,args);
    };
    for (const [obj,key] of [[client,"clientEnd"],[con,"connectionEnd"]]) {
      const end = obj.end;
      obj.end = function (...args) {
        counts[key]++;
        assert(phase === "ending" && !frozen && this === obj);
        return end.apply(this,args);
      };
    }
  }

  function installWriter() {
    const write = socket.write;
    socket.write = function (chunk,...args) {
      const bytes = asBuffer(chunk);
      counts.write++;
      const tag = bytes?.length ? String.fromCharCode(bytes[0]) : null;
      const entry = { cycle: active?.cycle ?? null, tag, bytes: bytes?.length, at: now(),
        corked: socket.writableCorked, needBefore: socket.writableNeedDrain };
      trace.writes.push(entry);
      assert(this === socket && this === client.connection.stream && !frozen);
      assert(bytes && bytes.length >= 5 && bytes.readUInt32BE(1) + 1 === bytes.length);
      if (phase === "ending") {
        assert(bytes.equals(serialize.end()) && now() < close.deadline);
      } else {
        assert(inDispatch && active && queued === client._activeQuery);
        assert(bytes.equals(requestFrames(active.op)[active.sent]), "outbound frame differs from registered template");
        if (now() >= active.deadline) {
          unknown("write-deadline");
          throw new Error("expired at write");
        }
        active.sent++;
      }
      const result = write.call(this,chunk,...args);
      entry.result = result;
      entry.needAfter = socket.writableNeedDrain;
      return result;
    };
  }

  // No raw Client calls in the scenarios. Registration is consumed before query().
  function gate(op) {
    const reason = frozen ? "irreversible" : phase !== "idle" || active ? "not-ready"
      : allowed[next] !== op ? "not-registered" : now() >= recoveryDeadline ? "expired" : null;
    if (reason) {
      trace.denied.push({ op, phase, reason, at:now(), cycle:active?.cycle ?? null });
      return null;
    }
    assert(!socket.destroyed && client.connection.stream === socket && !queued);
    assert(!client._queryQueue.length && !client._sentQueryQueue.length && !client._activeQuery);
    const cycle = { cycle: ++next, generation, pid: client.processID, op, before:state,
      templateSha256: sha256(templates[op]), sent:0, received:0, seq:0, start:now() };
    cycle.deadline = Math.min(cycle.start + ms.cycle, hardStop, recoveryDeadline);
    cycle.originalDeadline = cycle.deadline;
    const done = Promise.withResolvers();
    Object.defineProperty(cycle,"done",{ value:done });
    active = cycle;
    phase = "waiting";
    trace.cycles.push(cycle);
    setDeadline(cycle);
    const input = op === "extended" ? { text:templates[op], values:[1], rowMode:"array" } : templates[op];
    const before = baseline();
    inDispatch = true;
    try {
      assert(!frozen && now() < cycle.deadline);
      const result = client.query(input).then(
        value => { cycle.promise = "resolved"; return value; },
        error => { cycle.promise = "rejected"; return error; },
      );
      Object.defineProperty(cycle,"result",{ value:result });
    } finally {
      inDispatch = false;
    }
    cycle.delta = delta(before);
    assert.deepEqual(cycle.delta,{ query:1, push:1, write:op === "extended" ? 5 : 1 });
    return cycle;
  }

  function deny(op) {
    const before = baseline();
    assert.equal(gate(op),null);
    const attempt = trace.denied.at(-1);
    assert.equal(attempt.reason, frozen ? "irreversible" : "not-ready");
    attempt.delta = delta(before);
    assert.deepEqual(attempt.delta,zeros);
  }

  function release() {
    assert(held && !frozen && !peer.destroyed);
    peer.write(held);
    held = null;
  }

  async function windowFor(cycle) {
    const {op} = cycle;
    if (id === "V01" || id === "V06") {
      await firstChunk.promise;
      assert(trace.chunks[0].bytes < trace.partial.declared && trace.chunks[0].after === 0);
      if (id === "V01") release();
      else peer.end();
    }
    if (id === "V03") {
      const [drain] = await Promise.all([socketDrain.promise,requestSeen.promise]);
      await tick();
      assert.equal(socket.writableHighWaterMark,1);
      trace.highWaterMark = socket.writableHighWaterMark;
      assert.equal(trace.writes.length,5);
      assert(trace.writes.every(w => w.corked > 0 && w.result === false && w.needAfter));
      assert(!trace.writes[0].needBefore && !drain.needDrain && !socket.writableCorked);
      assert.deepEqual([drain.query,drain.push,drain.pulse,drain.write],[1,1,1,5]);
      trace.uncorked = socket.writableCorked === 0;
      trace.afterDrain = { ...baseline(), pulse:counts.pulse };
      assert.deepEqual(trace.afterDrain,{ query:1,push:1,write:5,pulse:1 });
      release();
    }
    const attempt = id === "V10" && op === "error" ? "restore"
      : id === "V11" && op === "restore" ? "reader"
      : id === "V12" && op === "commit" ? "rollback" : null;
    if (attempt) {
      await terminalSeen.promise;
      await tick();
      assert(cycle.terminal && !cycle.rfq && !frozen && phase === "waiting");
      deny(attempt);
      trace.barriers.push({ cycle:cycle.cycle, op, attempt, terminal:cycle.terminal, releasedAt:now() });
      release();
    }
  }

  async function drive(op) {
    const cycle = gate(op);
    assert(cycle, "permitted command rejected");
    await wait(Promise.race([forced.promise, (async () => {
      await windowFor(cycle);
      await cycle.done.promise;
    })()]));
    if (frozen) return;
    const result = await wait(bounded(cycle.result, cycle.deadline, "result handoff"));
    const events = trace.messages.filter(m => m.cycle === cycle.cycle);
    const select = ["select","reader","extended"].includes(op);
    assert.deepEqual(events.map(m => m.name),[
      ...(op === "extended" ? ["parseComplete","bindComplete"] : []),
      ...(select ? ["rowDescription","dataRow"] : []),
      cycle.terminal === "23514" ? "error" : "commandComplete","readyForQuery",
    ]);
    if (cycle.terminal === "23514") {
      assert.equal(cycle.promise,"rejected");
      assert.equal(result.code,"23514");
    } else {
      assert.equal(cycle.promise,"resolved");
      if (select) {
        assert.equal(result.command,"SELECT");
        assert.deepEqual(result.rows,op === "extended" ? [[1]] : [{ value:1 }]);
        assert.equal(result.rowCount,1);
      } else assert.equal(result.command,cycle.terminal);
    }
    if (id === "V09") {
      assert(phase === "idle" && allowed[next] === "select" && !active);
      trace.idleBeforeReplay = { phase, next:allowed[next], lastCycle:next };
      trace.replayAt = now();
      peer.write(ready("I"));
      await wait(bounded(forced.promise, cycle.deadline, "stray not seen"));
      assert(trace.messages.at(-1).stray && trace.messages.at(-1).cycle === null);
    }
  }

  async function shutDown() {
    if (frozen) {
      deny(id === "V09" ? "select" : "reader");
      if (id === "V08") {
        // The peer's withheld response may already be unsendable. Never claim receipt.
        trace.late = { at:now(), peerWritable:peer.writable, messagesBefore:trace.messages.length };
        if (peer.writable) peer.write(Buffer.concat(response("commit",id)));
      }
      close.deadline = blockedAt + ms.force;
      await wait(bounded(Promise.all([closed.promise,peerClosed.promise]),close.deadline,"force close"));
      await wait(bounded(active?.result,close.deadline,"forced handoff"));
      await tick();
      deny(id === "V09" ? "select" : "commit");
      assert(phase === "blocked" && socket.destroyed && close.same && close.closed);
      assert.equal(counts.clientEnd + counts.connectionEnd,0);
      trace.afterBlock = delta(frozen);
      assert.deepEqual(trace.afterBlock,zeros);
      if (trace.late) trace.late.received = trace.messages.length - trace.late.messagesBefore;
    } else {
      assert(phase === "finished" && !active && state === "I");
      phase = "ending";
      close.endAt = now();
      close.deadline = close.endAt + ms.end;
      try {
        const end = client.end().then(() => { close.endDoneAt = now(); });
        await wait(bounded(Promise.all([end,closed.promise,peerClosed.promise]),close.deadline,"normal close"));
        assert(close.endAt <= close.at && close.at <= close.endDoneAt && close.endDoneAt < close.deadline);
        assert(close.same && close.closed && close.hadError === false && socket.destroyed);
        assert.equal(counts.clientEnd,1);
        assert.equal(counts.connectionEnd,1);
        assert.deepEqual(trace.transport.map(e => e.event),["eof","close"]);
      } catch (err) {
        close.forceAt = now();
        socket.destroy();
        await bounded(closed.promise,close.forceAt + ms.force,"end fallback");
        throw err;
      }
    }
  }

  try {
    await wait(bounded(listening.promise, trace.start + ms.startup,"listen"));
    client = new pg.Client({
      host:"127.0.0.1", port:server.address().port, stream:socket, ssl:false, pipeline:false, binary:false,
      user:"b32_5b_protocol_probe", database:"b32_5b_protocol_probe", query_timeout:0, statement_timeout:20000,
    });
    installHooks();
    const connect = client.connect();
    // pg has synchronously attached its data listener between our two observers.
    socket.on("data",watch(() => {
      if (!currentChunk) return;
      currentChunk.after = trace.messages.length;
      firstChunk.resolve();
    }));
    await wait(bounded(Promise.all([connect,startup.promise]).then(tick),trace.start + ms.startup,"startup RFQ"));
    assert(trace.startup.connected && client.processID === 12345);
    trace.startup.tail = tail("I");
    installWriter();
    phase = "idle";
    state = "I";
    for (const op of plan) {
      await drive(op);
      if (frozen) break;
    }
    await shutDown();
    if (failed) throw failed;
    validate(trace);
  } finally {
    cancelCycle?.();
    if (!socket.destroyed) socket.destroy();
    peer?.destroy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
  if (failed) throw failed;
  trace.pass = true;
}

function validate(t) {
  const { id, counts, cycles, messages, chunks, writes } = t;
  const unknown = t.expected === "result_unknown";
  assert.equal(t.actual,t.expected);
  assert.equal(counts.connections,1);
  assert.deepEqual(cycles.map(c => c.op),t.plan);
  for (const k of ["query","push","submit"]) assert.equal(counts[k],cycles.length);
  const tags = t.plan.flatMap(op => op === "extended" ? [..."PBDES"] : ["Q"]);
  if (!unknown) tags.push("X");
  assert.equal(counts.write,tags.length);
  assert.deepEqual(writes.map(w => w.tag),tags);
  assert.deepEqual(t.peerFrames,tags);
  assert(writes.every(w => typeof w.result === "boolean"));
  assert(cycles.every(c => c.received === c.sent && c.sent === c.delta.write));
  assert.equal(cycles.filter(c => c.acceptedAt).length,cycles.length - Number(unknown && id !== "V09"));
  if (unknown) {
    const reason = { V06:"eof", V07:"eof" }[id] ?? t.vector;
    assert.equal(t.firstDeviation.reason,reason);
    assert(t.close.at >= t.close.forceAt && t.close.at < t.close.deadline);
    if (id !== "V09") assert(!cycles.at(-1).acceptedAt);
    assert(t.denied.length >= 2);
  }
  const last = cycles.at(-1);
  assert.equal(counts.pulse, cycles.length + messages.filter(m => m.name === "readyForQuery").length);
  if (id === "V01") {
    assert(chunks.length >= 2 && chunks[0].after === 0);
    const frameEnd = messages[0].chunk;
    assert(frameEnd > 1 && messages[0].name === "rowDescription");
    const bytes = n => chunks.slice(0,n).reduce((sum,c) => sum + c.bytes,0);
    assert(bytes(frameEnd-1) < t.partial.declared && bytes(frameEnd) >= t.partial.declared);
  }
  if (id === "V02") {
    assert.equal(chunks.length,1);
    assert.equal(chunks[0].bytes,Buffer.concat(response("select",id)).length);
    assert.equal(chunks[0].after - chunks[0].before,4);
  }
  if (id === "V03") {
    assert.deepEqual(t.drains.map(d => d.source),["socket","client"]);
    assert(t.uncorked && t.drains[0].at < messages[0].at);
    assert.equal(counts.pulse,2); // submission, then pg's empty-queue pulse on RFQ
  }
  if (id === "V04") {
    assert.deepEqual(messages.map(m => m.name),["readyForQuery","commandComplete"]);
    assert(messages[1].stray);
    assert.equal(last.promise,"resolved");
  }
  if (id === "V05") assert.deepEqual(messages.slice(0,2).map(m => m.tag),["BEGIN","BEGIN"]);
  if (id === "V06") {
    assert.equal(messages.length,0);
    assert.equal(chunks.reduce((sum,c) => sum+c.bytes,0),t.partial.sent);
    assert(t.partial.sent < t.partial.declared);
  }
  if (id === "V07" || id === "V08") assert.equal(last.seq,0);
  if (id === "V08") assert(last.receivedAt && t.firstDeviation.at >= last.deadline);
  if (id === "V09") assert(last.acceptedAt <= t.replayAt && messages.at(-1).status === "I");
  if (["V10","V11","V12"].includes(id)) {
    assert.equal(t.barriers.length,1);
    assert.equal(t.denied.length,1);
    const { cycle, releasedAt, attempt } = t.barriers[0];
    const c = cycles[cycle-1];
    assert(c.terminalAt <= t.denied[0].at && t.denied[0].at <= releasedAt);
    assert(releasedAt <= c.rfqAt && c.rfqAt <= c.acceptedAt);
    if (id !== "V12") assert(cycles[cycle].op === attempt && cycles[cycle].start >= c.acceptedAt);
    else assert.equal(c.verdict,"commit_rejected");
  }
  if (id === "V14") {
    assert.deepEqual(messages.filter(m => m.cycle === last.cycle).map(m => m.tag ?? m.status),["COMMIT","T","I"]);
    assert(messages.at(-1).stray);
  }
}

console.log(JSON.stringify({ test:"B3-2 5B runtime gate", runtime:{ ...target, execPath:executablePath,
  execPathSha256:executableSha256 }, packages:{ pg:pgPackage.version, pgProtocol:protocolPackage.version, sourceEvidence }, ms }));
let passed = 0;
for (const vector of vectors) {
  const trace = traceFor(vector);
  try {
    await exercise(trace);
    passed++;
  } catch (err) {
    trace.pass = false;
    trace.firstDeviation ??= { reason:"assertion-or-hook", at:now() };
    trace.failure = { type:err.name, code:err.code, location:err.stack?.match(/test-b32-5b-runtime\.mjs:\d+:\d+/u)?.[0] };
    process.exitCode = 1;
  }
  console.log(JSON.stringify(trace));
}
console.log(JSON.stringify({ test:"5B-1", passed, required:vectors.length }));
