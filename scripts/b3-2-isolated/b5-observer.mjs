// M1 only: a real pg client and a synthetic, in-process loopback server.
// No credentials, external endpoint, arbitrary SQL or caller-selected evidence path.
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { roles, plan, aclPlan, scenarios, events, emergency, unexpectedPrepare } from './b5-templates.mjs'
import { adaptA6Snapshot } from './a6-snapshot-adapter.mjs'
import {
  A6_TABLES, STATES, RAW_LIMIT, BYTE_LIMIT, ROW_LIMIT, a6ErrorCode,
  roundTripA6Snapshot, decodeA6Snapshot, encodeA6Snapshot,
} from './a6-snapshot-codec.mjs'
import { jsonbSemanticKey, JSONB_LIMITS } from './a6-jsonb-semantic.mjs'
import { compareA6Snapshots, assertModeConsistency } from './a6-multiset.mjs'

const locked = {
  'pg/lib/client.js': 'ad6aa93c26b0bf26db1f2ebe74216212790a04c41af5585c63760f9fa8322a32',
  'pg/lib/query.js': 'ecf885185f0ad8b82c680a184d65bc08462fd2adee047218268c35dade9f8913',
  'pg/lib/connection.js': 'f93e914bf408657f2301393489da561a5a464e9c30f4f51b681b18a21a5f1c84',
  'pg/lib/result.js': '6d7193da53f8557600a065e4356626026e8c5baf12c477dc19e439d8f204225c',
  'pg-protocol/dist/index.js': 'e7a99ac02633393d8c3ef16cd6385b8246100d28c838b02420844068429a46c9',
  'pg-protocol/dist/parser.js': '6f841aabda7240df44e1b08bbe8e202502ead969576c1ecc17311af48f57f2ef',
  'pg-protocol/dist/serializer.js': '0c81a499cd210334e14bc65ee514b2ecf842588e27533f5e9a461f914d0b9623'
}

const require = createRequire(import.meta.url)
const sha = data => createHash('sha256').update(data).digest('hex')
const clock = () => performance.now()
const host = '127.0.0.1'
const root = '/var/lib/yiling-space/5b4-private/evidence/' + process.env.B5_BATCH + '/M1/worker'
const image = 'node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
const binary = '2f822d544601dfff107f57d945b649d15c5bf6302595735a6bd9cdc7ee9669bd'
const codes = new Set(['E_ENV', 'E_ARG', 'E_VECTOR', 'E_ADMIT', 'E_PROTOCOL', 'E_UNKNOWN',
  'E_ISOLATION', 'E_ACL', 'E_ASSERT', 'E_TIMEOUT', 'E_CLEANUP', 'E_EVIDENCE', 'E_REDACT', 'E_INTERNAL'])
class Fault extends Error {}
function check(ok, code = 'E_PROTOCOL') {
  if (!ok) throw new Fault(code)
}
function category(error) {
  return error instanceof Fault && codes.has(error.message) ? error.message : 'E_INTERNAL'
}
function reject(code, run) {
  try { run() } catch (error) {
    check((error instanceof Fault ? error.message : a6ErrorCode(error)) === code, 'E_VECTOR')
    return
  }
  throw new Fault('E_VECTOR')
}
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const fileHash = async f => sha(await readFile(f))
const options = '-c search_path=pg_catalog -c statement_timeout=20000'
const hooks = {
  query: [3, '_queryQueue.push(query)', '_pulseQueryQueue()'],
  _pulseQueryQueue: [0, '_queryQueue.shift()', 'readyForQuery = false', 'activeQuery.submit('],
  submit: [1, 'this.requiresPreparation()', 'this.prepare(', 'connection.query('],
  attachListeners: [1, 'parse(stream', "this.emit('message'", 'this.emit(eventName'],
  _send: [1, 'writable', 'stream.write('],
  _handleErrorMessage: [1, '_activeQuery', 'handleError('],
  _handleReadyForQuery: [1, '_txStatus', '_pulseQueryQueue('],
}
function validateSources(e) {
  check(e.image === image && e.version === 'v22.23.5' && e.platform === 'linux' && e.arch === 'x64' &&
    e.execPath === '/usr/local/bin/node' && e.real === e.execPath && e.binary === binary &&
    e.lock === '1d648d1a649f79bf9f37e6b08b9138720470c8d2675e8ec6c07705bdd93dea26', 'E_ENV')
  for (const [name, version] of [['pg', '8.23.1'], ['pg-protocol', '1.16.1']]) {
    const mod = e.modules[name]
    check(mod.version === version && mod.root === path.resolve('node_modules', name) &&
      mod.entry.startsWith(mod.root + '/'), 'E_ENV')
  }
  check(e.nested === e.modules['pg-protocol'].entry, 'E_ENV')
  for (const [name, hash] of Object.entries(locked)) {
    check(e.files[name].digest === hash && e.files[name].path === path.resolve('node_modules', name), 'E_ENV')
  }
}
function validateEnvironment(e) {
  validateSources(e)
  for (const [name, [arity]] of Object.entries(hooks)) check(e.hooks[name] === arity, 'E_ENV')
}
async function provenance() {
  check(process.platform === 'linux' && process.getuid() !== 0 && await realpath(root) === root, 'E_ISOLATION')
  const mounts = (await readFile('/proc/self/mountinfo', 'utf8')).trim().split('\n').map(line => line.split(' '))
  const mounted = (target, mode) => mounts.filter(m => m[4] === target && m[5].split(',').includes(mode)).length === 1
  check(mounted('/', 'ro') && mounted(root, 'rw') && mounted('/app/scripts/b3-2-isolated', 'ro') &&
    mounted('/app/node_modules', 'ro') && mounted('/app/yarn.lock', 'ro') &&
    !mounts.some(m => m[4].includes('docker.sock') || (m[4].startsWith('/var/lib/yiling-space') && m[4] !== root)), 'E_ISOLATION')
  const e = { version: process.version, platform: process.platform, arch: process.arch, image: process.env.B5_IMAGE,
    execPath: process.execPath, real: await realpath(process.execPath), binary: await fileHash(process.execPath),
    lock: await fileHash('yarn.lock'), modules: {}, files: {}, hooks: {} }
  check(!Object.keys(process.env).some(k => /^(PG|POSTGRES|YILING_B3_2_ISOLATED_|DATABASE_URL|NODE_OPTIONS|NODE_PATH|NODE_DEBUG)/iu.test(k)), 'E_ENV')
  for (const name of ['pg', 'pg-protocol']) {
    const entry = await realpath(require.resolve(name))
    const dir = path.dirname(path.dirname(entry))
    const metadata = path.join(dir, 'package.json')
    check(dir === path.resolve('node_modules', name) && await realpath(metadata) === metadata, 'E_ENV')
    const pkg = JSON.parse(await readFile(metadata, 'utf8'))
    e.modules[name] = { entry, root: dir, version: pkg.version }
  }
  e.nested = await realpath(createRequire(e.modules.pg.entry).resolve('pg-protocol'))
  for (const name of Object.keys(locked)) {
    const file = await realpath(path.resolve('node_modules', name))
    e.files[name] = { path: file, digest: await fileHash(file) }
  }
  validateSources(e)
  const pg = require('pg')
  const c = new pg.Client({ ssl: false, pipeline: false })
  for (const [name, [, ...anchors]] of Object.entries(hooks)) {
    const fn = c[name] ?? c.connection[name] ?? pg.Query.prototype[name]
    const source = Function.prototype.toString.call(fn)
    let at = -1
    for (const needle of anchors) {
      at = source.indexOf(needle, at + 1)
      check(at >= 0, 'E_ENV')
    }
    e.hooks[name] = fn.length
  }
  c.connection.stream.destroy()
  validateEnvironment(e)
  return e
}

// Independent protocol fixtures. Integer conversion is confined to protocol metadata.
const str = value => Buffer.from(value + '\0')
function integer(value, width = 4) {
  const b = Buffer.alloc(width)
  b.writeIntBE(value, 0, width)
  return b
}
const short = n => integer(n, 2)
function frame(type, ...parts) {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from(type), integer(4 + body.length), body])
}
const ready = status => frame('Z', Buffer.from(status))
const parameter = (key, value) => frame('S', str(key), str(value))
const settings = [['client_encoding', 'UTF8'], ['TimeZone', 'UTC'], ['DateStyle', 'ISO, YMD'],
  ['bytea_output', 'hex'], ['client_min_messages', 'notice']]
function startup(login) {
  return frame('', integer(196608), str('user'), str(roles[login]), str('database'), str('b5'),
    str('options'), str(options), str('client_encoding'), str('UTF8'), str(''))
}
function frontend(step) {
  const { serialize } = require('pg-protocol')
  const text = step.sql
  if (!step.params.length) return [serialize.query(text)]
  return [serialize.parse({ text }), serialize.bind({ values: step.params }),
    serialize.describe({ type: 'P', name: '' }), serialize.execute(), serialize.sync()]
}
function description(fields) {
  return frame('T', short(fields.length), ...fields.flatMap(f => [str(f.name), integer(f.tableID), short(f.columnID),
    integer(f.dataTypeID), short(f.dataTypeSize), integer(f.dataTypeModifier), short(f.format === 'text' ? 0 : 1)]))
}
function data(row) {
  return frame('D', short(row.length), ...row.flatMap(v => v === null ? [integer(-1)] : [integer(Buffer.byteLength(v)), Buffer.from(v)]))
}
function problem(error) {
  const [code, message] = error.split('/')
  const extra = code === '23502' ? str('c' + message) : code === '23505' ? str('n' + message) : Buffer.alloc(0)
  return frame('E', str('SERROR'), str('C' + code), str('M' + message), extra, str(''))
}
const notice = value => frame('N', str('SNOTICE'), str('C00000'), str('M' + value), str(''))
const field = (name, dataTypeID = 25, dataTypeSize = -1, tableID = 0, columnID = 0, dataTypeModifier = -1) =>
  ({ name, tableID, columnID, dataTypeID, dataTypeSize, dataTypeModifier, format: 'text' })
const oid = 19001
const stamp = '2026-12-15 01:02:03.000001+00'
const types = [null, [23, 4], [20, 8], [5069, 8], [16, 1], [2950, 16], [25, -1, -1, 100],
  [1042, -1, 68, 100], [17001, 4], [1184, 8, 6], [17, -1], [3802, -1]]
const values = [null, '1', '9223372036854775807', '18446744073709551615', 't',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '', 'a'.repeat(64), 'FROZEN', stamp, '\\x00ff', 'null']

function fixture(mode = 'READER') {
  const schema = 'a6_' + 'a'.repeat(32)
  const manifest = { schema, state: { schema, name: 'ManagementState', typtype: 'e', oid: 17001, labels: [...STATES] },
    gateOid: 18000, relations: [], directory: [], readerOrigins: [] }
  const direct = mode === 'V0'
  const results = A6_TABLES.map(({ name: table, keyCount, columns }, index) => {
    const relationOid = 19000 + index, rowTypeOid = 20000 + index
    const attrs = [], observed = [], meta = Array(20).fill(null)
    meta[7] = 't'
    meta[10] = 'SELECT p.* FROM ' + schema + '.' + table + ' AS p ORDER BY ' +
      columns.slice(0, keyCount).map(c => 'p."' + c.name + '"').join(', ')
    meta[11] = meta[12] = String(rowTypeOid)
    meta[13] = String(relationOid)
    const fields = columns.map(({ name, attnum, tag, nullable }, pos) => {
      const [id, size, mod = -1, coll = 0] = types[tag]
      const key = pos < keyCount ? pos : null
      if (attnum === 7 && attrs.length === 5) attrs.push({ attrelid: relationOid, attnum: 6, attisdropped: true })
      attrs.push({ attrelid: relationOid, attnum, attname: name, attisdropped: false, attnotnull: !nullable,
        atttypid: id, typlen: size, atttypmod: mod, attcollation: coll, primaryPosition: key })
      observed.push([name, String(id), String(attnum), nullable ? 'f' : 't', String(mod), String(coll),
        null, null, key === null ? null : String(key), 'f'])
      return field(name, id, size, direct ? relationOid : 0, direct ? attnum : 0, mod)
    })
    manifest.readerOrigins.push(fields.map(() => ({ tableID: 0, columnID: 0 })))
    manifest.relations.push({ table, relationOid, rowTypeOid, attributes: attrs })
    manifest.directory.push({ table, meta, fromOid: meta[13], relationOid: meta[13], rowTypeOid: meta[12], attributes: observed })
    const row = columns.map(c => c.nullable ? null : values[c.tag])
    if (index === 0) row[6] = '"null"'
    const rows = index === 8 ? Array.from({ length: 6 }, (_, i) => ['kind' + i, '1', 'impl']) : [row]
    return { table, result: { fields, rows, tag: 'SELECT ' + rows.length } }
  })
  const gate = { fields: [field('id', 23, 4, manifest.gateOid, 1)], rows: [['1']], tag: 'SELECT 1' }
  return { results, manifest, options: direct ? { mode, gate } : { mode } }
}
const adapt = f => adaptA6Snapshot(f.results, f.manifest, f.options)
const fixtures = { A: fixture(), V: fixture('V0') }


function projection(step, pid, assigned) {
  const { id, role, login } = step
  const identities = [field('session_user', 19, 64), field('current_user', 19, 64), field('pg_backend_pid', 23, 4)]
  const user = [roles[login], roles[role], String(pid)]
  const one = (fields, row) => ({ fields, rows: [row] })
  if (id === 'ID') return one(identities, user)
  if (id === 'BD' || id === 'VB') {
    const fields = [...identities, field('pg_current_xact_id_if_assigned', 5069, 8),
      field('transaction_timestamp', 1184, 8), field('current_setting')]
    const row = [...user, assigned ? '101' : null, stamp, 'read committed']
    if (id === 'VB') {
      fields.push(field('current_setting'))
      row.push('on')
    }
    return one(fields, row)
  }
  if (id === 'XI') return one([field('pg_current_xact_id', 5069, 8)], ['101'])
  if (id === 'TIME' || id === 'PATH' || /^Q\d$/u.test(id)) {
    return one([field('current_setting')], [id === 'TIME' ? '20s' : id === 'PATH' ? 'pg_catalog' : settings[id[1]][1]])
  }
  if (id === 'V_FIXED_GATE') return fixtures.V.options.gate
  if (/^[AV][1-9]$/u.test(id)) return fixtures[id[0]].results[Number(id[1]) - 1].result
  if (step.terminal === 'SELECT 1' && !step.error) {
    const isUuid = ['MS', 'MH', 'H'].includes(id)
    return one([field(step.sql.split('.')[1].split('(')[0], isUuid ? 2950 : 2278, isUuid ? 16 : 4)],
      [isUuid ? 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' : ''])
  }
  return { fields: [], rows: [] }
}
function oracle(step, pid, assigned, repeats = 1) {
  const { fields, rows } = projection(step, pid, assigned)
  const tag = step.terminal.replace('SELECT n', 'SELECT ' + rows.length)
  const packets = []
  if (step.params.length) packets.push(frame('1'), frame('2'), fields.length ? description(fields) : frame('n'))
  else if (fields.length) packets.push(description(fields))
  if (/^S[0-2]$/u.test(step.id)) packets.push(parameter(...settings[step.id[1]]))
  for (let i = 0; i < (step.observed ? repeats : 1); i++) packets.push(...step.notices.map(notice))
  packets.push(...rows.map(data), step.error ? problem(step.error) : frame('C', str(tag)), ready(step.after))
  return { packets, tag, fields, rows }
}
function takeFrames(buffer, fn) {
  let pos = 0
  while (buffer.length - pos >= 5) {
    const len = buffer.readUInt32BE(pos + 1)
    check(len >= 4 && len <= RAW_LIMIT + 1024)
    if (buffer.length - pos < len + 1) break
    fn(buffer.subarray(pos, pos + len + 1))
    pos += len + 1
  }
  return buffer.subarray(pos)
}
function checkMessage(msg, packet) {
  const type = String.fromCharCode(packet[0])
  const names = { 1: 'parseComplete', 2: 'bindComplete', n: 'noData', T: 'rowDescription', D: 'dataRow',
    C: 'commandComplete', E: 'error', Z: 'readyForQuery', S: 'parameterStatus', N: 'notice' }
  check(msg.name === names[type] && msg.length === packet.length - 1)
  switch (type) {
    case 'C': check(packet.equals(frame('C', str(msg.text)))); break
    case 'Z': check(packet.equals(ready(msg.status))); break
    case 'S': check(packet.equals(parameter(msg.parameterName, msg.parameterValue))); break
    case 'T': check(packet.equals(description(msg.fields))); break
    case 'D': check(packet.equals(data(msg.fields))); break
    case 'N': check(msg.code === '00000' && msg.severity === 'NOTICE' && packet.equals(notice(msg.message))); break
    case 'E': check(msg.severity === 'ERROR' && packet.equals(problem(msg.code + '/' + msg.message)) &&
      (msg.code !== '23502' || msg.column === 'rowId') &&
      (msg.code !== '23505' || msg.constraint === 'b32_plan_proof_table_row_key')); break
  }
}
function crossCheck(result, expected) {
  check(result && same(result.rows, expected.rows) && result.fields.length === expected.fields.length)
  for (const [i, f] of result.fields.entries()) {
    check(Object.keys(expected.fields[i]).every(k => f[k] === expected.fields[i][k]))
  }
}
const counts = () => ({ query: 0, push: 0, send: 0, write: 0 })
function matches(step, request, state, generation) {
  return step && request.step === step && request.generation === generation && state === step.before &&
    request.token === step.token && request.ordinal === step.ordinal && request.login === step.login &&
    request.role === step.role && request.scenario === step.scenario && request.build === step.build &&
    request.savepoint === step.savepoint && request.purpose === step.purpose &&
    request.sql === step.sql && sha(request.sql) === step.hash && same(request.params, step.params)
}
function permitUnsent(facts) {
  check(facts.before === 'T' || facts.before === 'E')
  check(facts.enqueued && facts.intercepted && !facts.delivered && facts.exited && facts.empty &&
    facts.trusted && !facts.retry && facts.now < facts.end)
  return facts.before === 'T' ? 'Z' : 'ZE'
}
function closed(facts) {
  check(facts.endCalled && facts.sameSocket && facts.cleanClose && facts.endDone && !facts.forced, 'E_CLEANUP')
}
const wire = packets => packets.map(b => b.toString('base64'))
const frameTags = packets => packets.map(b => String.fromCharCode(b[0])).join('')
let serial = 0

// The peer cannot be pointed at an external service. It verifies the entire input
// stream, including the startup key order, before sending any response.
async function session(steps, log, fault = '', visit) {
  const generation = ++serial, pid = 3000 + generation
  const started = clock(), limit = started + 300000
  const pg = require('pg')
  const socket = new net.Socket({ writableHighWaterMark: 1 })
  const server = net.createServer({ allowHalfOpen: true })
  let peer, client, con, queue, sent, cursor = 0, cycle, state, stopped, closing = false
  let ending, recovery = Infinity, expectedWrite = startup(steps[0].login), pending = Buffer.alloc(0)
  let remainder = Buffer.alloc(0), rx = [], draining = false, timer, assigned = false
  const entry = { generation, pid, started, limit, cycles: [], close: {}, totals: counts(), denied: 0 }
  log.push(entry)
  const begin = Promise.withResolvers(), gone = Promise.withResolvers()
  const totals = entry.totals
  const close = entry.close
  function stop(reason) {
    if (stopped) return
    stopped = reason
    clearTimeout(timer)
    entry.failure = { reason, at: clock(), totals: { ...totals } }
    close.forced = true
    socket.destroy()
    if (!state) begin.reject(new Fault(reason))
    cycle?.done.reject(new Fault(reason))
  }
  function watch(end) {
    clearTimeout(timer)
    const tick = () => {
      if (clock() >= end) stop(cycle?.record.write ? 'E_UNKNOWN' : 'E_TIMEOUT')
      else timer = setTimeout(tick, Math.ceil(end - clock()))
    }
    tick()
  }
  function guarded(fn) {
    return (...args) => {
      if (stopped) return
      try { fn(...args) } catch { stop(closing ? 'E_CLEANUP' : !state ? 'E_ADMIT' : 'E_UNKNOWN') }
    }
  }
  function bound() {
    return entry.generation === generation && con === client.connection && con.stream === socket &&
      socket.remoteAddress === host && socket.remotePort === server.address().port &&
      socket.write === observedWrite && client.processID === pid && client._queryQueue === queue &&
      client._sentQueryQueue === sent && !socket.destroyed && socket.writable
  }
  function idle() {
    return bound() && !client._activeQuery && !client._getActiveQuery() && !queue.length && !sent.length &&
      client.readyForQuery === true && !draining && !socket.writableNeedDrain && !rx.length && !remainder.length
  }
  function driverState() {
    return { at: clock(), active: !!client._activeQuery, queue: queue.length, sent: sent.length,
      ready: client.readyForQuery, getter: client.getTransactionStatus() }
  }
  function deny(req) {
    const before = { ...totals }
    reject('E_PROTOCOL', () => authorize(req))
    check(same(before, totals))
    entry.denied++
  }
  function authorize(req, attempt) {
    check(!stopped && !closing && !cycle && idle() && clock() < Math.min(limit, recovery))
    const previous = steps[cursor - 1]
    if (previous?.error && req.token !== previous.next) {
      if (attempt) attempt.reason = 'unauthorized_successor'
      throw new Fault('E_PROTOCOL')
    }
    check(matches(steps[cursor], req, state, generation))
  }
  function probeSuccessor(previous, record, token) {
    const next = steps[cursor]
    check(previous.error && previous.next === (next?.token ?? null) && token !== previous.next &&
      record.terminal === previous.error.split('/')[0] && record.acceptedAt !== undefined &&
      record.rfq === previous.after && state === record.rfq && !stopped && !closing && !cycle && idle(), 'E_VECTOR')
    const attempt = { token, allowed: previous.next, generation, ordinal: cursor + 1, before: { ...totals } }
    record.successorAttempt = attempt
    // A terminal rejection has no next capability. Keep its context for the denied request.
    const context = next ?? previous
    try {
      authorize({ ...context, step: context, generation, ordinal: attempt.ordinal, token }, attempt)
    } catch (error) {
      if (category(error) !== 'E_PROTOCOL') throw error
      check(attempt.reason === 'unauthorized_successor', 'E_VECTOR')
      fault.rejection = error
    }
    attempt.after = { ...totals }
    check(fault.rejection && clock() < Math.min(limit, recovery) && same(attempt.before, attempt.after) && idle(), 'E_VECTOR')
    attempt.rejected = true
    entry.denied++
  }
  function live() {
    check(cycle && !stopped && bound() && cycle.step === steps[cursor] && cycle.record.ordinal === cursor + 1 &&
      clock() < Math.min(cycle.record.end, recovery))
    return cycle.record
  }
  function observedWrite(bytes, ...rest) {
    if (stopped) return false
    if (!state) {
      check(bytes.equals(startup(steps[0].login)), 'E_ADMIT')
    } else if (closing) {
      check(bytes.equals(frame('X')) && !close.terminate)
      close.terminate = true
    } else {
      const r = live()
      check(r.send === 1 && bytes.equals(cycle.tx[r.write]) && cycle.delegated === r.write + 1)
      totals.write++
      r.write++
      r.sent.push(bytes.toString('base64'))
    }
    const ok = net.Socket.prototype.write.call(socket, bytes, ...rest)
    if (!ok && cycle) {
      draining = true
      cycle.record.backpressure = true
    }
    return ok
  }
  function hooksForClient() {
    const query = client.query, push = queue.push, pulse = client._pulseQueryQueue, send = con._send
    client.query = function (config, cb) {
      const r = live()
      check(idle() && config === cycle.config && this === client && r.query === 0)
      totals.query++
      r.query++
      return query.call(this, config, cb)
    }
    queue.push = function (q) {
      const r = live()
      check(this === queue && !r.push && r.query === 1 && idle() && q instanceof pg.Query &&
        q.text === cycle.step.sql && q.values === cycle.step.params && !q.name && !q.rows && !q.binary)
      r.push++
      totals.push++
      const submit = q.submit
      q.submit = function (connection) {
        const record = live()
        check(record.pulse && this === q && connection === con && client._activeQuery === q &&
          !client.readyForQuery && !queue.length && !sent.length && !record.submit)
        record.submit = true
        if (cycle.intercept) {
          record.intercepted = true
          record.driver.submit = driverState()
          return new Fault('E_PROTOCOL') // pg itself must perform its nextTick exit.
        }
        return submit.call(this, connection)
      }
      const length = push.call(this, q)
      if (cycle.intercept) r.driver.enqueued = driverState()
      return length
    }
    client._pulseQueryQueue = function () {
      if (queue.length) {
        const r = live()
        check(queue.length === 1 && r.push === 1 && !r.pulse && !sent.length && !client._activeQuery && client.readyForQuery)
        r.pulse = true
      }
      return pulse.call(this)
    }
    con._send = function (bytes) {
      const r = live()
      check(r.submit && this === con && cycle.delegated === r.write && bytes.equals(cycle.tx[r.write]))
      if (!cycle.delegated++) {
        r.send++
        totals.send++
      }
      return send.call(this, bytes)
    }
  }


  const startPackets = [frame('R', integer(0)), parameter('client_encoding', 'UTF8'),
    frame('K', integer(pid), integer(0)), ready('I')]
  let startIndex = 0, seq = 0
  function message(msg) {
    const bytes = rx.shift()
    if (!state) {
      check(bytes.equals(startPackets[startIndex++]))
      return
    }
    const r = live()
    check(r.write === cycle.tx.length && !r.rfq)
    const expected = cycle.expected.packets[r.frames.length]
    const type = String.fromCharCode(bytes[0])
    r.frames.push({ seq: ++seq, type, length: msg.length, at: clock(), bytes: bytes.toString('base64') })
    checkMessage(msg, bytes)
    if (type === 'C' && cycle.step.id === 'C' && msg.text === 'ROLLBACK') {
      check(!r.terminal && expected?.[0] === 67)
      r.returnedRollback = true
    } else if (!expected || !bytes.equals(expected)) {
      r.mismatch = r.frames.length - 1
      throw new Fault('E_PROTOCOL')
    }
    if (type === 'E' || type === 'C') {
      check(!r.terminal)
      r.terminal = type === 'E' ? msg.code : msg.text
      if (type === 'E') {
        r.w0 = clock()
        recovery = Math.min(r.end, limit, r.w0 + 5000)
        watch(recovery)
      }
    }
    if (type === 'Z') {
      check(r.terminal && msg.status === cycle.step.after)
      r.rfq = msg.status
    }
  }
  function dispatched() {
    check(rx.length === 0)
    if (!state) {
      if (startIndex < startPackets.length) return
      check(idle() && client.getTransactionStatus() === 'I')
      clearTimeout(timer)
      state = 'I'
      entry.startup = { status: state, at: clock(), keys: ['user', 'database', 'options', 'client_encoding'] }
      begin.resolve()
      return
    }
    const r = live()
    if (!r.rfq) return
    r.after = { active: !!client._activeQuery, queue: queue.length, sent: sent.length, getter: client.getTransactionStatus() }
    check(idle() && r.after.getter === r.rfq && r.frames.length === cycle.expected.packets.length &&
      r.query === 1 && r.push === 1 && r.send === 1 && r.write === cycle.tx.length && r.callback === 1)
    if (r.returnedRollback) {
      entry.outcome = 'commit_returned_rollback'
      stop('E_ASSERT')
      return
    }
    if (cycle.admitError) {
      check(r.callbackError === '42501' && r.rfq === 'I')
      entry.rejectedAdmission = true
    } else if (cycle.step.error) check(r.callbackError === cycle.step.error.split('/')[0])
    else crossCheck(cycle.result, cycle.expected)
    clearTimeout(timer)
    state = r.rfq
    if (state !== 'E') recovery = Infinity
    if (cycle.step.id === 'XI') assigned = true
    if (state === 'I') assigned = false
    r.acceptedAt = clock()
    cycle.done.resolve()
  }
  function reply() {
    if (!state) {
      if (fault === 'startup') return peer.end(ready('T'))
      const bytes = Buffer.concat(startPackets)
      peer.write(bytes.subarray(0, 3))
      setTimeout(() => { if (!stopped) peer.write(bytes.subarray(3)) }, 2)
      return
    }
    if (closing) {
      close.peerTerminate = true
      if (fault !== 'close') peer.end()
      return
    }
    const { step, expected } = cycle
    const packets = expected.packets.slice()
    if (fault.target === step) {
      fault.mutate(packets, expected)
      const index = packets.findIndex((packet, i) => !expected.packets[i]?.equals(packet))
      check(index >= 0 && !entry.injection, 'E_VECTOR')
      entry.injection = { ordinal: cursor + 1, index, received: wire(packets) }
    }
    if (step.id === 'ID') {
      if (fault === 'disconnect') return peer.destroy()
      if (fault === 'truncated') return peer.end(packets[0].subarray(0, 7))
      if (fault === 'duplicate') packets.splice(-1, 0, packets.at(-2))
      if (fault === 'reorder') packets.reverse()
      if (fault === 'pid') packets[1] = data([roles[step.login], roles[step.login], '1'])
      if (fault === 'generation') entry.generation++
    }
    if (step.id === 'S0' && fault === 'parameter') packets[0] = parameter('client_encoding', 'LATIN1')
    if (step.id === 'C') {
      if (fault === 'rollback') packets[0] = frame('C', str('ROLLBACK'))
      if (fault === 'tailT' || fault === 'tailE') packets[packets.length - 1] = ready(fault.at(-1))
      if (fault === 'missing') return peer.end(packets[0])
      if (fault === 'late') {
        peer.write(packets[0])
        ending = setTimeout(() => { if (!peer.destroyed) peer.write(ready('I')) }, 125)
        return
      }
    }
    if (step.error || step.id === 'Ea' || step.id === 'Ep' || fault === 'admit') {
      const last = packets.pop()
      peer.write(Buffer.concat(packets))
      ending = setTimeout(guarded(() => {
        check(!cycle.record.rfq)
        if (step.error) check(cycle.record.callbackError && !client._activeQuery)
        for (const token of ['A1', 'La', 'Ea', 'Ep', 'ZE', 'C']) deny({ ...cycle.request, token })
        cycle.record.waitedForRFQ = true
        peer.write(last)
      }), 10)
    } else peer.write(Buffer.concat(packets))
  }
  function onPeer(incoming) {
    check(!peer && incoming.remoteAddress === host)
    peer = incoming
    peer.setNoDelay(true)
    peer.on('error', () => stop('E_UNKNOWN'))
    peer.on('data', guarded(bytes => {
      pending = Buffer.concat([pending, bytes])
      check(pending.length <= expectedWrite.length)
      if (pending.length < expectedWrite.length) return
      check(pending.equals(expectedWrite))
      pending = Buffer.alloc(0)
      reply()
    }))
  }
  async function execute() {
    const step = steps[cursor]
    const request = { ...step, generation, step }
    for (const bad of [{ ordinal: 0 }, { generation: -1 }, { role: '?' }, { login: '?' }, { token: '?' },
      { sql: step.sql + '; SELECT 1' }, { params: [undefined, undefined] }, { savepoint: 'other' },
      { scenario: step.scenario === 'C1' ? 'D-no-rollback' : 'C1' }, { purpose: 'other' }, { build: '?' }]) {
      deny({ ...request, ...bad })
    }
    for (const wrong of ['I', 'T', 'E']) if (wrong !== state) check(!matches(step, request, wrong, generation))
    authorize(request)
    const tx = frontend(step)
    const admitError = fault === 'admit' && step.id === 'ID'
    const expected = admitError ? { packets: [problem('42501/insufficient_privilege'), ready('I')] }
      : oracle(step, pid, assigned, fault === 'zero' ? 0 : fault === 'twice' ? 2 : 1)
    const intercept = fault === 'unsent' && step.id === 'C'
    const start = clock()
    const end = Math.min(start + (fault === 'late' && step.id === 'C' ? 75 : 25000), limit, recovery)
    const record = { ...counts(), ordinal: step.ordinal, generation, pid, template: step.token, purpose: step.purpose,
      scenario: step.scenario, build: step.build, role: step.role, before: state, domain: step.savepoint,
      start, end, canonical: step.hash, actualSQL: sha(step.sql), expected: { tx: wire(tx), rx: wire(expected.packets),
        next: step.next, state: step.after, query: 1, push: 1, send: intercept ? 0 : 1, write: intercept ? 0 : tx.length },
      sent: [], frames: [], callback: 0 }
    if (intercept) {
      const prior = entry.cycles.at(-1)
      check(prior?.acceptedAt !== undefined && prior.generation === generation && prior.rfq === state &&
        (state === 'T' || state === 'E') && client.getTransactionStatus() === state, 'E_VECTOR')
      record.normalTemplate = { ...record.expected, send: 1, write: tx.length }
      record.expected = { tx: [], rx: [], terminal: null, rfq: null, state, next: state === 'T' ? 'Z' : 'ZE',
        query: 1, push: 1, send: 0, write: 0 }
      record.retainedRFQ = { generation, ordinal: prior.ordinal, status: prior.rfq, acceptedAt: prior.acceptedAt }
      record.driver = { before: driverState() }
    }
    entry.cycles.push(record)
    const config = { text: step.sql, values: step.params, rowMode: 'array', types: { getTypeParser: () => v => v } }
    const done = Promise.withResolvers()
    cycle = { step, request, record, expected, tx, config, done, delegated: 0, intercept, admitError }
    expectedWrite = Buffer.concat(tx)
    watch(end)
    client.query(config, (error, result) => {
      if (stopped) return
      record.callback++
      record.callbackAt = clock()
      if (error) {
        record.callbackError = intercept ? 'intercept' : error.code
        if (intercept) {
          record.driver.callback = driverState()
          queueMicrotask(() => done.resolve())
        }
      } else cycle.result = result
    })
    await done.promise
    check(!stopped)
    if (intercept) {
      clearTimeout(timer)
      record.driver.exited = driverState()
      const { before, enqueued, submit, callback, exited } = record.driver
      check(record.query === 1 && record.callback === 1 && !record.frames.length && !record.sent.length &&
        record.terminal === undefined && record.rfq === undefined && !before.active && before.ready &&
        enqueued.queue === 1 && !enqueued.active && submit.active && !submit.ready && callback.active &&
        !callback.ready && !exited.active && exited.ready &&
        [before, enqueued, submit, callback, exited].every(s => s.sent === 0 && s.getter === state &&
          s.queue === (s === enqueued ? 1 : 0)), 'E_VECTOR')
      const facts = { before: state, enqueued: record.push === 1, intercepted: record.intercepted,
        delivered: !!record.write || !!record.send, exited: !queue.length && !sent.length && !client._activeQuery,
        empty: idle(), trusted: client.getTransactionStatus() === state, now: clock(), end, retry: false }
      const next = emergency(step, 'unsent')
      check(permitUnsent(facts) === next.id && next.id === record.expected.next)
      record.exit = facts
      recovery = end
      steps = [...steps.slice(0, cursor + 1), next]
    }
    cycle = undefined
    cursor++
    if (admitError) steps = steps.slice(0, cursor)
    if (fault.predecessor === step) probeSuccessor(step, record, fault.token)
    deny(request)
  }
  try {
    await new Promise((resolve, fail) => {
      server.once('error', fail)
      server.on('connection', guarded(onPeer))
      server.listen(0, host, resolve)
    })
    client = new pg.Client({ host, port: server.address().port, user: roles[steps[0].login], database: 'b5',
      stream: socket, ssl: false, pipeline: false, query_timeout: false, binary: false, options })
    con = client.connection
    queue = client._queryQueue
    sent = client._sentQueryQueue
    check(!client.ssl && !client.pipeline && !client.binary && !client.connectionParameters.query_timeout &&
      con.stream === socket && Array.isArray(sent) && Array.isArray(queue), 'E_ENV')
    hooksForClient()
    con.on('message', guarded(message))
    client.on('error', () => stop(state ? 'E_UNKNOWN' : 'E_ADMIT'))
    socket.on('error', () => stop(closing ? 'E_CLEANUP' : state ? 'E_UNKNOWN' : 'E_ADMIT'))
    socket.on('end', () => { if (!closing) stop(state ? 'E_UNKNOWN' : 'E_ADMIT') })
    socket.on('close', hadError => {
      close.sameSocket = con.stream === socket
      close.cleanClose = closing && !hadError && !stopped
      if (!closing && !stopped) stop(state ? 'E_UNKNOWN' : 'E_ADMIT')
      gone.resolve()
    })
    socket.on('drain', guarded(() => {
      if (draining) {
        cycle.record.drained = true
        draining = false
      }
    }))
    socket.once('connect', () => { socket.write = observedWrite })
    socket.write = observedWrite
    socket.on('data', guarded(bytes => {
      remainder = takeFrames(Buffer.concat([remainder, bytes]), b => rx.push(b))
    }))
    watch(started + 5000)
    client.connect(error => { if (error) stop('E_ADMIT') })
    // pg registered its synchronous Parser during connect; admit only after dispatch.
    socket.on('data', guarded(dispatched))
    await begin.promise
    while (cursor < steps.length) {
      if (visit) await visit(cursor)
      await execute()
    }
    check(state === 'I' && idle())
    closing = true
    close.endCalled = true
    expectedWrite = frame('X')
    const finish = client.end().then(() => { close.endDone = true })
    let timeout
    try {
      await Promise.race([Promise.all([finish, gone.promise]), new Promise((_, fail) => {
        timeout = setTimeout(() => fail(new Fault('E_CLEANUP')), fault === 'close' ? 100 : 4000)
      })])
    } finally { clearTimeout(timeout) }
    closed(close)
    check(close.terminate && close.peerTerminate, 'E_CLEANUP')
    if (entry.rejectedAdmission) {
      check(entry.cycles.length === 1, 'E_VECTOR')
      throw new Fault('E_ADMIT')
    }
  } catch (error) {
    if (entry.rejectedAdmission && close.cleanClose) throw error
    if (!stopped) stop(category(error))
    for (const token of ['Z', 'ZE', 'Ea', 'C', 'V1', 'A1']) deny({ token })
    check(same(entry.failure.totals, totals))
    throw new Fault(stopped)
  } finally {
    clearTimeout(timer)
    clearTimeout(ending)
    socket.destroy()
    peer?.destroy()
    if (server.listening) await new Promise(resolve => server.close(resolve))
    check(socket.destroyed && !server.listening && (!peer || peer.destroyed), 'E_CLEANUP')
    entry.released = true
  }
  return entry
}


// Require the original Parser to reach the first changed frame on this connection.
// An unrelated disconnect with the same public error code cannot satisfy the control.
function packetControl(add, id, steps, target, mutate) {
  const ordinal = steps.indexOf(target) + 1
  check(ordinal > 0, 'E_VECTOR')
  add(id, 'E_UNKNOWN', async log => {
    try { await session(steps, log, { target, mutate }) } catch (error) {
      if (category(error) !== 'E_UNKNOWN') throw error
      const [entry] = log
      const record = entry.cycles.at(-1)
      const hit = entry.injection
      check(hit?.ordinal === ordinal && entry.cycles.length === ordinal && record.mismatch === hit.index &&
        record.frames.at(-1).bytes === hit.received[hit.index] && entry.close.forced && entry.released, 'E_VECTOR')
      throw error
    }
    throw new Fault('E_VECTOR')
  })
}

function registerProtocol(add, env) {
  for (const [key, change] of Object.entries({
    version: e => { e.version = 'v22.0.0' }, platform: e => { e.platform = 'win32' },
    arch: e => { e.arch = 'arm64' }, exec: e => { e.execPath += '.other' }, link: e => { e.real += '.other' },
    binary: e => { e.binary = '' }, image: e => { e.image += ':other' }, nested: e => { e.nested += '/other' },
    lock: e => { e.lock = '' }, driver: e => { e.modules.pg.version = 'other' },
    ...Object.fromEntries(Object.keys(hooks).map(k => ['hook' + k, e => { e.hooks[k]++ }])),
    ...Object.fromEntries(Object.keys(locked).map((k, i) => ['digest' + i, e => { e.files[k].digest = '' }])),
  })) {
    add('P01_ENV_' + key, 'E_ENV', () => {
      validateEnvironment(env)
      const copy = structuredClone(env)
      change(copy)
      validateEnvironment(copy)
    })
  }
  const first = plan('A', 'original', oid).writers[0]
  for (const step of first.slice(0, 13)) {
    for (const kind of ['missing', 'extra', 'changed']) {
      packetControl(add, 'P01_WIRE_' + step.id + '_' + kind, first, step, bad => {
        if (kind === 'missing') bad.shift()
        if (kind === 'extra') bad.splice(-1, 0, bad.at(-2))
        if (kind === 'changed') bad[0] = parameter('TimeZone', 'other')
      })
    }
  }
  const simple = aclPlan('helpers', oid)
  for (const [id, expected, steps, fault] of [
    ['P01_START', 'E_ADMIT', first, 'startup'], ['P01_DENIED', 'E_ADMIT', first, 'admit'],
    ['P01_PID', 'E_UNKNOWN', first, 'pid'], ['P01_PARAMETER', 'E_UNKNOWN', first, 'parameter'],
    ['P02_GENERATION', 'E_UNKNOWN', first, 'generation'], ['P02_DUPLICATE', 'E_UNKNOWN', first, 'duplicate'],
    ['P02_REORDER', 'E_UNKNOWN', first, 'reorder'], ['P02_TRUNCATED', 'E_UNKNOWN', first, 'truncated'],
    ['P02_DISCONNECT', 'E_UNKNOWN', first, 'disconnect'], ['P05_RETURNED', 'E_ASSERT', simple, 'rollback'],
    ['P05_UNSENT', 'OK', simple, 'unsent'], ['P06_MISSING', 'E_UNKNOWN', simple, 'missing'],
    ['P06_TAIL_E', 'E_UNKNOWN', simple, 'tailE'], ['P06_TAIL_T', 'E_UNKNOWN', simple, 'tailT'],
    ['P06_LATE', 'E_UNKNOWN', simple, 'late'], ['P06_CLOSE', 'E_CLEANUP', simple, 'close'],
  ]) add(id, expected, log => session(steps, log, fault))
  const facts = { before: 'T', enqueued: true, intercepted: true, delivered: false, exited: true,
    empty: true, trusted: true, now: 1, end: 2, retry: false }
  for (const key of ['enqueued', 'intercepted', 'delivered', 'exited', 'empty', 'trusted', 'retry', 'now']) {
    add('P05_BLOCK_' + key, 'E_PROTOCOL', () => permitUnsent({ ...facts, [key]: key === 'now' ? facts.end : !facts[key] }))
  }
  add('P05_E', 'OK', () => check(permitUnsent({ ...facts, before: 'E' }) === 'ZE'))
  for (const key of ['endCalled', 'sameSocket', 'cleanClose', 'endDone']) {
    add('P06_CLOSE_' + key, 'E_CLEANUP', () => closed({
      endCalled: true, sameSocket: true, cleanClose: true, endDone: true, [key]: false,
    }))
  }
  for (const name of ['helpers', 'ungrant', 'forbidden', 'revoke', 'deny', 'cleanup']) {
    const steps = aclPlan(name, oid)
    add('P07_' + name, 'OK', log => session(steps, log))
  }
  add('P07_ACL', 'E_ACL', () => checkHelperACL({ usage: true, execute: true }, false))
  add('P07_ACL_USAGE', 'E_ACL', () => checkHelperACL({ usage: false, execute: false }, false))
  add('P04_UNEXPECTED_F1', 'E_ASSERT', async log => {
    const run = await session(unexpectedPrepare(oid), log)
    check(run.cycles.some(r => r.template === 'Lp') && run.cycles.at(-1).terminal === 'COMMIT')
    throw new Fault('E_ASSERT')
  })
  for (const scenario of scenarios) {
    const builds = scenario.startsWith('probe') ? ['original'] : ['original', 'event']
    for (const build of builds) {
      const spec = plan(scenario, build, oid)
      const group = scenario.startsWith('E-') ? 'P09' : ['C1', 'D-no-rollback', 'F1', 'probe3'].includes(scenario) ? 'P04' : 'P03'
      add(group + '_' + scenario + '_' + build, 'OK', log => exercise(spec, log))
      for (const [i, steps] of spec.writers.entries()) {
        for (const step of steps.filter(s => s.error)) {
          const id = 'P04_' + scenario + '_' + build + '_' + i + '_' + step.ordinal
          for (const token of ['Ea', 'Ep', 'Ra', 'La', 'A1', 'ZE', 'Z', 'C'].filter(t => t !== step.next)) {
            add(id + '_' + token, 'E_PROTOCOL', async log => {
              const probe = { predecessor: step, token }
              let run
              try { run = await session(steps, log, probe) } catch (error) {
                // A protocol fault elsewhere in the session must not satisfy this vector.
                if (category(error) === 'E_PROTOCOL') throw new Fault('E_VECTOR')
                throw error
              }
              const attempt = run.cycles[step.ordinal - 1]?.successorAttempt
              check(attempt?.rejected && attempt.token === token && attempt.generation === run.generation &&
                attempt.ordinal === step.ordinal + 1 && run.released, 'E_VECTOR')
              throw probe.rejection
            })
          }
          add(id + '_sqlstate', 'E_PROTOCOL', () => checkTranscript([problem(step.error)], [problem('XX000/other')]))
        }
      }
    }
  }
  for (const count of ['zero', 'twice']) {
    add('P08_D5_' + count, 'OK', log => exercise(plan('C3-release', 'event', oid), log, count))
  }
  const traffic = plan('probe3', 'original', oid)
  add('P02_BACKPRESSURE', 'OK', async log => {
    const run = await session(traffic.writers[0], log)
    check(run.cycles.some(c => c.backpressure && c.drained && c.write === 5))
    check(run.cycles.some(c => c.template === 'PP!null' && c.waitedForRFQ))
  })
  registerPackets(add)
}
function checkHelperACL(rights, granted) {
  check(rights.usage === true && rights.execute === granted, 'E_ACL')
}
async function exercise({ writers, verifier }, log, fault) {
  const seed = writers[0][0].scenario === '5B-M'
  const verifierRun = await session(verifier, log, '', async index => {
    // First V0 precedes W, except for M's seed. Each V follows a closed writer.
    const offset = index - 13
    if (offset < 0 || offset % 25) return
    const i = offset / 25 - (seed ? 0 : 1)
    if (i < 0) return
    const run = await session(writers[i], log, fault)
    closed(run.close)
  })
  check(log.length === writers.length + 1 && log.every(e => e.released) && verifierRun.cycles.length === verifier.length)
  check(new Set(log.map(e => e.generation)).size === log.length)
}
function checkTranscript(expected, actual) {
  check(expected.length === actual.length && expected.every((b, i) => b.equals(actual[i])))
}
function registerPackets(add) {
  check(events.length === 34 && new Set(events).size === 34, 'E_VECTOR')
  const start = startup('O')
  for (const [name, bytes] of [['extra', Buffer.concat([start, str('extra')])], ['missing', start.subarray(1)]]) {
    add('P01_KEYS_' + name, 'E_PROTOCOL', () => checkTranscript([start], [bytes]))
  }
  const status = settings.slice(0, 3).map(s => parameter(...s))
  add('P01_STATUS_ORDER', 'E_PROTOCOL', () => checkTranscript(status, status.toReversed()))
  add('P01_STATUS_OWNER', 'E_PROTOCOL', () => checkTranscript([], [status[0]]))
  for (const [n, scenario] of ['C5', 'C3-release', 'E-alt', 'E-main', 'F1', 'F2', '5B-M'].entries()) {
    const writers = plan(scenario, 'event', oid).writers
    const steps = writers.flat()
    const step = steps.find(s => s.notices.length && (scenario.startsWith('E-') ? s.token === 'X!partial'
      : scenario === 'C3-release' ? s.observed : true))
    const messages = step.notices
    const expected = messages.map(notice)
    const variants = {
      missing: expected.slice(1), duplicate: [expected[0], ...expected],
      foreign: [...expected, notice(events[20])], wrong: [notice(events[21]), ...expected.slice(1)],
      whitespace: [notice(messages[0] + '  '), ...expected.slice(1)],
    }
    if (messages.length > 1) variants.order = expected.toReversed()
    if (scenario === 'C5' || scenario === 'C3-release') {
      variants.oid = [notice(messages[0].replace(String(oid), '19002')), ...expected.slice(1)]
      variants.helper = expected.filter((_, i) => !messages[i].startsWith('scope_read_'))
    }
    if (scenario.startsWith('E-')) {
      variants.table = messages.map(x => notice(x.replace(/main|alt/u, scenario === 'E-alt' ? 'main' : 'alt')))
      variants.ordinal = messages.map(x => notice(x.replace('2 zero', '1 one')))
    }
    for (const [id, packets] of Object.entries(variants)) {
      add('P08_NOTICE_' + n + '_' + id, 'E_PROTOCOL', () => checkTranscript(expected, packets))
      packetControl(add, 'P08_WIRE_' + n + '_' + id, writers.find(w => w.includes(step)), step, reply => {
        const start = reply.findIndex(b => b[0] === 78)
        check(start >= 0 && expected.every((b, i) => b.equals(reply[start + i])), 'E_VECTOR')
        reply.splice(start, expected.length, ...packets)
      })
    }
  }
  const f = field('id', 23, 4, 18000, 1)
  const admission = plan('A', 'original', oid).writers[0]
  for (const [key, value] of Object.entries({ name: 'bad', dataTypeID: 20, columnID: 2, dataTypeModifier: 4,
    tableID: 1, dataTypeSize: 8, format: 'binary' })) {
    add('P10_' + key, 'E_PROTOCOL', () => checkTranscript([description([f])], [description([{ ...f, [key]: value }])]))
    packetControl(add, 'P10_WIRE_' + key, admission, admission[0], (reply, { fields }) => {
      reply[0] = description([{ ...fields[0], [key]: value }, ...fields.slice(1)])
    })
  }
  const row = [null, 'null', '"null"', '']
  for (let i = 0; i < row.length; i++) {
    const bad = row.with(i, row[(i + 1) % row.length])
    add('P10_NULL_' + i, 'E_PROTOCOL', () => checkMessage({ name: 'dataRow', fields: bad, length: data(row).length - 1 }, data(row)))
  }
  add('P10_COUNT', 'E_PROTOCOL', () => checkTranscript([data(row)], [data(row.slice(1))]))
  add('P10_LENGTH', 'E_PROTOCOL', () => takeFrames(frame('D', integer(-2)).subarray(0, 1).length
    ? Buffer.concat([Buffer.from('D'), integer(-2)]) : Buffer.alloc(0), () => {}))
  add('P10_DRIVER', 'E_PROTOCOL', () => crossCheck({ fields: [], rows: [row] }, { fields: [], rows: [] }))
}


function registerEncoding(add) {
  const tables = () => adapt(fixture()).tables
  for (const mode of ['READER', 'V0']) {
    add('C01_' + mode, 'OK', () => {
      const view = adapt(fixture(mode))
      check(view.tables.length === 9 && view.tables.flatMap(t => t.rows[0]).length === 83 &&
        view.tables[8].rows.length === 6 && !!view.gate === (mode === 'V0'))
      check(roundTripA6Snapshot(view.tables).equals(roundTripA6Snapshot(tables())))
    })
    for (const extra of [0, 1]) {
      add('C02_RAW_' + mode + '_' + extra, extra ? 'E_LIMIT_BYTES' : 'OK', () => {
        const f = fixture(mode)
        f.results[8].result.rows[0][2] += 'a'.repeat(RAW_LIMIT - adapt(f).receivedBytes + extra)
        check(adapt(f).receivedBytes === RAW_LIMIT)
      })
    }
  }
  for (const [key, change, error] of [
    ['MISSING', f => { delete f.options.gate }, 'E_SCHEMA'],
    ['MODE', f => { f.options.mode = 'READER' }, 'E_SCHEMA'],
    ['TENTH', f => f.results.push(f.options.gate), 'E_SCHEMA'],
    ['ORDER', f => f.results.reverse(), 'E_SCHEMA'],
    ['COLUMN', f => { f.options.gate.fields[0].columnID++ }, 'E_CATALOG'],
    ['OID', f => { f.options.gate.fields[0].dataTypeID++ }, 'E_CATALOG'],
    ['FORMAT', f => { f.options.gate.fields[0].format = 'binary' }, 'E_CATALOG'],
    ['VALUE', f => { f.options.gate.rows[0][0] = '2' }, 'E_SCHEMA'],
    ['BUDGET', f => { f.options.gate.rows[0][0] = '1'.repeat(RAW_LIMIT) }, 'E_LIMIT_BYTES'],
  ]) add('C01_' + key, error, () => {
    const f = fixture('V0')
    change(f)
    adapt(f)
  })
  add('C02_TYPES', 'OK', () => {
    const f = fixture()
    f.results[0].result.rows[0][14] = '2026-12-15 23:59:59.999999+00'
    const input = adapt(f).tables
    const bytes = roundTripA6Snapshot(input)
    const decoded = decodeA6Snapshot(bytes)
    check(decoded[1].rows[0][2].bytes.toString() === values[3] &&
      decoded[5].rows[0][5].bytes.equals(Buffer.from([0, 255])) &&
      decoded[6].rows[0][2].bytes.toString() === values[2])
    input[0].rows = []
    check(decodeA6Snapshot(roundTripA6Snapshot(input))[0].rows.length === 0)
  })
  add('C02_TRUNCATED', 'E_TRUNCATED', () => decodeA6Snapshot(Buffer.alloc(1)))
  add('C02_UTF8', 'E_UTF8', () => {
    const t = tables()
    t[8].rows[0][2].bytes = Buffer.from([255])
    encodeA6Snapshot(t)
  })
  for (const extra of [0, 1]) {
    add('C02_ROWS_' + extra, extra ? 'E_LIMIT_ROWS' : 'OK', () => {
      const f = fixture()
      for (const { result } of f.results) {
        result.rows = Array(ROW_LIMIT + extra).fill(result.rows[0])
        result.tag = 'SELECT ' + result.rows.length
      }
      check(decodeA6Snapshot(roundTripA6Snapshot(adapt(f).tables)).every(t => t.rows.length === ROW_LIMIT))
    })
    add('C02_BYTES_' + extra, extra ? 'E_LIMIT_BYTES' : 'OK', () => {
      const t = tables()
      const pad = t[8].rows[0][2]
      pad.bytes = Buffer.alloc(pad.bytes.length + BYTE_LIMIT - encodeA6Snapshot(t).length + extra, 97)
      check(roundTripA6Snapshot(t).length === BYTE_LIMIT)
    })
  }
  const key = (s, limits) => jsonbSemanticKey(Buffer.from(s), limits)
  for (const [i, [left, right, equal]] of [
    ['1.00', '1e0', true], ['1.0', '1', true], ['-0', '0', true],
    ['9007199254740992', '9007199254740993', false], ['1.000000000000000001', '1.000000000000000002', false],
    ['{"a":1,"b":2}', '{"b":2,"a":1}', true], ['[1,2]', '[2,1]', false],
    ['{"a":1,"a":2}', '{"a":2}', true], ['{"a":0,"\\u0061":1}', '{"a":1}', true],
    ['"é"', '"e\\u0301"', false], ['"\\ud83d\\ude00"', '"😀"', true],
    ['false', '0', false], ['null', '"null"', false], ['true', '1', false],
  ].entries()) add('C03_PAIR_' + i, 'OK', () => check(key(left).equals(key(right)) === equal))
  add('C03_SQL_NULL', 'OK', () => check(jsonbSemanticKey(null) === null && key('null').equals(Buffer.from([0]))))
  const nest = n => '['.repeat(n) + '0' + ']'.repeat(n)
  add('C03_DEPTH', 'OK', () => check(key(nest(16374)).length > 16374))
  for (const [i, [s, error, limits]] of [
    [nest(16375), 'E_JSON_DEPTH'], ['01', 'E_JSON_SYNTAX'], ['NaN', 'E_JSON_SYNTAX'],
    ['Infinity', 'E_JSON_SYNTAX'], ['"\\u0000"', 'E_JSON_NUL'], ['"\\ud800"', 'E_JSON_HIGH_SURROGATE'],
    ['"\\udfff"', 'E_JSON_LOW_SURROGATE'], [Buffer.from([255]), 'E_UTF8'], ['"\\x"', 'E_JSON_SYNTAX'],
    ['1 2', 'E_JSON_SYNTAX'], ['1e131072', 'E_JSON_NUM'], ['1e-16384', 'E_JSON_NUM'],
    ['[0,0]', 'E_LIMIT_NODES', { nodes: 2 }], ['[0,0]', 'E_LIMIT_ELEMENTS', { arrayElements: 1 }],
    ['{"a":1,"b":2}', 'E_LIMIT_KEYS', { objectKeys: 1 }], ['[0,0]', 'E_LIMIT_BYTES', { keyBytes: 26 }],
  ].entries()) add('C03_REJECT_' + i, error, () => key(s, limits))
  add('C03_NUMERIC', 'OK', () => check(key('1e131071').length && key('1e-16383').length))
  add('C03_MAX', 'OK', () => {
    const array = '[' + '0,'.repeat(524286) + '0] '
    check(array.length === RAW_LIMIT && key(array).length === JSONB_LIMITS.keyBytes && JSONB_LIMITS.keyBytes === 5767162)
    check(key('{' + '"":0,'.repeat(209714) + '"":0}').length > 0)
  })
  add('C03_OVER', 'E_LIMIT_BYTES', () => key('[' + '0,'.repeat(524286) + '11]'))
  add('C03_INPUT_OVER', 'E_LIMIT_BYTES', () => {
    const over = '[' + '0,'.repeat(524286) + '11] '
    check(Buffer.byteLength(over) === RAW_LIMIT + 1, 'E_VECTOR')
    key(over)
  })
  add('C04_INVARIANT', 'E_INVARIANT', () => {
    const t = tables()
    const { BYTE, SEMANTIC } = compareA6Snapshots('ROUND_TRIP', t, t)
    assertModeConsistency(BYTE[0], { ...SEMANTIC[0], equal: false })
  })
  for (const kind of ['more', 'less', 'move', 'dynamic', 'semantic', 'diff']) {
    add('C04_' + kind, 'OK', () => {
      const a = tables(), b = tables()
      if (kind === 'more') b[6].rows.push(b[6].rows[0])
      if (kind === 'less') b[6].rows.pop()
      if (kind === 'move') b[7].rows.push(b[6].rows.pop())
      if (kind === 'dynamic') b[1].rows[0][1].bytes = Buffer.from('2')
      if (kind === 'semantic' || kind === 'diff') {
        a[6].rows[0][1].bytes = Buffer.from('1.00')
        b[6].rows[0][1].bytes = Buffer.from(kind === 'semantic' ? '1' : '1.01')
      }
      const left = encodeA6Snapshot(a), right = encodeA6Snapshot(b)
      const { BYTE, SEMANTIC } = compareA6Snapshots('S_X1', left, right)
      for (const reports of [BYTE, SEMANTIC]) {
        for (const [i, report] of reports.entries()) {
          const different = (i === (kind === 'dynamic' ? 1 : 6) || (kind === 'move' && i === 7)) &&
            !(kind === 'semantic' && report.mode === 'SEMANTIC')
          check(report.equal === !different)
          if (different && ['more', 'less', 'move'].includes(kind)) {
            const [entry] = report.diff_entries
            const plus = kind === 'more' || i === 7
            check(report.diff_entries.length === 1 && entry.left_multiplicity === 1 &&
              entry.right_multiplicity === (plus ? 2 : 0) && entry.extra_multiplicity === +plus &&
              entry.missing_multiplicity === +!plus)
          }
        }
      }
      check(left.equals(encodeA6Snapshot(a)) && right.equals(encodeA6Snapshot(b)))
    })
  }
}


// The host archives this restricted batch, including rejected runs. Never print it.
const recorded = []
let written = 0
async function save(id, record) {
  check(/^[A-Za-z0-9_-]{1,96}$/u.test(id), 'E_EVIDENCE')
  const bytes = Buffer.from(JSON.stringify(record))
  written += bytes.length
  check(written <= 64 * 1024 * 1024, 'E_EVIDENCE')
  try {
    const dir = path.join(root, id)
    await mkdir(dir, { mode: 0o700 })
    check(await realpath(dir) === dir, 'E_EVIDENCE')
    await writeFile(path.join(dir, 'record.json'), bytes, { flag: 'wx', mode: 0o600 })
  } catch { throw new Fault('E_EVIDENCE') }
  recorded.push({ id, bytes: bytes.length, sha256: sha(bytes) })
}
function argumentsOnly(args) {
  check(args.length === 1 && args[0] === '--vectors', 'E_ARG')
}
function publicFailure(error) {
  return 'B5 ' + category(error)
}
function registerControls(add) {
  for (const [index, error] of [
    new Error('private_marker'), new Error('/private/path'), new Fault('E_ENV_private'),
    new Error('x'.repeat(20000)), { message: 'E_ENV' }, 'raw', null,
  ].entries()) add('F02_REDACT_' + index, 'OK', () => check(publicFailure(error) === 'B5 E_INTERNAL', 'E_REDACT'))
  for (const code of codes) add('F02_' + code, 'OK', () => check(publicFailure(new Fault(code)) === 'B5 ' + code, 'E_REDACT'))
  for (const [index, args] of [[], ['--vectors=1'], ['--vectors', '--vectors'], ['--vectors', '--full'],
    ['--unknown'], ['other'], ['--full'], ['--M1']].entries()) {
    add('F01_ARG_' + index, 'E_ARG', () => argumentsOnly(args))
  }
  add('F03_ARCHIVE', 'E_EVIDENCE', () => save('../outside', {}))
}
async function main() {
  argumentsOnly(process.argv.slice(2))
  check(/^M1-[a-f0-9]{32}$/u.test(process.env.B5_BATCH), 'E_ENV')
  const environment = await provenance()
  const vectors = new Map()
  const add = (id, expected, run) => {
    check(!vectors.has(id) && /^(?:P|C|F)\d\d_[\w-]+$/u.test(id), 'E_VECTOR')
    vectors.set(id, { id, expected, run })
  }
  registerProtocol(add, environment)
  registerControls(add)
  registerEncoding(add)
  const registration = Array.from(vectors.values(), ({ id, expected }) => ({ id, expected }))
  const batch = process.env.B5_BATCH
  check(/^M1-[a-f0-9]{32}$/u.test(batch), 'E_ENV')
  const preflight = { batch, environment, registration, kind: 'synthetic-loopback', databaseInstances: 0,
    pgIdentity: 'not applicable: M1 synthetic peer', scripts: {} }
  for (const name of ['b5-templates', 'b5-observer']) {
    preflight.scripts[name] = await fileHash(new URL('./' + name + '.mjs', import.meta.url))
  }
  await save('registration', preflight)
  const groups = { protocol: { registered: 0, executed: 0, accepted: 0, rejected: 0, deviations: 0 },
    encoding: { registered: 0, executed: 0, accepted: 0, rejected: 0, deviations: 0 } }
  const group = id => id.startsWith('C') ? groups.encoding : groups.protocol
  for (const { id } of registration) group(id).registered++
  let first = null
  for (const { id, expected, run } of vectors.values()) {
    const stats = group(id)
    const start = clock(), log = []
    let actual = 'OK'
    try { await run(log) } catch (err) {
      // Only the codec's private error registry can identify an A6 rejection.
      actual = (id.startsWith('C') ? a6ErrorCode(err) : undefined) ?? category(err)
    }
    stats.executed++
    if (expected !== actual || !log.every(e => e.released)) {
      first = { id, actual, expected }
      stats.deviations++
    } else if (expected === 'OK') stats.accepted++
    else stats.rejected++
    await save(id, { id, expected, actual, elapsed: clock() - start, first, log })
    if (first) break
  }
  await save('index', { batch, files: recorded, groups, first })
  if (first) {
    console.error('B5 ' + first.id + ' ' + (codes.has(first.actual) ? first.actual : 'E_VECTOR'))
    throw new Fault('E_VECTOR')
  }
  check(same(recorded.slice(1, -1).map(r => r.id), registration.map(r => r.id)), 'E_VECTOR')
  for (const [key, g] of Object.entries(groups)) {
    check(g.registered === g.executed && g.executed === g.accepted + g.rejected, 'E_VECTOR')
    console.log('B5', key, 'executed', g.executed, 'accepted', g.accepted, 'rejected', g.rejected)
  }
}

if (import.meta.main) {
  const fatal = error => {
    console.error(publicFailure(error))
    process.exit(1)
  }
  process.once('uncaughtException', fatal)
  process.once('unhandledRejection', fatal)
  main().catch(fatal)
}
