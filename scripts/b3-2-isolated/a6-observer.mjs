import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createPeerTemplates, createTemplates } from './a6-templates.mjs'

const require = createRequire(import.meta.url)
const pg = require('pg')
const { serialize } = require('pg-protocol')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const now = () => performance.now()
const host = '127.0.0.1'
const locked = {
  'pg/lib/client.js': 'ad6aa93c26b0bf26db1f2ebe74216212790a04c41af5585c63760f9fa8322a32',
  'pg/lib/query.js': 'ecf885185f0ad8b82c680a184d65bc08462fd2adee047218268c35dade9f8913',
  'pg/lib/connection.js': 'f93e914bf408657f2301393489da561a5a464e9c30f4f51b681b18a21a5f1c84',
  'pg/lib/result.js': '6d7193da53f8557600a065e4356626026e8c5baf12c477dc19e439d8f204225c',
  'pg-protocol/dist/index.js': 'e7a99ac02633393d8c3ef16cd6385b8246100d28c838b02420844068429a46c9',
  'pg-protocol/dist/parser.js': '6f841aabda7240df44e1b08bbe8e202502ead969576c1ecc17311af48f57f2ef',
  'pg-protocol/dist/serializer.js': '0c81a499cd210334e14bc65ee514b2ecf842588e27533f5e9a461f914d0b9623',
}
let baseline, serial = 0
function ordered(fn, arity, ...tokens) {
  assert.equal(fn.length, arity)
  const body = Function.prototype.toString.call(fn)
  let pos = -1
  for (const token of tokens) {
    pos = body.indexOf(token, pos + 1)
    assert.ok(pos >= 0, `missing pg hook ${token}`)
  }
  return sha(body)
}
export async function provenance() {
  const { version, platform, arch } = process
  assert.deepEqual([version, platform, arch], ['v22.23.5', 'linux', 'x64'])
  const execPath = await realpath(process.execPath)
  const evidence = { version, platform, arch, execPath, executableSha256: sha(await readFile(execPath)), modules: {}, sources: {} }
  for (const [name, expected] of [['pg', '8.23.1'], ['pg-protocol', '1.16.1']]) {
    const entry = await realpath(require.resolve(name))
    const root = path.dirname(path.dirname(entry))
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
    assert.equal(pkg.version, expected)
    evidence.modules[name] = { entry, root, version: pkg.version }
  }
  assert.equal(createRequire(evidence.modules.pg.entry).resolve('pg-protocol'), evidence.modules['pg-protocol'].entry)
  for (const [label, expected] of Object.entries(locked)) {
    const [name, ...parts] = label.split('/')
    const file = await realpath(path.join(evidence.modules[name].root, ...parts))
    const digest = sha(await readFile(file))
    assert.equal(digest, expected, label)
    evidence.sources[label] = { file, digest }
  }
  const c = new pg.Client({ ssl: false, pipeline: false })
  evidence.hooks = {
    query: ordered(c.query, 3, '_queryQueue.push(query)', '_pulseQueryQueue()'),
    pulse: ordered(c._pulseQueryQueue, 0, '_queryQueue.shift()', 'readyForQuery = false', 'activeQuery.submit('),
    submit: ordered(pg.Query.prototype.submit, 1, 'this.requiresPreparation()', 'this.prepare(', 'connection.query('),
    parser: ordered(c.connection.attachListeners, 1, 'parse(stream', "this.emit('message'", 'this.emit(eventName'),
    send: ordered(c.connection._send, 1, 'writable', 'stream.write('),
    ready: ordered(c._handleReadyForQuery, 1, '_txStatus', '_pulseQueryQueue('),
    error: ordered(c._handleErrorMessage, 1, '_activeQuery', 'handleError('),
  }
  c.connection.stream.destroy()
  baseline ??= structuredClone(evidence)
  assert.deepEqual(evidence, baseline)
  return evidence
}

const gate = new Set([
  'gate_enter', 'gate_done', 'gate_head_source_ok', 'gate_3_empty', 'gate_4_phase_check', 'gate_5_seal_read',
  'gate_5_decl_count_mismatch', 'gate_6_enter', 'gate_6_evidence_missing', 'gate_6_scope_check',
  'gate_6_scope_mismatch', 'gate_6_scope_pass', 'gate_7_enter', 'gate_7_read_finalization',
  ...['main', 'alt'].flatMap(table => ['count', 'read', 'count_deleted'].map(action => `gate_7_${action}_${table}`)),
])
const prepare = new Set(['prepare_repeat', 'prepare_plan_bound_check', 'prepare_seal_read', 'prepare_plan_insert'])
const commitNotice = 'b32_a3_commit_update_verified'
function check(ok, reason) { if (!ok) throw new Error(reason) }
function noticeAllowed(message, cycle) {
  const { text, spec: { proofOid, binding } } = cycle
  const [name] = message.split(' ')
  if (name === commitNotice) return name === message && /\bb3_2_operation_fixture_commit_probe\b/i.test(text.replaceAll('"', ''))
  if (prepare.has(name)) return name === message && /b3_2_ordinary_prepare_fixture/.test(text)
  if (name === 'mirror_append_one') return name === message && /append_extra_plan/.test(text)
  if (/^(execute_row_count|execute_counted|row_before|row_after|consumed_one|finalized_one)$/.test(name)) {
    return /b3_2_ordinary_execute_fixture/.test(text) && /^[12] (one|zero|unexpected) [a-z_]+$/.test(message.slice(name.length + 1)) && message.endsWith(` ${binding}`) && ['main', 'alt'].includes(binding)
  }
  if (!/^SET CONSTRAINTS\b/i.test(text) && !/^COMMIT$/i.test(text)) return false
  if (name === 'scope_read_enter' || name === 'scope_read_done') return message === `${name} read t t`
  return gate.has(name) && /^[1-9]\d*$/.test(proofOid) && Number(proofOid) <= 4294967295 && message === `${name} ${proofOid} t t t f`
}
function frontend(text, values) {
  if (!values.length) return [serialize.query(text)]
  return [serialize.parse({ text }), serialize.bind({ values }), serialize.describe({ type: 'P', name: '' }), serialize.execute(), serialize.sync()]
}
function accept(c, msg, frame) {
  const { spec, result, record } = c
  const name = msg.name
  check(!result.status, 'after_rfq')
  if (name === 'parameterStatus') {
    check(/^SET\b/i.test(c.text) && Object.hasOwn(spec.parameters, msg.parameterName) &&
      ({ TimeZone: 'UTC', DateStyle: 'ISO, YMD', client_encoding: 'UTF8', bytea_output: 'hex', client_min_messages: 'notice' })[msg.parameterName] === msg.parameterValue &&
      spec.parameters[msg.parameterName] === msg.parameterValue && !c.parameters.has(msg.parameterName), 'parameter')
    c.parameters.add(msg.parameterName)
    frame.parameter = [msg.parameterName, msg.parameterValue]
    return
  }
  if (name === 'readyForQuery') {
    check((result.tag || result.error) && msg.status === spec.status && msg.length === 5, 'rfq')
    check(result.notices.length === spec.notices.length, 'missing_notice')
    frame.status = result.status = msg.status
    return
  }
  check(!result.tag && !result.error, 'after_terminal')
  if (name === 'notice') {
    check(msg.severity === 'NOTICE' && msg.code === '00000' && msg.message === spec.notices[result.notices.length] && noticeAllowed(msg.message, c), 'notice')
    result.notices.push(msg.message)
    frame.notice = msg.message
    return
  }
  if (name === 'error') {
    check(spec.error && msg.severity === 'ERROR' && msg.code === spec.error.code &&
      (spec.error.message ? msg.message === spec.error.message : msg.code === '42501'), 'error_response')
    frame.error = result.error = { code: msg.code, ...(spec.error.message ? { message: spec.error.message } : {}) }
    return
  }
  if (c.prefix.length) {
    check(name === c.prefix.shift(), 'extended_order')
    return
  }
  if (name === 'rowDescription') {
    check(!result.fields.length && msg.fields.length > 0 && msg.fields.every(f => f.format === 'text'), 'description')
    result.fields = msg.fields.map(field => ({ ...field }))
    record.fields = result.fields.map(({ name, dataTypeID, format }) => ({ name, dataTypeID, format }))
  } else if (name === 'dataRow') {
    check(result.fields.length && msg.fields.length === result.fields.length && msg.fields.every(v => v === null || typeof v === 'string'), 'data_row')
    check(msg.length === 6 + msg.fields.reduce((n, v) => n + 4 + (v === null ? 0 : Buffer.byteLength(v)), 0), 'data_length')
    result.rows.push(msg.fields.slice())
    frame.nulls = msg.fields.flatMap((v, i) => v === null ? [i] : [])
  } else if (name === 'commandComplete') {
    const rolled = c.command === 'COMMIT' && msg.text === 'ROLLBACK'
    check(rolled || (!spec.error && (typeof spec.tag === 'string' ? spec.tag === msg.text : spec.tag.test(msg.text))), 'command_tag')
    check(msg.length === 5 + Buffer.byteLength(msg.text), 'command_length')
    if (c.command === 'SELECT') check(result.fields.length && msg.text === `SELECT ${result.rows.length}`, 'row_count')
    else check(!result.fields.length && msg.text === (rolled ? 'ROLLBACK' : c.command), 'control_tag')
    frame.tag = result.tag = msg.text
  } else throw new Error('unexpected_message')
}

// There is no exported raw client or reconnect facility. Only the private peer can inject faults.
export async function observe(config, evidence = []) {
  if (!baseline) await provenance()
  return connect(config, evidence)
}
const registrations = new WeakMap()
async function connect(config, evidence, fault = {}, peerMode = false) {
  const matchTemplate = peerMode ? createPeerTemplates() : createTemplates(config)
  const { deadline, port, user, password, database } = config
  assert.equal(config.host, host)
  assert.ok(Number.isFinite(deadline) && deadline > now() && Number(port) > 0 && user && database)
  const socket = new net.Socket(fault.backpressure ? { writableHighWaterMark: 1 } : {})
  const client = new pg.Client({ host, port, user, password, database, stream: socket, ssl: false, pipeline: false,
    binary: false, query_timeout: false, options: '-c statement_timeout=20000' })
  const con = client.connection, queue = client._queryQueue, sent = client._sentQueryQueue
  assert.ok(!client.pipeline && !client.binary && !client.connectionParameters.query_timeout && !client.ssl && con.stream === socket)
  const generation = ++serial
  if (peerMode) {
    fault.invalidate = () => registrations.set(socket, { ...binding, generation: generation - 1 })
    fault.swap = () => { con.stream = new net.Socket().destroy() }
  }
  const counts = { query: 0, push: 0, write: 0 }
  const log = { generation, counts, cycles: [], close: {}, started: now(), deadline }
  evidence.push(log)
  const startup = Promise.withResolvers(), exit = Promise.withResolvers()
  let state, cycle, timer, failure, closing = false, sealed = false, initial = false, authenticated = false
  let seq = 0, remainder = Buffer.alloc(0), recovery = Infinity, savepoint
  let binding, ordinal = 0, pendingDrain
  function registered(c) {
    return binding && registrations.get(socket) === binding && registrations.get(client) === binding &&
      binding.client === client && client.connection === con && binding.socket === socket && con.stream === socket &&
      binding.pid === client.processID && log.pid === binding.pid && binding.generation === generation && log.generation === generation &&
      c === cycle && c.binding === binding && c.record.generation === generation && c.record.pid === binding.pid &&
      c.record.cycle === ordinal && log.cycles.length === ordinal && log.cycles.at(-1) === c.record
  }
  function stop(reason) {
    if (failure) return
    clearTimeout(timer)
    const classification = closing ? 'close_failed' : 'result_unknown'
    failure = new Error(classification)
    log.failure = { classification, reason: /^[a-z_]{1,60}$/.test(reason) ? reason : 'hook_failure', time: now(), counts: { ...counts } }
    socket.destroy()
    if (!state) startup.reject(failure)
    cycle?.pending.reject(failure)
  }
  function arm(end) {
    clearTimeout(timer)
    const tick = () => {
      if (now() >= end) stop('timeout')
      else timer = setTimeout(tick, Math.ceil(end - now()))
    }
    tick()
  }
  function empty() {
    return !pendingDrain && !socket.writableNeedDrain && con === client.connection && con.stream === socket && client._queryQueue === queue && client._sentQueryQueue === sent &&
      !queue.length && !sent.length && !client._activeQuery && !client._getActiveQuery() && client.readyForQuery === true &&
      socket.remoteAddress === host && socket.remotePort === Number(port) && socket.write === observedWrite && socket.writable && !socket.destroyed && !remainder.length
  }
  function live() {
    check(!failure && cycle && now() < cycle.end, 'inactive')
    check(registered(cycle), 'generation')
    return cycle
  }
  const originalQuery = client.query, push = queue.push, pulse = client._pulseQueryQueue, write = socket.write
  client.query = function (query, callback) {
    counts.query++
    const c = live()
    check(this === client && query === c.query && empty() && !c.record.order.length, 'query')
    c.record.order.push('query')
    return originalQuery.call(this, query, callback)
  }
  queue.push = function (q) {
    counts.push++
    const c = live()
    check(this === queue && arguments.length === 1 && q instanceof pg.Query && q.text === c.text && q.values === c.spec.values &&
      !q.name && !q.rows && !q.binary && !c.object && empty() && c.record.order.join() === 'query', 'push')
    c.object = q
    c.record.order.push('push')
    const submit = q.submit
    q.submit = function (connection) {
      check(live() === c && connection === con && this === q && client._activeQuery === q && !client.readyForQuery &&
        !sent.length && !queue.length && c.record.order.join() === 'query,push,pulse', 'submit')
      c.record.order.push('submit')
      return submit.call(this, connection)
    }
    return push.call(this, q)
  }
  client._pulseQueryQueue = function () {
    if (queue.length) {
      const c = live()
      check(this === client && queue.length === 1 && queue[0] === c.object && !sent.length && !client._activeQuery && client.readyForQuery === true, 'pulse')
      c.record.order.push('pulse')
    }
    return pulse.call(this)
  }
  // net.Socket.connect restores the prototype write method. Reattach before pg's startup write.
  socket.once('connect', () => { socket.write = observedWrite })
  function observedWrite(bytes, ...args) {
    if (failure) return false
    if (!state) return write.call(this, bytes, ...args)
    if (closing && bytes.equals(serialize.end()) && !log.close.terminate) {
      log.close.terminate = true
      return write.call(this, bytes, ...args)
    }
    const c = live(), r = c.record
    check(this === socket && client._activeQuery === c.object && r.order[3] === 'submit' && bytes.length === bytes.readUInt32BE(1) + 1 &&
      c.out[r.writes.length]?.equals(bytes) && !args.length, 'write')
    const item = { type: String.fromCharCode(bytes[0]), at: now() }
    r.writes.push(item)
    const data = fault.partial ? bytes.subarray(0, 3) : bytes
    if (fault.backpressure && ordinal === 1) socket.cork()
    check(now() < c.end, 'write_deadline')
    counts.write++
    if (fault.throwWrite) throw new Error('write_exception')
    const ok = write.call(socket, data, err => {
      item.callback = now()
      if (err) stop('write_callback')
    })
    item.returned = ok
    if (!ok) {
      check(!pendingDrain || pendingDrain.c === c, 'drain_overlap')
      pendingDrain ??= { c, socket, generation, cycle: ordinal }
      r.drainPending = true
    }
    if (fault.backpressure && ordinal === 1) socket.uncork()
    return ok
  }
  socket.on('drain', function () {
    if (!state || failure || closing) return
    const ticket = pendingDrain, origin = this
    const resume = () => {
      if (failure) return
      try {
        check(ticket && ticket === pendingDrain && ticket.socket === origin && origin === socket &&
          ticket.generation === generation && ticket.cycle === ordinal && ticket.c === live() && !socket.writableNeedDrain, 'drain_identity')
        const c = ticket.c
        pendingDrain = undefined
        c.record.drainPending = false
        c.record.drain = now()
        if (c.result.status) finish(c)
      } catch (error) { stop(error.message) }
    }
    // The peer can hold delivery of a real drain to reproduce RFQ-before-drain.
    if (fault.holdDrain && ticket) {
      ticket.c.record.drainObserved = now()
      fault.release = resume
    } else resume()
  })
  client.on('error', () => stop('driver'))
  socket.on('error', () => stop('socket'))
  socket.on('end', () => { log.close.eof = now(); if (!closing) stop(remainder.length ? 'truncated' : 'disconnect') })
  socket.on('close', hadError => {
    log.close.clean = !hadError && con.stream === socket && !fault.missingClose
    log.close.at = now()
    if (!closing || !log.close.clean) stop('close')
    exit.resolve()
  })
  con.on('message', msg => {
    if (failure) return
    try {
      if (!state) {
        check(!initial, 'startup_duplicate')
        if (msg.name === 'authenticationOk') { check(!authenticated, 'auth_repeat'); authenticated = true }
        else if (msg.name === 'readyForQuery') {
          check(authenticated && msg.status === 'I' && client.processID > 0, 'startup_rfq')
          initial = true
          log.pid = client.processID
          binding = Object.freeze({ client, socket, generation, pid: log.pid })
          registrations.set(client, binding)
          registrations.set(socket, binding)
          log.initial = { status: msg.status, at: now() }
        } else check(['authenticationSASL', 'authenticationSASLContinue', 'authenticationSASLFinal', 'authenticationMD5Password', 'backendKeyData', 'parameterStatus'].includes(msg.name), 'startup_message')
        return
      }
      const c = live()
      check(c.record.generation === generation && c.record.writes.length === c.out.length, 'generation')
      const frame = { seq: ++seq, at: now(), name: msg.name, length: msg.length }
      c.record.frames.push(frame)
      accept(c, msg, frame)
      if (msg.name === 'error') {
        c.record.w0 = frame.at
        recovery = c.end = Math.min(c.end, frame.at + 5000)
        arm(c.end)
      }
    } catch (e) { stop(e.message) }
  })
  // Count complete wire frames independently. A trailing partial message invalidates an otherwise valid RFQ.
  const emit = socket.emit
  socket.emit = function (event, ...args) {
    if (event !== 'data') return emit.call(this, event, ...args)
    if (failure) return true
    try {
      check(!state || !!cycle, 'idle_frame')
      const bytes = Buffer.concat([remainder, args[0]])
      let offset = 0, complete = 0
      while (offset + 5 <= bytes.length) {
        const length = bytes.readInt32BE(offset + 1)
        check(length >= 4 && length <= 2 ** 21, 'frame_length')
        if (offset + length + 1 > bytes.length) break
        complete++
        offset += length + 1
      }
      remainder = bytes.subarray(offset)
      const before = seq
      cycle?.record.chunks.push({ bytes: args[0].length, complete, remainder: remainder.length })
      const handled = emit.call(this, event, ...args)
      if (failure) return handled
      if (!state && initial) {
        check(empty() && client.getTransactionStatus() === 'I' && now() < loginEnd, 'initial_tail')
        clearTimeout(timer)
        state = 'I'
        startup.resolve()
      } else if (state) {
        check(seq - before === complete, 'parser_count')
        if (cycle.result.status) finish(live())
      }
      return handled
    } catch (e) { stop(e.message); return true }
  }
  function finish(c) {
    check(registered(c), 'generation')
    if (pendingDrain) {
      check(pendingDrain.c === c && !remainder.length, 'drain_tail')
      c.record.rfqPendingDrain = now()
      return
    }
    const { result, record, callback, command } = c
    check(empty() && client.getTransactionStatus() === result.status && callback && Boolean(callback.error) === Boolean(result.error), 'tail')
    if (result.error) check(callback.error.code === result.error.code, 'driver_error')
    else {
      check(!Array.isArray(callback.data) && callback.data.fields.length === result.fields.length, 'driver_fields')
      assert.deepEqual(callback.data.fields.map(field => ({ ...field })), result.fields, 'fields')
      assert.deepEqual(callback.data.rows, result.rows, 'rows')
      if (command === 'SELECT') check(callback.data.rowCount === result.rows.length, 'driver_count')
    }
    check(now() < c.end, 'tail_deadline')
    state = result.status
    if (command === 'SAVEPOINT' && !result.error) savepoint = c.text.split(/\s+/).at(-1)
    if (command === 'RELEASE' || state === 'I') savepoint = undefined
    if (state !== 'E') recovery = Infinity
    if (command === 'COMMIT') {
      result.classification = result.error ? 'commit_rejected' : result.tag === 'ROLLBACK' ? 'commit_returned_rollback' : 'committed'
      sealed = result.classification !== 'committed' || user !== 'b3_2_migrator'
    }
    if (command === 'ROLLBACK' && state === 'I') sealed = true
    record.tail = { status: state, active: false, queue: queue.length, sent: sent.length, at: now(), classification: result.classification }
    clearTimeout(timer)
    cycle = undefined
    if (state === 'E') arm(recovery)
    if (result.classification === 'commit_returned_rollback') c.pending.reject(new Error(result.classification))
    else c.pending.resolve(result)
  }
  async function run(sql, options = {}) {
    check(!failure && !sealed && !closing && !cycle && empty(), 'dispatch_closed')
    const text = sql
    if (state === 'E') check(/^ROLLBACK(?: TO (?:SAVEPOINT )?\w+)?$/i.test(text), 'aborted')
    const spec = { values: [], parameters: {}, notices: [], ...options }
    let templateId
    try {
      check(Array.isArray(spec.values), 'unregistered_template')
      spec.values = Object.freeze([...spec.values])
      templateId = matchTemplate(text, spec.values, state)
    } catch {
      log.preDispatch = { reason: 'unregistered_template', counts: { ...counts } }
      throw new Error('pre_dispatch_rejected')
    }
    check(!/[;\0]|--|\/\*/.test(text), 'single_statement')
    const ddl = user === 'b3_2_migrator' && state === 'T' && /^(GRANT|REVOKE|CREATE FUNCTION|DROP FUNCTION|DROP SCHEMA)\b/i.exec(text)
    const command = ddl ? ddl[1].toUpperCase() : /^SET\s+CONSTRAINTS\b/i.test(text) ? 'SET CONSTRAINTS' : text.split(/\s/)[0].toUpperCase()
    const to = /^ROLLBACK TO (?:SAVEPOINT )?(\w+)$/i.exec(text)
    check(ddl || ['BEGIN', 'SET', 'SELECT', 'SET CONSTRAINTS', 'SAVEPOINT', 'RELEASE', 'ROLLBACK', 'COMMIT'].includes(command), 'command')
    check(command === 'SELECT' || !spec.values.length, 'simple_control')
    if (command === 'SAVEPOINT') check(!savepoint && /^SAVEPOINT \w+$/i.test(text), 'savepoint')
    if (command === 'RELEASE') check(savepoint && /^RELEASE (?:SAVEPOINT )?(\w+)$/i.exec(text)?.[1] === savepoint, 'release')
    if (command === 'ROLLBACK') check(to || /^ROLLBACK$/i.test(text), 'rollback')
    if (command === 'COMMIT') check(/^COMMIT$/i.test(text), 'commit')
    check(spec.values.every(v => v === null || typeof v === 'string'), 'binding_type')
    if (state === 'E') check(command === 'ROLLBACK' && (to ? to[1] === savepoint : /^ROLLBACK$/i.test(text)), 'aborted')
    if (state === 'I') check(['BEGIN', 'SELECT', 'SET'].includes(command), 'idle')
    else check(command !== 'BEGIN', 'nested_begin')
    if (to) check(to[1] === savepoint, 'savepoint')
    if (/b3_2_operation_fixture_commit_probe\b/i.test(text)) check(spec.notices.length === 1 && spec.notices[0] === commitNotice, 'probe_notice')
    const endTx = command === 'COMMIT' || (command === 'ROLLBACK' && !to)
    const expected = endTx ? 'I' : spec.error ? (state === 'I' ? 'I' : 'E') : command === 'BEGIN' || to ? 'T' : state
    check(spec.status === expected, 'expected_status')
    const start = now(), end = Math.min(deadline, recovery, start + (fault.timeout ?? 25000))
    if (start >= end) { stop('deadline'); throw failure }
    const record = { generation, pid: log.pid, cycle: ++ordinal, templateId, template: sha(text), parent: savepoint ?? null,
      xid: spec.xid == null ? null : String(spec.xid), state, start, end, order: [], writes: [], frames: [], chunks: [],
      types: spec.values.map(v => v === null ? 'null' : 'text') }
    const query = { text, values: spec.values, rowMode: 'array', types: { getTypeParser: () => value => value } }
    const c = { binding, query, text, spec, command, record, end, pending: Promise.withResolvers(), parameters: new Set(),
      out: frontend(text, spec.values), prefix: spec.values.length ? ['parseComplete', 'bindComplete'] : [],
      result: { rows: [], fields: [], notices: [] } }
    log.cycles.push(record)
    cycle = c
    if (fault.stale) registrations.set(socket, { ...binding, generation: generation - 1 })
    if (!registered(c) || !empty() || failure || sealed || closing || now() >= end || client.getTransactionStatus() !== state) {
      log.preDispatch = { reason: 'generation', counts: { ...counts } }
      cycle = undefined
      sealed = true
      throw new Error('pre_dispatch_rejected')
    }
    arm(end)
    try {
      const callback = (error, data) => {
        if (failure) return
        if (!registered(c) || c.callback) return stop('callback')
        record.callback = now()
        c.callback = { error, data }
      }
      if (fault.replay && ordinal === 1) fault.previous = callback
      client.query(query, callback)
      check(record.writes.length === c.out.length, `short_send_${record.order.join('_')}`)
    } catch (e) { stop(e.message) }
    return c.pending.promise
  }
  async function close() {
    if (failure) { await forcedExit(); throw failure }
    check(!closing && !cycle && state === 'I' && empty(), 'unsafe_close')
    closing = true
    log.close.request = now()
    const end = now() + 4000
    arm(end)
    const done = client.end().then(() => { log.close.end = now() })
    try {
      await Promise.race([Promise.all([done, exit.promise]), delay(4000, null, { ref: false })])
      check(now() < end && log.close.terminate && log.close.clean && log.close.end && log.close.eof && !failure, 'close_proof')
      clearTimeout(timer)
    } catch { stop('close_proof'); await forcedExit(); throw failure }
  }
  async function forcedExit() {
    await Promise.race([exit.promise, delay(1000, null, { ref: false })])
    check(log.close.at && log.close.at <= log.failure.time + 1000, 'forced_exit')
  }
  const loginEnd = Math.min(now() + 5000, deadline)
  arm(loginEnd)
  client.connect().catch(() => stop('connect'))
  try { await startup.promise } catch (e) { await forcedExit(); throw e }
  return { generation, pid: log.pid, run, close, abort: () => stop('external_assertion'), get unknown() { return failure?.message === 'result_unknown' } }
}

// The peer consumes real startup and frontend frames, including a complete Sync before replying.
function packet(type, ...parts) {
  const body = Buffer.concat(parts.map(p => Buffer.from(p)))
  const header = Buffer.alloc(5)
  header[0] = type.charCodeAt(0)
  header.writeInt32BE(body.length + 4, 1)
  return Buffer.concat([header, body])
}
const ready = status => packet('Z', status)
const complete = tag => packet('C', `${tag}\0`)
const notice = text => packet('N', `SNOTICE\0C00000\0M${text}\0\0`)
const response = packet('E', 'SERROR\0C23514\0Mb32_controlled\0\0')
const rejection = { code: '23514', message: 'b32_controlled' }
const description = packet('T', [0, 1], 'v\0', Buffer.alloc(6), [0, 0, 0, 25], Buffer.alloc(6, 255), [0, 0])
const select = [description, packet('D', [0, 1, 0, 0, 0, 1, 49]), packet('D', [0, 1, 255, 255, 255, 255]), complete('SELECT 2')]
const ok = { status: 'I', tag: 'SELECT 2' }
async function until(test) {
  const end = now() + 2000
  while (!test()) { check(now() < end, 'peer_wait'); await delay(2) }
}
async function peerVector(id, expected, scenario, fault = {}) {
  const evidence = [], received = []
  let peer, client, startup = true, buffer = Buffer.alloc(0), chain = '', connections = 0
  const server = net.createServer(s => {
    connections++
    peer = s
    s.on('error', () => {})
    s.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk])
      if (startup) {
        if (buffer.length < 4 || buffer.length < buffer.readInt32BE()) return
        buffer = buffer.subarray(buffer.readInt32BE())
        startup = false
        s.write(Buffer.concat([packet('R', Buffer.alloc(4)), packet('K', [0, 0, 0, 7, 0, 0, 0, 9]), ready('I')]))
      }
      while (buffer.length >= 5 && buffer.length > buffer.readUInt32BE(1)) {
        const type = String.fromCharCode(buffer[0])
        buffer = buffer.subarray(1 + buffer.readUInt32BE(1))
        chain += type
        if ('QSX'.includes(type)) { received.push(chain); chain = '' }
        if (type === 'X') s.end()
      }
    })
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, host, resolve))
  try {
    client = await connect({ host, port: server.address().port, user: 'a6', database: 'a6', deadline: now() + 10000 }, evidence, fault, true)
    const [log] = evidence
    const send = (...frames) => peer.write(Buffer.concat(frames))
    const expectedTrace = []
    async function exchange(text, spec, ...frames) {
      const index = expectedTrace.length
      const route = spec.values?.length ? 'PBDES' : 'Q'
      expectedTrace.push({ route, tag: spec.tag, error: spec.error?.code, status: spec.status })
      const pending = client.run(text, spec)
      pending.catch(() => {})
      if (!fault?.throwWrite && !fault?.partial) {
        await until(() => received.length > index || log.failure)
        assert.equal(received[index], route)
      }
      const record = log.cycles[index]
      assert.deepEqual(record.order, ['query', 'push', 'pulse', 'submit'])
      assert.equal(record.writes.map(w => w.type).join(''), route)
      if (typeof frames[0] === 'function') await frames[0](record)
      else if (frames.length) send(...frames)
      return pending
    }
    const begin = () => exchange('BEGIN', { tag: 'BEGIN', status: 'T' }, complete('BEGIN'), ready('T'))
    const blocked = async (...commands) => {
      const before = { ...log.counts }
      for (const sql of commands) await assert.rejects(client.run(sql, ok), /dispatch_closed|aborted/)
      assert.deepEqual(log.counts, before)
      ;(log.blocked ??= []).push({ commands, before, after: { ...log.counts } })
    }
    let actual = 'accepted'
    try {
      const result = await scenario({ exchange, begin, blocked, client, log, send, peer, fault })
      actual = result?.classification ?? actual
      await client.close()
    } catch (e) {
      actual = e.message
      if (actual === 'pre_dispatch_rejected') {
        assert.deepEqual(log.preDispatch.counts, { query: 0, push: 0, write: 0 })
        await client.close()
        assert.deepEqual(received, ['X'])
        assert.equal(buffer.length + chain.length, 0)
      } else if (actual === 'commit_returned_rollback') {
        await blocked('SELECT 1', 'ROLLBACK')
        await client.close()
      } else if (client.unknown) {
        await blocked('SELECT 1', 'ROLLBACK', 'COMMIT')
        await assert.rejects(client.close(), /result_unknown/)
        assert.deepEqual(log.counts, log.failure.counts)
        assert.equal(log.close.request, undefined)
        assert.ok(!received.includes('X'))
        log.afterUnknown = Object.fromEntries(Object.keys(log.counts).map(k => [k, log.counts[k] - log.failure.counts[k]]))
      } else if (actual !== 'close_failed') throw e
    }
    assert.equal(connections, 1)
    assert.equal(actual, expected, `${id}: ${actual} (${log.failure?.reason ?? 'no failure'})`)
    const expectedDeviation = deviations[id] ?? (expected === 'pre_dispatch_rejected' ? 'unregistered_template' : null)
    const firstDeviation = log.failure?.reason ?? log.preDispatch?.reason ?? null
    assert.equal(firstDeviation, expectedDeviation, `${id}: wrong first deviation`)
    assert.equal(log.counts.query, expectedTrace.length)
    assert.equal(log.counts.push, expectedTrace.length)
    assert.equal(log.counts.write, expectedTrace.reduce((sum, step) => sum + step.route.length, 0))
    if (fault?.partial) assert.equal(buffer.length, 3)
    return { id, expected, expectedTrace, expectedDeviation, actual, received, firstDeviation, evidence }
  } catch (e) {
    throw new Error(`A6 vector ${id}: ${e.message} (${evidence[0]?.failure?.reason ?? 'no failure'})`, { cause: e })
  } finally {
    peer?.destroy()
    server.close()
  }
}

const deviations = {
  stale_message: 'generation', stale_callback: 'callback', drain_timeout: 'timeout', drain_disconnect: 'disconnect', drain_swap: 'generation',
  missing_notice: 'missing_notice', duplicate_notice: 'notice', wrong_binding: 'notice', wrong_role: 'notice',
  wrong_relation: 'notice', helper_role: 'notice', stale_generation: 'generation', extended_order: 'extended_order',
  wrong_value: 'parameter', wrong_name: 'parameter', unknown_notice: 'notice', wrong_cycle: 'notice', order: 'rfq',
  double_terminal: 'after_terminal', double_rfq: 'after_rfq', unknown_message: 'error_response', partial_tail: 'tail',
  bad_count: 'row_count', late: 'idle_frame', idle_notice: 'idle_frame', truncated: 'truncated', disconnect: 'disconnect',
  timeout: 'timeout', partial: 'timeout', throwWrite: 'write_exception', close_missing: 'close', commit_T: 'rfq', commit_E: 'rfq',
}

export async function vectors() {
  await provenance()
  const report = []
  const test = async (...args) => report.push(await peerVector(...args))
  const unknown = 'result_unknown'
  for (const mode of ['Q', 'PBDES', 'fragment', 'backpressure']) {
    await test(mode, 'accepted', async ({ exchange, send, log }) => {
      const values = mode === 'PBDES' ? ['1'] : []
      const result = await exchange(values.length ? 'SELECT $1::text' : 'SELECT 1', { ...ok, values }, async r => {
        const bytes = Buffer.concat([...(values.length ? [packet('1'), packet('2')] : []), ...select, ready('I')])
        if (mode === 'fragment') {
          send(bytes.subarray(0, 3))
          await until(() => r.chunks.length === 1)
          send(bytes.subarray(3, 35))
          await until(() => r.chunks.length >= 2)
          send(bytes.subarray(35))
        } else send(bytes)
      })
      const [r] = log.cycles
      assert.deepEqual(result.rows, [['1'], [null]])
      assert.ok(r.chunks.some(x => x.complete > 1))
      if (mode === 'fragment') assert.ok(r.chunks[0].remainder === 3 && r.chunks.length >= 3)
      if (mode === 'backpressure') assert.ok(!r.writes[0].returned && r.drain >= r.writes[0].at)
    }, { backpressure: mode === 'backpressure' })
  }
  await test('notice', 'accepted', ({ exchange }) => exchange('SELECT b3_2_operation_fixture_commit_probe($1)',
    { ...ok, values: ['1'], notices: [commitNotice] }, packet('1'), packet('2'), notice(commitNotice), ...select, ready('I')))
  for (const [id, messages] of [['missing_notice', []], ['duplicate_notice', [notice(commitNotice), notice(commitNotice)]]]) {
    await test(id, unknown, ({ exchange }) => exchange('SELECT b3_2_operation_fixture_commit_probe($1)',
      { ...ok, values: ['1'], notices: [commitNotice] }, packet('1'), packet('2'), ...messages, ...select, ready('I')))
  }
  for (const [id, message] of [['gate_notice', 'gate_enter 42 t t t f'], ['wrong_binding', 'gate_enter 42 f t t f'],
    ['wrong_role', 'gate_done 42 t t f t'], ['wrong_relation', 'gate_enter 41 t t t f'], ['helper_role', 'scope_read_enter read t f']]) {
    await test(id, id === 'gate_notice' ? 'accepted' : unknown, async ({ begin, exchange, send, blocked }) => {
      await begin()
      await exchange('SET CONSTRAINTS ALL IMMEDIATE', { tag: 'SET CONSTRAINTS', status: 'T', proofOid: '42', notices: [message] }, async record => {
        send(notice(message))
        await until(() => record.frames.length)
        await blocked('SELECT 1')
        if (id === 'gate_notice') send(complete('SET CONSTRAINTS'), ready('T'))
      })
      await exchange('ROLLBACK', { status: 'I', tag: 'ROLLBACK' }, complete('ROLLBACK'), ready('I'))
    })
  }
  await test('stale_generation', 'pre_dispatch_rejected', ({ client }) => client.run('SELECT 1', ok), { stale: true })
  for (const [id, text, values = []] of [
    ['unknown_select', 'SELECT 2'], ['changed_select', 'SELECT 1 WHERE true'], ['unknown_set', "SET TimeZone='GMT'"],
    ['trailing_semicolon', 'SELECT 1;'], ['trailing_space', 'SELECT 1 '], ['missing_bind', 'SELECT $1::text'],
    ['extra_bind', 'SELECT $1::text', ['1', '1']], ['wrong_type', 'SELECT $1::text', [1]],
    ['wrong_position', 'SELECT $2::text', ['1']], ['wrong_bind', 'SELECT $1::text', ['2']],
  ]) await test(id, 'pre_dispatch_rejected', ({ client }) => client.run(text, { ...ok, values }))
  await test('stale_message', unknown, ({ exchange, fault, send }) => exchange('SELECT 1', ok, () => {
    fault.invalidate()
    send(...select, ready('I'))
  }))
  await test('stale_callback', unknown, async ({ exchange, fault }) => {
    await exchange('SELECT 1', ok, ...select, ready('I'))
    await exchange('SELECT 1', ok, () => fault.previous())
  }, { replay: true })
  for (const id of ['drain_then_dispatch', 'drain_extended', 'drain_timeout', 'drain_disconnect', 'drain_swap']) {
    const pass = id === 'drain_then_dispatch' || id === 'drain_extended'
    await test(id, pass ? 'accepted' : unknown, async ({ exchange, fault, send, peer, blocked }) => {
      const extended = id === 'drain_extended'
      await exchange(extended ? 'SELECT $1::text' : 'SELECT 1', { ...ok, values: extended ? ['1'] : [] }, async r => {
        await until(() => fault.release)
        assert.equal(r.writes[0].returned, false)
        send(...(extended ? [packet('1'), packet('2')] : []), ...select, ready('I'))
        await until(() => r.rfqPendingDrain)
        assert.ok(r.drainPending && !r.tail)
        await blocked('SELECT 1')
        if (id === 'drain_disconnect') peer.end()
        if (id === 'drain_swap') fault.swap()
        if (pass || id === 'drain_swap') fault.release()
      })
      await exchange('SELECT 1', ok, ...select, ready('I'))
    }, { backpressure: true, holdDrain: true, timeout: id === 'drain_timeout' ? 500 : 3000 })
  }
  await test('extended_order', unknown, ({ exchange }) => exchange('SELECT $1::text', { ...ok, values: ['1'] }, packet('2'), packet('1'), ...select, ready('I')))
  await test('permission_denied', 'accepted', ({ exchange }) => exchange('SELECT 1', { status: 'I', error: { code: '42501' } },
    packet('E', 'SERROR\0C42501\0Mpermission denied\0\0'), ready('I')))
  const set = { tag: 'SET', status: 'I', parameters: { TimeZone: 'UTC' } }
  for (const [id, value] of [['parameter', 'TimeZone\0UTC\0'], ['wrong_value', 'TimeZone\0GMT\0'], ['wrong_name', 'other\0UTC\0']]) {
    await test(id, id === 'parameter' ? 'accepted' : unknown, ({ exchange }) => exchange("SET TimeZone='UTC'", set, complete('SET'), packet('S', value), ready('I')))
  }
  for (const [id, frames] of [
    ['unknown_notice', [notice('unknown')]], ['wrong_cycle', [notice(commitNotice)]],
    ['order', [ready('I')]], ['double_terminal', [...select, complete('SELECT 2')]],
    ['double_rfq', [...select, ready('I'), ready('I')]], ['unknown_message', [packet('?')]],
    ['partial_tail', [...select, ready('I'), ready('I').subarray(0, 3)]], ['bad_count', [description, complete('SELECT 2')]],
  ]) await test(id, unknown, ({ exchange }) => exchange('SELECT 1', ok, ...frames))
  for (const id of ['late', 'idle_notice']) {
    await test(id, unknown, async ({ exchange, send, client }) => {
      await exchange('SELECT 1', ok, ...select, ready('I'))
      send(id === 'late' ? ready('I') : notice(commitNotice))
      await until(() => client.unknown)
    })
  }
  for (const id of ['truncated', 'disconnect', 'timeout', 'partial', 'throwWrite']) {
    await test(id, unknown, ({ exchange, peer }) => exchange('SELECT 1', ok, async () => {
      if (id === 'truncated') peer.end(description.subarray(0, 7))
      if (id === 'disconnect') peer.end()
    }), { [id]: true, timeout: 250 })
  }
  await test('close_missing', 'close_failed', ({ exchange }) => exchange('SELECT 1', ok, ...select, ready('I')), { missingClose: true })
  await test('delayed_E_T', 'accepted', async ({ exchange, begin, send, blocked }) => {
    await begin()
    await exchange('SAVEPOINT s', { status: 'T', tag: 'SAVEPOINT' }, complete('SAVEPOINT'), ready('T'))
    await exchange('SELECT 1', { status: 'E', error: rejection }, async r => {
      send(response)
      await until(() => r.callback)
      await blocked('ROLLBACK TO SAVEPOINT s', 'SELECT 1', 'RELEASE s')
      send(ready('E'))
    })
    await blocked('SELECT 1', 'RELEASE s')
    await exchange('ROLLBACK TO SAVEPOINT s', { tag: 'ROLLBACK', status: 'T' }, async r => {
      send(complete('ROLLBACK'))
      await until(() => r.frames.length)
      await blocked('SELECT 1', 'SET TIME ZONE DEFAULT', 'RELEASE s')
      send(ready('T'))
    })
    await exchange('SELECT 1', { ...ok, status: 'T' }, ...select, ready('T'))
    await exchange('ROLLBACK', { status: 'I', tag: 'ROLLBACK' }, complete('ROLLBACK'), ready('I'))
  })
  for (const [id, outcome, terminal, status] of [
    ['commit', 'committed', complete('COMMIT'), 'I'], ['refusal', 'commit_rejected', response, 'I'],
    ['rollback_tag', 'commit_returned_rollback', complete('ROLLBACK'), 'I'],
    ['commit_T', unknown, complete('COMMIT'), 'T'], ['commit_E', unknown, response, 'E'],
  ]) await test(id, outcome, async ({ begin, exchange }) => {
    await begin()
    return exchange('COMMIT', { status: 'I', ...(terminal === response ? { error: rejection } : { tag: 'COMMIT' }) }, terminal, ready(status))
  })
  return report
}
