// M1 CLI: a real pg client and a synthetic, in-process loopback server.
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
async function provenance(mountRoot = root) {
  check(process.platform === 'linux' && process.getuid() !== 0 && await realpath(mountRoot) === mountRoot, 'E_ISOLATION')
  const mounts = (await readFile('/proc/self/mountinfo', 'utf8')).trim().split('\n').map(line => line.split(' '))
  const mounted = (target, mode) => mounts.filter(m => m[4] === target && m[5].split(',').includes(mode)).length === 1
  check(mounted('/', 'ro') && mounted(mountRoot, 'rw') && mounted('/app/scripts/b3-2-isolated', 'ro') &&
    mounted('/app/node_modules', 'ro') && mounted('/app/yarn.lock', 'ro') &&
    !mounts.some(m => m[4].includes('docker.sock') || (m[4].startsWith('/var/lib/yiling-space') && m[4] !== mountRoot)), 'E_ISOLATION')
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
function startup(login, database = 'b5') {
  return frame('', integer(196608), str('user'), str(roles[login]), str('database'), str(database),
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


// Synthetic pg_proc/privilege projections. Only the existing ACL and PR templates
// are sent. These role OIDs have no meaning outside the peer.
function helperRows(id, variant) {
  if (id === 'ACL') {
    const names = 'oid pronamespace proname proowner prorettype proretset proargtypes prolang provolatile proparallel prosecdef proisstrict proconfig proacl prosrc'.split(' ')
    const ids = [26, 26, 19, 26, 26, 16, 30, 26, 18, 18, 16, 16, 1009, 1034, 25]
    const sizes = [4, 4, 64, 4, 4, 1, -1, 4, 1, 1, 1, 1, -1, -1, -1]
    const acl = '{' + roles.W + '=X/' + (variant === 'grantor' ? roles.O : roles.T) + '}'
    return { fields: names.map((name, i) => field(name, ids[i], sizes[i])),
      rows: [['9101', '9100', 'b3_2_ordinary_scope_helper', variant === 'owner' ? '9002' : '9001',
        '2249', 't', variant === 'signature' ? '25' : '2950', '9102', 'v', 'u', 't', 'f',
        '{"search_path=pg_catalog, pg_temp"}', acl, 'synthetic']] }
  }
  return { fields: [field('oid', 26, 4), field('oid', 26, 4), field('has_schema_privilege', 16, 1),
    field('has_function_privilege', 16, 1)], rows: [
    ['9002', '9101', variant === 'usage' ? 'f' : 't', variant === 'writer' ? 'f' : 't'],
    ['9003', '9101', 't', variant === 'ordinary' ? 't' : 'f'],
  ] }
}
function helperViolation(catalog, privileges) {
  const [fn] = catalog
  if (catalog.length !== 1 || fn[1] !== '9100' || fn[2] !== 'b3_2_ordinary_scope_helper' ||
    fn[4] !== '2249' || fn[5] !== 't' || fn[6] !== '2950' || fn[10] !== 't') return 'signature'
  if (fn[3] !== '9001') return 'owner'
  if (fn[13] !== '{b3_2_writer=X/b3_2_table_owner}') return 'grantor'
  const [writer, ordinary] = privileges
  if (privileges.length !== 2 || writer[0] !== '9002' || ordinary[0] !== '9003' ||
    privileges.some(row => row[1] !== fn[0] || row[2] !== 't')) return 'usage'
  if (writer[3] !== 't') return 'writer'
  if (ordinary[3] !== 'f') return 'ordinary'
  return null
}
function projection(step, pid, assigned, variant) {
  if (step.id === 'ACL' || step.id === 'PR') return helperRows(step.id, variant)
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
function oracle(step, pid, assigned, repeats = 1, variant) {
  const { fields, rows } = projection(step, pid, assigned, variant)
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
function permitUnsent(facts, probe) {
  const gates = {
    status: facts.before === 'T' || facts.before === 'E',
    enqueued: facts.enqueued, intercepted: facts.intercepted, delivered: !facts.delivered,
    active: facts.exited, control: facts.trusted, empty: facts.empty, retry: !facts.retry, time: facts.now < facts.end,
  }
  for (const [reason, ok] of Object.entries(gates)) {
    if (!ok && probe) probe.reason = reason
    check(ok)
  }
  return facts.before === 'T' ? 'Z' : 'ZE'
}
function closed(facts) {
  check(facts.endCalled && facts.sameSocket && facts.cleanClose && facts.endDone && !facts.forced, 'E_CLEANUP')
}
const wire = packets => packets.map(b => b.toString('base64'))
const frameTags = packets => packets.map(b => String.fromCharCode(b[0])).join('')
let serial = 0

function hooksForClient({ client, queue, sent, con, pg, live, idle, driverState, totals, current }) {
  const query = client.query, push = queue.push, pulse = client._pulseQueryQueue, send = con._send
  client.query = function (config, cb) {
    const r = live()
    check(idle() && config === current().config && this === client && r.query === 0)
    totals.query++
    r.query++
    return query.call(this, config, cb)
  }
  queue.push = function (q) {
    const r = live()
    check(this === queue && !r.push && r.query === 1 && idle() && q instanceof pg.Query &&
      q.text === current().step.sql && q.values === current().step.params && !q.name && !q.rows && !q.binary)
    r.push++
    totals.push++
    const submit = q.submit
    q.submit = function (connection) {
      const record = live()
      check(record.pulse && this === q && connection === con && client._activeQuery === q &&
        !client.readyForQuery && !queue.length && !sent.length && !record.submit)
      record.submit = true
      if (current().intercept) {
        record.intercepted = true
        record.driver.submit = driverState()
        return new Fault('E_PROTOCOL') // pg itself must perform its nextTick exit.
      }
      return submit.call(this, connection)
    }
    const length = push.call(this, q)
    if (current().intercept) r.driver.enqueued = driverState()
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
    check(r.submit && this === con && current().delegated === r.write && bytes.equals(current().tx[r.write]))
    if (!current().delegated++) {
      r.send++
      totals.send++
    }
    return send.call(this, bytes)
  }
}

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
    if (state === 'E' && req.step?.id === 'C') {
      if (attempt) attempt.reason = 'commit_in_aborted_transaction'
      throw new Fault('E_PROTOCOL')
    }
    const previous = steps[cursor - 1]
    if (previous?.id === 'Z' && req.step === previous && req.token === 'Z') {
      if (attempt) attempt.reason = 'rollback_already_consumed'
      throw new Fault('E_PROTOCOL')
    }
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
  function refusedAt(point, probe, expected) {
    const hit = { point, generation, at: clock(), state, deadline: cycle?.record.end ?? Math.min(recovery, entry.cycles.at(-1).end),
      prior: cycle?.record.retainedRFQ ?? entry.cycles.at(-1)?.rfq,
      before: { ...totals }, driver: driverState() }
    entry.probe = hit
    try { probe(hit) } catch (err) {
      check(category(err) === expected, 'E_VECTOR')
      hit.rejected = expected
    }
    hit.after = { ...totals }
    hit.afterDriver = driverState()
    check(hit.rejected && same(hit.before, hit.after), 'E_VECTOR')
  }
  function unsentFacts(record) {
    return { before: state, enqueued: record.push === 1, intercepted: record.intercepted,
      delivered: !!record.write || !!record.send, exited: !queue.length && !sent.length && !client._activeQuery,
      empty: idle(), trusted: bound() && client.getTransactionStatus() === state,
      now: clock(), end: record.end, retry: false }
  }
  function live() {
    check(cycle && !stopped && bound() && cycle.step === steps[cursor] && cycle.record.ordinal === cursor + 1 &&
      clock() < Math.min(cycle.record.end, recovery))
    return cycle.record
  }
  function observedWrite(bytes, ...rest) {
    if (stopped) return false
    if (!state && fault.startKey) {
      const bad = Buffer.from(bytes)
      const at = bad.indexOf(str('database'))
      check(at > 0, 'E_VECTOR')
      bad[at] = 120
      bytes = bad
      entry.startKey = { at, before: { ...totals }, sha: sha(bytes) }
      if (!bytes.equals(startup(steps[0].login))) {
        stop('E_ADMIT')
        return false
      }
    }
    if (!state) {
      check(bytes.equals(startup(steps[0].login)), 'E_ADMIT')
    } else if (closing) {
      check(bytes.equals(frame('X')) && !close.terminate)
      close.terminate = true
    } else {
      const r = live()
      if (r.send === 0 && entry.probe?.point === 'write' && r.intercepted) {
        entry.probe.reason = 'write_before_send'
        throw new Fault('E_PROTOCOL')
      }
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
    if (fault.badLength && type === 'D') {
      entry.lengthHit = { declared: bytes.readInt32BE(entry.lengthOffset), observed: bytes.length - entry.lengthOffset - 4 }
    }
    checkMessage(msg, bytes)
    if (type === 'C' && cycle.step.id === 'C' && msg.text === 'ROLLBACK') {
      check(!r.terminal && expected?.[0] === 67)
      r.returnedRollback = true
    } else if (!expected || !bytes.equals(expected)) {
      r.mismatch = r.frames.length - 1
      throw new Fault('E_PROTOCOL')
    }
    if (type === 'N') (r.events ??= []).push(msg.message)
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
    else {
      if (fault.driver && cycle.step.id === 'ID') {
        entry.driverMismatch = { ordinal: r.ordinal, wirePID: cycle.result.rows[0][2] }
        cycle.result.rows[0][2] = '0'
      }
      crossCheck(cycle.result, cycle.expected)
    }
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
      if (fault.fragment) entry.fragmentPending = true
      else ending = setTimeout(() => { if (!stopped) peer.write(bytes.subarray(3)) }, 2)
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
      if (fault === 'generation') {
        entry.generationFault = { from: generation, to: generation + 1 }
        entry.generation++
      }
    }
    if (step.id === 'S0' && fault === 'parameter') packets[0] = parameter('client_encoding', 'LATIN1')
    if (step.id === 'C') {
      if (fault === 'coalesced') {
        // A conflicting RFQ closes the gate immediately. The same data event
        // can already contain another complete frame. Observe it passively.
        entry.late = { fired: false, submitted: false, received: false }
        ending = setTimeout(guarded(() => {
          entry.late.fired = true
          peer.write(Buffer.concat([packets[0], ready('T'), ready('I')]), err => {
            entry.late.flushed = !err
          })
          entry.late.submitted = true
        }), 2)
        return
      }
      if (fault === 'possible') {
        entry.peerSawCommit = true
        return peer.destroy()
      }
      if (fault === 'rollback') packets[0] = frame('C', str('ROLLBACK'))
      if (fault === 'tailT' || fault === 'tailE') packets[packets.length - 1] = ready(fault.at(-1))
      if (fault === 'missing') return peer.end(packets[0])
      if (fault === 'late') {
        peer.write(packets[0])
        entry.late = { fired: false, submitted: false, received: false }
        ending = wait(125).then(() => {
          entry.late.fired = true
          entry.late.at = clock()
          if (!peer.destroyed && !stopped) {
            entry.late.submitted = true
            peer.write(ready('I'))
          }
        })
        return
      }
    }
    if (fault.badLength && step.id === 'ID') {
      // Last text column is one byte shorter than the actual frame payload.
      const row = Buffer.from(packets[1])
      let pos = 7
      for (let i = 0; i < 2; i++) pos += 4 + row.readInt32BE(pos)
      entry.lengthOffset = pos
      row.writeInt32BE(row.readInt32BE(pos) - 1, pos)
      packets[1] = row
    }
    if (fault.truncate && step.id === 'ID') {
      entry.truncated = packets[1].length - 1
      return peer.end(Buffer.concat([packets[0], packets[1].subarray(0, -1)]))
    }
    if (step.error || step.id === 'Ea' || step.id === 'Ep' || fault === 'admit') {
      const last = packets.pop()
      peer.write(Buffer.concat(packets))
      ending = setTimeout(guarded(() => {
        check(!cycle.record.rfq && cycle.record.terminal)
        if (step.error) check(cycle.record.callbackError && !client._activeQuery)
        const barrier = { before: { ...totals }, generation, driver: driverState(), at: clock(),
          tokens: ['A1', 'La', 'Ea', 'Ep', 'ZE', 'C'] }
        for (const token of barrier.tokens) deny({ ...cycle.request, token })
        barrier.after = { ...totals }
        cycle.record.barrier = barrier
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
      : oracle(step, pid, assigned, fault === 'zero' ? 0 : fault === 'twice' ? 2 : 1, fault.catalog)
    const intercept = (fault === 'unsent' || fault.block) && step.id === 'C'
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
          if (fault.block === 'active') {
            const facts = unsentFacts(record)
            check(!facts.exited && record.driver.callback.active, 'E_VECTOR')
            refusedAt('active', hit => {
              hit.facts = facts
              permitUnsent(facts, hit)
            }, 'E_PROTOCOL')
            stop('E_PROTOCOL')
            return
          }
          queueMicrotask(() => done.resolve())
        }
      } else cycle.result = result
    })
    await done.promise
    check(!stopped)
    if (step.id === 'FH') {
      check(record.terminal === '42501' && state === 'I' && step.role === 'O', 'E_VECTOR')
      entry.helper = { classification: 'permission_denied', ordinal: step.ordinal }
    }
    if (step.id === 'ACL') entry.helper = { catalog: cycle.result.rows, syntheticRoles: { T: '9001', W: '9002', O: '9003' } }
    if (step.id === 'PR') {
      const h = entry.helper
      h.privileges = cycle.result.rows
      h.violation = helperViolation(h.catalog, h.privileges)
      h.before = { ...totals }
      h.classification = h.violation ? 'configuration_denied' : 'catalog_authorized'
      if (h.violation) throw new Fault('E_ACL')
    }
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
      if (fault.block === 'control') socket.destroy()
      const facts = unsentFacts(record)
      if (fault.block === 'time') {
        // Synthetic exhausted budget, not a wall-clock timeout.
        facts.originalDeadline = facts.end
        facts.syntheticDeadline = true
        facts.end = Math.min(facts.end, record.driver.callback.at)
        check(facts.now >= facts.end, 'E_VECTOR')
      }
      if (fault.block && fault.block !== 'retry') {
        const point = fault.block
        if (point === 'write') {
          check(!record.send && !record.write && bound(), 'E_VECTOR')
          refusedAt(point, hit => {
            hit.facts = facts
            socket.write(tx[0])
          }, 'E_PROTOCOL')
        } else {
          check(point === 'time' || (point === 'control' && !facts.trusted), 'E_VECTOR')
          refusedAt(point, hit => {
            hit.facts = facts
            if (point === 'time') hit.deadline = facts.end
            permitUnsent(facts, hit)
          }, 'E_PROTOCOL')
        }
        throw new Fault(point === 'time' ? 'E_TIMEOUT' : 'E_PROTOCOL')
      }
      const next = emergency(step, 'unsent')
      check(permitUnsent(facts) === next.id && next.id === record.expected.next)
      record.exit = facts
      recovery = end
      steps = [...steps.slice(0, cursor + 1), next]
    }
    cycle = undefined
    cursor++
    if (fault.block === 'retry' && step.id === 'Z') {
      check(state === 'I' && record.terminal === 'ROLLBACK' && cursor === steps.length, 'E_VECTOR')
      refusedAt('retry', hit => authorize(request, hit), 'E_PROTOCOL')
      check(entry.probe.reason === 'rollback_already_consumed', 'E_VECTOR')
    }
    if (fault.swap && step.token === fault.swap) {
      const next = steps[cursor]
      const foreign = fault.foreign
      check(state === 'E' && record.terminal === 'PZ004' && record.rfq === 'E' &&
        foreign.scenario !== next.scenario && next.token !== foreign.token && idle(), 'E_VECTOR')
      const attempts = []
      for (const change of [{ scenario: foreign.scenario }, { purpose: 'other-domain' },
        { savepoint: 'f_append' }, { token: foreign.token }]) {
        const request = { ...next, step: next, generation, ...change }
        const attempt = { change, before: { ...totals } }
        reject('E_PROTOCOL', () => authorize(request, attempt))
        check((change.token ? attempt.reason === 'unauthorized_successor' : !matches(next, request, state, generation)) &&
          idle() && clock() < recovery && same(attempt.before, totals), 'E_VECTOR')
        attempts.push({ ...attempt, after: { ...totals } })
      }
      record.swaps = attempts
    }
    if (fault.commit && state === 'E') {
      check(step.next === 'ZE' && record.rfq === 'E' && idle(), 'E_VECTOR')
      const c = fault.commit
      refusedAt('commit_E', hit => authorize({ ...c, step: c, generation, ordinal: cursor + 1 }, hit), 'E_PROTOCOL')
      check(entry.probe.reason === 'commit_in_aborted_transaction', 'E_VECTOR')
    }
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
    hooksForClient({ client, queue, sent, con, pg, live, idle, driverState, totals, current: () => cycle })
    con.on('message', guarded(message))
    con.on('message', msg => {
      if (stopped && entry.late && msg.name === 'readyForQuery' && msg.status === 'I') {
        entry.late.received = true
        entry.late.afterStop = { ...totals }
      }
    })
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
      if (remainder.length && (!fault.fragment || !entry.fragment)) entry.fragment = { length: remainder.length, generation }
      if (entry.fragmentPending && remainder.length === 3) {
        entry.fragmentPending = false
        peer.write(Buffer.concat(startPackets).subarray(3))
      }
      if (rx.length > 1) entry.combined = { count: rx.length, generation }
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
    if (fault.omit) {
      closed(close)
      entry.closeProjection = { ...close, [fault.omit]: false }
      closed(entry.closeProjection)
    }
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
    if (fault !== 'late') clearTimeout(ending)
    socket.destroy()
    peer?.destroy()
    if (fault === 'late' && ending) await ending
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
  const sample = oracle(target, 3001, false)
  const changed = sample.packets.slice()
  mutate(changed, sample)
  const index = changed.findIndex((packet, i) => !sample.packets[i]?.equals(packet))
  check(index >= 0, 'E_VECTOR')
  add(id, 'E_UNKNOWN', async log => {
    try { await session(steps, log, { target, mutate }) } catch (error) {
      if (category(error) !== 'E_UNKNOWN') throw error
      const [entry] = log
      const record = entry.cycles.at(-1)
      const hit = entry.injection
      check(hit?.ordinal === ordinal && hit.index === index && entry.cycles.length === ordinal && record.mismatch === hit.index &&
        record.frames.at(-1).bytes === hit.received[hit.index] && entry.close.forced && entry.released, 'E_VECTOR')
      throw error
    }
    throw new Fault('E_VECTOR')
  }, { steps, injection: { ordinal, index, input: wire(changed), examplePid: 3001 } })
}

function registerRecovery(add) {
  const steps = aclPlan('helpers', oid)
  for (const block of ['active', 'write', 'time', 'control', 'retry']) {
    const expected = block === 'retry' ? 'OK' : block === 'time' ? 'E_TIMEOUT' : 'E_PROTOCOL'
    add('P05_INTERCEPT_' + block, expected, async log => {
      let failure
      try { await session(steps, log, { block }) } catch (error) { failure = error }
      const [e] = log
      const c = e.cycles.find(r => r.template === 'C')
      check(e.released && e.probe?.point === block && e.probe.generation === e.generation &&
        c.retainedRFQ.status === 'T' && c.query === 1 && c.push === 1 && !c.send && !c.write &&
        !c.frames.length && !c.rfq && !c.terminal, 'E_VECTOR')
      if (['time', 'active', 'control'].includes(block)) check(e.probe.reason === block, 'E_VECTOR')
      const { reason, facts, at, deadline } = e.probe
      if (block === 'write') check(reason === 'write_before_send' && facts.trusted && !facts.delivered &&
        facts.now <= at && at < deadline && deadline <= c.end, 'E_VECTOR')
      if (block === 'time') check(facts.syntheticDeadline === true && facts.originalDeadline === c.end &&
        deadline === Math.min(c.end, c.driver.callback.at) && facts.end === deadline &&
        deadline <= facts.now && facts.now <= at, 'E_VECTOR')
      if (block === 'retry') {
        const z = e.cycles.at(-1)
        check(!failure && z.template === 'Z' && z.end === c.end && z.rfq === 'I' && z.write === 1, 'E_VECTOR')
        closed(e.close)
      } else {
        check(category(failure) === expected && e.close.forced && e.cycles.at(-1) === c, 'E_VECTOR')
        throw failure
      }
    }, { steps, block })
  }
  add('P05_POSSIBLE', 'E_UNKNOWN', async log => {
    try { await session(steps, log, 'possible') } catch (err) {
      const [e] = log
      check(e.peerSawCommit && e.close.forced && !e.close.endCalled && e.cycles.at(-1).write === 1 &&
        same(e.failure.totals, e.totals), 'E_VECTOR')
      throw err
    }
  }, { steps, fault: 'possible' })
  const aborted = plan('D-no-rollback', 'original', oid).writers[0]
  const commit = plan('A', 'original', oid).writers[0].at(-1)
  add('P05_E_DRIVER', 'OK', async log => {
    const e = await session(aborted, log, { commit })
    const [k, z] = e.cycles.slice(-2)
    check(e.probe?.reason === 'commit_in_aborted_transaction' && k.rfq === 'E' && k.terminal === 'PZ004' &&
      e.probe.driver.getter === 'E' && e.probe.at >= k.acceptedAt && e.probe.at <= z.start &&
      z.template === 'ZE' && z.terminal === 'ROLLBACK' && z.rfq === 'I' && z.acceptedAt < z.end &&
      z.end <= Math.min(k.end, k.w0 + 5000) && !e.cycles.some(r => r.template === 'C'), 'E_VECTOR')
    closed(e.close)
  }, { steps: aborted, injection: 'C after K!miss, before ZE' })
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
    }, { mutation: key, change: change.toString() })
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
  ]) add(id, expected, async log => {
    try { await session(steps, log, fault) } catch (error) {
      if (fault === 'late') {
        const e = log[0], c = e.cycles.at(-1)
        check(e.late?.fired && !e.late.submitted && !e.late.received && e.late.at >= c.end &&
          e.failure.at >= c.end && e.close.forced && !c.rfq && same(e.failure.totals, e.totals), 'E_VECTOR')
      }
      throw error
    }
  }, { steps, fault })
  const facts = { before: 'T', enqueued: true, intercepted: true, delivered: false, exited: true,
    empty: true, trusted: true, now: 1, end: 2, retry: false }
  for (const key of ['enqueued', 'intercepted', 'delivered', 'exited', 'empty', 'trusted', 'retry', 'now']) {
    const input = { ...facts, [key]: key === 'now' ? facts.end : !facts[key] }
    add('P05_BLOCK_' + key, 'E_PROTOCOL', () => permitUnsent(input), { facts: input })
  }
  add('P05_E', 'OK', () => check(permitUnsent({ ...facts, before: 'E' }) === 'ZE'),
    { facts: { ...facts, before: 'E' }, permitted: 'ZE' })
  for (const key of ['endCalled', 'sameSocket', 'cleanClose', 'endDone']) {
    const input = { endCalled: true, sameSocket: true, cleanClose: true, endDone: true, [key]: false }
    add('P06_CLOSE_' + key, 'E_CLEANUP', () => closed(input), { close: input })
  }
  for (const name of ['helpers', 'ungrant', 'forbidden', 'revoke', 'deny', 'cleanup']) {
    const steps = aclPlan(name, oid)
    add('P07_' + name, 'OK', async log => {
      const run = await session(steps, log)
      if (name === 'forbidden') {
        const fh = run.cycles.at(-1)
        check(fh.template === 'FH' && fh.role === 'O' && fh.terminal === '42501' &&
          fh.rfq === 'I' && fh.acceptedAt && fh.waitedForRFQ && run.released, 'E_VECTOR')
      }
    }, { steps })
  }
  catalogControl(add, 'P07_ACL', 'ordinary')
  catalogControl(add, 'P07_ACL_USAGE', 'usage')
  const unexpected = { ...plan('F1', 'event', oid), writers: [unexpectedPrepare(oid)] }
  add('P04_UNEXPECTED_F1', 'E_ASSERT', async log => {
    await exercise(unexpected, log)
    const [v, run] = log
    const commit = run.cycles.at(-1)
    check(run.cycles.some(r => r.template === 'Lp') && commit.terminal === 'COMMIT' &&
      commit.rfq === 'I' && v.cycles[38].template === 'RO' && v.cycles[38].start > commit.acceptedAt &&
      v.cycles.at(-1).rfq === 'I' && run.close.endDone, 'E_VECTOR')
    throw new Fault('E_ASSERT')
  }, { spec: unexpected, injection: 'unexpected prepare success' })
  for (const scenario of scenarios) {
    const builds = scenario.startsWith('probe') ? ['original'] : ['original', 'event']
    for (const build of builds) {
      const spec = plan(scenario, build, oid)
      const group = scenario.startsWith('E-') ? 'P09' : ['C1', 'D-no-rollback', 'F1', 'probe3'].includes(scenario) ? 'P04' : 'P03'
      add(group + '_' + scenario + '_' + build, 'OK', log => exercise(spec, log), { spec })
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
            }, { steps, predecessor: step.ordinal, forbidden: token })
          }
          add(id + '_sqlstate', 'E_PROTOCOL', () => checkTranscript([problem(step.error)], [problem('XX000/other')]),
            { registered: step.error, replacement: 'XX000/other', step: step.token })
        }
      }
    }
  }
  for (const count of ['zero', 'twice']) {
    const spec = plan('C3-release', 'event', oid)
    add('P08_D5_' + count, 'OK', log => exercise(spec, log, count), { spec, fault: count })
  }
  const traffic = plan('probe3', 'original', oid)
  add('P02_BACKPRESSURE', 'OK', async log => {
    const run = await session(traffic.writers[0], log)
    check(run.cycles.some(c => c.backpressure && c.drained && c.write === 5))
    check(run.cycles.some(c => c.template === 'PP!null' && c.waitedForRFQ))
  }, { steps: traffic.writers[0], injection: 'corked extended query, highWaterMark=1' })
  registerPackets(add)
}
function catalogControl(add, id, variant) {
  const steps = aclPlan('catalog', oid)
  add(id, variant ? 'E_ACL' : 'OK', async log => {
    let failure
    try { await session(steps, log, { catalog: variant }) } catch (error) { failure = error }
    const [e] = log
    check(e.released && e.helper?.violation === variant && ['ACL', 'PR'].every(name => {
      const r = e.cycles.find(c => c.template === name)
      return r?.rfq === 'T' && r.role === 'T' && r.acceptedAt && r.write === 5
    }), 'E_VECTOR')
    if (variant) {
      check(category(failure) === 'E_ACL' && e.close.forced && same(e.helper.before, e.totals), 'E_VECTOR')
      throw failure
    }
    check(!failure && e.cycles.at(-1).rfq === 'I', 'E_VECTOR')
    closed(e.close)
  }, { steps, catalog: variant })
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
    verifyRecovery(writers[i], run)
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
    add('P01_KEYS_' + name, 'E_PROTOCOL', () => checkTranscript([start], [bytes]), { startup: wire([bytes]) })
  }
  const status = settings.slice(0, 3).map(s => parameter(...s))
  add('P01_STATUS_ORDER', 'E_PROTOCOL', () => checkTranscript(status, status.toReversed()), { input: wire(status.toReversed()) })
  add('P01_STATUS_OWNER', 'E_PROTOCOL', () => checkTranscript([], [status[0]]), { input: wire([status[0]]) })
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
      add('P08_NOTICE_' + n + '_' + id, 'E_PROTOCOL', () => checkTranscript(expected, packets), { input: wire(packets), events: messages })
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
    add('P10_' + key, 'E_PROTOCOL', () => checkTranscript([description([f])], [description([{ ...f, [key]: value }])]), { key, value })
    packetControl(add, 'P10_WIRE_' + key, admission, admission[0], (reply, { fields }) => {
      reply[0] = description([{ ...fields[0], [key]: value }, ...fields.slice(1)])
    })
  }
  const row = [null, 'null', '"null"', '']
  for (let i = 0; i < row.length; i++) {
    const bad = row.with(i, row[(i + 1) % row.length])
    add('P10_NULL_' + i, 'E_PROTOCOL', () => checkMessage({ name: 'dataRow', fields: bad, length: data(row).length - 1 }, data(row)), { row, bad })
  }
  add('P10_COUNT', 'E_PROTOCOL', () => checkTranscript([data(row)], [data(row.slice(1))]), { row, removeFirst: true })
  add('P10_LENGTH', 'E_PROTOCOL', () => takeFrames(Buffer.concat([Buffer.from('D'), integer(-2)]), () => {}), { type: 'D', length: -2 })
  add('P10_DRIVER', 'E_PROTOCOL', () => crossCheck({ fields: [], rows: [row] }, { fields: [], rows: [] }), { row, expectedRows: 0 })
}


function verifyRecovery(steps, run) {
  check(run.cycles.length === steps.length, 'E_VECTOR')
  for (const [i, step] of steps.entries()) {
    const r = run.cycles[i], next = run.cycles[i + 1]
    check(step.token === r.template && r.rfq === step.after && r.acceptedAt !== undefined &&
      (next?.template ?? null) === step.next, 'E_VECTOR')
    if (step.error || ['Ea', 'Ep'].includes(step.id)) {
      const b = r.barrier
      check(b && r.waitedForRFQ && b.generation === run.generation && b.at < r.acceptedAt &&
        same(b.before, b.after) && (!step.error || (r.callbackAt <= b.at && r.terminal === step.error.split('/')[0])), 'E_VECTOR')
    }
    if (step.error && step.id === 'C') check(!next && r.rfq === 'I', 'E_VECTOR')
    if (step.token === 'X!partial') {
      const tail = run.cycles.slice(i + 1)
      check(tail[0].template === 'Ea' && tail[0].rfq === 'T' &&
        tail.slice(1, -1).map(x => x.template).join(' ') === 'BD A1 A2 A3 A4 A5 A6 A7 A8 A9 BD' &&
        tail.at(-1).template === 'Z' && tail.at(-1).rfq === 'I', 'E_VECTOR')
    }
    if (step.id === 'PP' && step.error) check(next.template === 'ZE' && next.rfq === 'I', 'E_VECTOR')
  }
}

// D6 is an offline scheduler model only. No control flow from this function
// can start another peer, and even an eligible M3 deviation fails the batch.
function scheduleModel(phase, failure, startNext) {
  if (phase === 'M3' && failure.kind === 'business' && failure.first && failure.trusted &&
    failure.closed && failure.cleaned && failure.evidence && failure.c1Valid &&
    !failure.c3Unexpected && !failure.c5Missing) startNext()
  return 'failed'
}
function registerAdditional(add) {
  registerRecovery(add)
  for (const variant of [null, 'owner', 'signature', 'grantor', 'writer']) {
    catalogControl(add, 'P07_CATALOG_' + (variant ?? 'success'), variant)
  }
  const simple = aclPlan('helpers', oid)
  const first = plan('A', 'original', oid).writers[0]
  const controls = [
    ['P01_START_KEY', 'E_ADMIT', { startKey: true }, e => e.startKey && same(e.startKey.before, counts()) && !e.cycles.length],
    ['P06_COALESCED_LATE', 'E_UNKNOWN', 'coalesced', e => e.late?.fired && e.late.submitted &&
      e.late.received && same(e.late.afterStop, e.totals) && !e.close.endCalled && !e.cycles.at(-1).rfq],
    ['P10_BAD_LENGTH', 'E_UNKNOWN', { badLength: true }, e => e.lengthHit?.declared === e.lengthHit?.observed - 1],
    ['P10_TRUNCATED', 'E_UNKNOWN', { truncate: true }, e => e.truncated > 0 && e.fragment?.length === e.truncated &&
      e.cycles[0].frames.length === 1 && !e.cycles[0].rfq],
    ['P10_DRIVER_WIRE', 'E_UNKNOWN', { driver: true }, e => e.driverMismatch?.wirePID === String(e.pid) &&
      e.cycles[0].rfq === 'I' && e.cycles[0].acceptedAt === undefined],
  ]
  for (const omit of ['endCalled', 'sameSocket', 'cleanClose', 'endDone']) {
    controls.push(['P06_MISSING_' + omit, 'E_CLEANUP', { omit }, e => e.close[omit] && e.closeProjection?.[omit] === false])
  }
  for (const [id, expected, fault, hit] of controls) {
    add(id, expected, async log => {
      try { await session(simple, log, fault) } catch (err) {
        const [e] = log
        check(hit(e) && e.released && e.close.forced && same(e.failure.totals, e.totals), 'E_VECTOR')
        throw err
      }
      throw new Fault('E_VECTOR')
    }, { steps: simple, fault })
  }
  for (const [scenario, swap, other, token] of [
    ['C1', 'K!scope', 'D-no-rollback', 'ZE'], ['D-no-rollback', 'K!miss', 'C1', 'Ea'],
  ]) {
    const steps = plan(scenario, 'event', oid).writers[0]
    const foreign = plan(other, 'event', oid).writers[0].find(s => s.token === token)
    add('P04_SWAP_' + scenario, 'OK', async log => {
      const run = await session(steps, log, { swap, foreign })
      verifyRecovery(steps, run)
      check(run.cycles.find(c => c.template === swap).swaps.length === 4, 'E_VECTOR')
    }, { steps, swap, other, token })
  }
  for (const [name, phase, change, expected] of [
    ['eligible', 'M3', {}, 1], ['M1', 'M1', {}, 0], ['C3_release', 'M3', { c3Unexpected: true }, 0],
    ['C5', 'M3', { c5Missing: true }, 0], ['second', 'M3', { first: false }, 0],
    ['unknown', 'M3', { kind: 'unknown' }, 0], ['cleanup', 'M3', { cleaned: false }, 0],
    ['C1_invalid', 'M3', { c1Valid: false }, 0], ['untrusted', 'M3', { trusted: false }, 0],
    ['unclosed', 'M3', { closed: false }, 0], ['no_evidence', 'M3', { evidence: false }, 0],
  ]) {
    const failure = { kind: 'business', first: true, trusted: true, closed: true, cleaned: true, evidence: true,
      c1Valid: true, ...change }
    add('P08_D6_' + name, 'OK', (log, result) => {
      result.starts = 0
      result.outcome = scheduleModel(phase, failure, () => result.starts++)
      check(result.outcome === 'failed' && result.starts === expected, 'E_VECTOR')
    }, { phase, failure, expectedStarts: expected })
  }
  const a1 = first.find(s => s.id === 'A1')
  packetControl(add, 'P10_ORDER', first, a1, (packets, output) => {
    packets[0] = description(output.fields.toReversed())
  })
  for (const [i, pos] of [9, 2, 6, 3].entries()) {
    packetControl(add, 'P10_WIRE_NULL_' + i, first, a1, (packets, output) => {
      const row = output.rows[0]
      const variants = [null, 'null', '"null"', '']
      check(row[pos] === variants[i], 'E_VECTOR')
      packets[1] = data(row.with(pos, variants[(i + 1) % 4]))
    })
  }
  packetControl(add, 'P10_WIRE_COUNT', first, a1, (packets, output) => {
    packets[1] = data(output.rows[0].slice(1))
  })
  packetControl(add, 'P01_ORDER', first, first[3], packets => {
    const firstPacket = packets.shift()
    packets.splice(1, 0, firstPacket)
  })
  packetControl(add, 'P01_OWNER', first, first[4], packets => packets.unshift(parameter(...settings[0])))
  packetControl(add, 'P01_NAME', first, first[3], packets => { packets[0] = parameter('other', 'UTF8') })
  add('P02_CHUNKS', 'OK', async log => {
    const run = await session(simple, log, { fragment: true })
    check(run.fragment?.length === 3 && run.combined?.count > 1, 'E_VECTOR')
  }, { steps: simple, fault: 'fragment' })
}

function registerEncoding(add) {
  const tables = () => adapt(fixture()).tables
  for (const mode of ['READER', 'V0']) {
    add('C01_' + mode, 'OK', () => {
      const view = adapt(fixture(mode))
      check(view.tables.length === 9 && view.tables.flatMap(t => t.rows[0]).length === 83 &&
        view.tables[8].rows.length === 6 && !!view.gate === (mode === 'V0'))
      check(roundTripA6Snapshot(view.tables).equals(roundTripA6Snapshot(tables())))
    }, { mode, tables: 9, columns: 83 })
    for (const extra of [0, 1]) {
      add('C02_RAW_' + mode + '_' + extra, extra ? 'E_LIMIT_BYTES' : 'OK', () => {
        const f = fixture(mode)
        f.results[8].result.rows[0][2] += 'a'.repeat(RAW_LIMIT - adapt(f).receivedBytes + extra)
        check(adapt(f).receivedBytes === RAW_LIMIT)
      }, { mode, rawBytes: RAW_LIMIT + extra })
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
  }, { mode: 'V0', mutation: key, change: change.toString() })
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
  add('C02_TRUNCATED', 'E_TRUNCATED', () => decodeA6Snapshot(Buffer.alloc(1)), { bytes: '00' })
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
    }, { rows: ROW_LIMIT + extra })
    add('C02_BYTES_' + extra, extra ? 'E_LIMIT_BYTES' : 'OK', () => {
      const t = tables()
      const pad = t[8].rows[0][2]
      pad.bytes = Buffer.alloc(pad.bytes.length + BYTE_LIMIT - encodeA6Snapshot(t).length + extra, 97)
      check(roundTripA6Snapshot(t).length === BYTE_LIMIT)
    }, { encodedBytes: BYTE_LIMIT + extra })
  }
  const key = (s, limits) => jsonbSemanticKey(Buffer.from(s), limits)
  for (const [i, [left, right, equal]] of [
    ['1.00', '1e0', true], ['1.0', '1', true], ['-0', '0', true],
    ['9007199254740992', '9007199254740993', false], ['1.000000000000000001', '1.000000000000000002', false],
    ['{"a":1,"b":2}', '{"b":2,"a":1}', true], ['[1,2]', '[2,1]', false],
    ['{"a":1,"a":2}', '{"a":2}', true], ['{"a":0,"\\u0061":1}', '{"a":1}', true],
    ['"é"', '"e\\u0301"', false], ['"\\ud83d\\ude00"', '"😀"', true],
    ['false', '0', false], ['null', '"null"', false], ['true', '1', false],
  ].entries()) add('C03_PAIR_' + i, 'OK', () => check(key(left).equals(key(right)) === equal), { left, right, equal })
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
  ].entries()) add('C03_REJECT_' + i, error, () => key(s, limits), { bytes: Buffer.byteLength(s), sha256: sha(s), limits })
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
  ].entries()) add('F02_REDACT_' + index, 'OK', () => check(publicFailure(error) === 'B5 E_INTERNAL', 'E_REDACT'),
    { sentinel: ['marker', 'path', 'dynamic-code', 'oversize', 'object', 'string', 'null'][index] })
  for (const code of codes) add('F02_' + code, 'OK', () => check(publicFailure(new Fault(code)) === 'B5 ' + code, 'E_REDACT'), { code })
  for (const [index, args] of [[], ['--vectors=1'], ['--vectors', '--vectors'], ['--vectors', '--full'],
    ['--unknown'], ['other'], ['--full'], ['--M1']].entries()) {
    add('F01_ARG_' + index, 'E_ARG', () => argumentsOnly(args), { args })
  }
  add('F03_ARCHIVE', 'E_EVIDENCE', () => save('../outside', {}), { mutation: 'path traversal' })
}
// Reference shared programs by index. Expectations are constructed before any
// peer is opened, and never inferred from a run's observations.
const clauses = {
  P01: '5.2', P02: '5.4', P03: '5.3', P04: '5.3.1', P05: '5.3', P06: '5.3',
  P07: '5.2/5.4', P08: '6.1/6.2', P09: '6.1.1', P10: '5.4',
  C01: '5.2', C02: '5.4', C03: '5.4', C04: '5.4', F01: '9', F02: '7.4', F03: '7.4',
}
function expectedProgram(steps, input) {
  const { fault, block, injection, catalog } = input
  const cut = fault === 'startup' || fault?.startKey ? 0
    : ['admit', 'pid', 'generation', 'duplicate', 'reorder', 'truncated', 'disconnect'].includes(fault) ||
      fault?.driver || fault?.truncate || fault?.badLength ? 1
      : fault === 'parameter' ? 4 : injection?.ordinal ?? (catalog ? steps.findIndex(s => s.id === 'PR') + 1 : steps.length)
  const program = steps.slice(0, cut)
  if (fault === 'unsent' || block === 'retry') program.push(emergency(steps.at(-1), 'unsent'))
  return program.map(s => {
    const intercept = s.id === 'C' && (fault === 'unsent' || block)
    const tx = s.params.length ? 'PBDES' : 'Q'
    const repeated = s.observed ? fault === 'zero' ? 0 : fault === 'twice' ? 2 : 1 : 1
    const expected = oracle(s, 3001, false, repeated, catalog)
    const row = { ordinal: s.ordinal, token: s.token, scenario: s.scenario, build: s.build,
      domain: s.savepoint, role: s.role, sql: s.hash, params: s.params, state: s.before,
      tx, rx: frameTags(expected.packets), counts: [1, 1, 1, tx.length], terminal: s.error?.split('/')[0] ?? expected.tag,
      rfq: s.after, events: Array(repeated).fill(s.notices).flat(), next: s.next, forbidden: 'except-next' }
    if (intercept) Object.assign(row, { tx: '', rx: '', counts: [1, 1, 0, 0], terminal: null, rfq: null,
      next: block && block !== 'retry' ? null : 'Z' })
    if (s.ordinal !== cut) return row
    if (injection?.ordinal) {
      row.rx = injection.input.slice(0, injection.index + 1).map(b => Buffer.from(b, 'base64').toString()[0]).join('')
      row.rejectAt = injection.index
      row.events = s.notices.slice(0, (row.rx.slice(0, row.rejectAt).match(/N/gu) ?? []).length)
    }
    if (fault === 'late') row.timeoutMs = 75
    if (fault === 'admit') Object.assign(row, { rx: 'EZ', terminal: '42501', rfq: 'I' })
    if (fault === 'rollback') row.terminal = 'ROLLBACK'
    if (fault === 'pid' || fault?.badLength) row.rx = 'TD'
    if (fault === 'duplicate') row.rx = 'TDCC'
    if (fault === 'reorder') row.rx = 'Z'
    if (fault === 'parameter') row.rx = 'S'
    if (fault === 'generation' || fault === 'disconnect' || fault === 'possible' || fault === 'truncated') row.rx = ''
    if (fault?.truncate) row.rx = 'T'
    if (fault === 'missing' || fault === 'late') row.rx = 'C'
    if (injection?.ordinal || ['pid', 'duplicate', 'reorder', 'parameter', 'generation', 'disconnect',
      'possible', 'truncated', 'missing', 'late', 'tailT', 'tailE', 'coalesced'].includes(fault) ||
      fault?.truncate || fault?.badLength) {
      row.rfq = null
      if (!/[CE]/u.test(row.rx.slice(0, row.rejectAt ?? row.rx.length))) row.terminal = null
    }
    if (cut < steps.length || catalog) row.next = null
    return row
  })
}
function offlineInput(id) {
  const fixturesById = {
    C02_TYPES: 'UTC last microsecond, int8, xid8, bytea, empty table',
    C02_UTF8: 'registry implementation byte ff',
    C03_SQL_NULL: 'SQL NULL vs JSON null',
    C03_DEPTH: '16374 nested arrays',
    C03_NUMERIC: '1e131071 and 1e-16383',
    C03_MAX: '524287 elements and 209715 keys at 1048576 bytes',
    C03_OVER: 'last 0 replaced by 11, key limit +1',
    C03_INPUT_OVER: '1048577 bytes',
    C04_INVARIANT: 'BYTE equal and SEMANTIC unequal',
    C04_more: 'main row multiplicity 1 to 2',
    C04_less: 'main row multiplicity 1 to 0',
    C04_move: 'main to alt',
    C04_dynamic: 'backend PID changed',
    C04_semantic: '1.00 vs 1',
    C04_diff: '1.00 vs 1.01',
  }
  return fixturesById[id]
}
function preregister(vectors) {
  const programs = [], keys = new Map(), registration = []
  let cycles = 0, wireBytes = 0, frames = 0
  for (const { id, expected, recipe, run } of vectors.values()) {
    const { spec, steps, ...input } = recipe
    const plans = spec ? [spec.verifier, ...spec.writers] : steps ? [steps] : []
    const refs = plans.map(p => {
      const rows = expectedProgram(p, input)
      cycles += rows.length
      for (const [i, row] of rows.entries()) {
        const step = p[i] ?? emergency(p.at(-1), 'unsent')
        const { packets } = oracle(step, 3999, true, input.fault === 'twice' ? 2 : 1, input.catalog)
        const bytes = wire([...frontend(step), ...packets])
        wireBytes += 2 * Buffer.byteLength(JSON.stringify(bytes))
        frames += row.rx.length
      }
      const key = sha(JSON.stringify(rows))
      if (!keys.has(key)) {
        keys.set(key, programs.length)
        programs.push(rows)
      }
      return keys.get(key)
    })
    const clause = clauses[id.slice(0, 3)]
    check(clause && (refs.length || Object.keys(input).length || offlineInput(id)), 'E_VECTOR')
    registration.push({ id, expected, clause: 'v0.6/' + clause, input: { fixture: id, ...input },
      evidence: id + '/record.json', implementation: sha(run.toString()),
      trigger: input.injection ?? input.block ?? input.fault ?? input.mutation ?? id,
      cleanup: refs.length ? 'all sockets and listeners released' : 'no transport',
      offlineInput: refs.length ? undefined : offlineInput(id),
      protocol: refs.length ? { programs: refs, startup: input.fault?.startKey ? 'blocked before write'
        : input.fault === 'startup' ? 'reject Z/T' : 'R S K Z/I',
        deadlineMs: { startup: 5000, command: 25000, session: 300000, recovery: 5000,
          close: input.fault === 'close' ? 100 : 4000, destroy: 1000 },
        deadlineRule: input.block === 'time' ? 'synthetic min(command, callback)' : 'min(session, command, recovery)',
        writeRejection: input.block === 'write' ? 'write_before_send' : undefined,
        dynamic: 'one generation per socket, PID=3000+generation, monotonic time, proofOID=19001',
        forbiddenDelta: [0, 0, 0, 0] } : { frames: null, state: null, counts: null, events: null, terminal: null,
        next: null, deadline: null, reason: id.startsWith('C') ? 'pure encoding' : 'offline control' } })
  }
  // Stage A registration order and fixed classifications, before the 44 additions.
  const original = registration.filter((_, i) => i < 470 || i >= 514)
  check(registration.length === 609 && sha(JSON.stringify(original.map(v => [v.id, v.expected]))) ===
    '8747b7a8bc8db90bcf00dcc3dff2129109d8c9317dc7c15ee5184d0262742da9', 'E_VECTOR')
  const metadata = Buffer.byteLength(JSON.stringify({ registration, programs }))
  const estimate = { metadata, cycles, frames, wireBytes,
    bytes: metadata + wireBytes + cycles * 1024 + frames * 96 + registration.length * 2048,
    limit: 64 * 1024 * 1024, basis: 'wire x2 plus 1024/cycle, 96/frame and 2048/vector; save meters actual bytes' }
  check(estimate.bytes <= estimate.limit, 'E_EVIDENCE')
  return { registration, programs, estimate }
}

// Public CI uses the same fixed vector registry; it never reads a private M1 archive.
export function m4VectorRegistration(environment) {
  check(environment && typeof environment === 'object', 'E_ADMIT')
  const vectors = new Map()
  const add = (id, expected, run, recipe = {}) => {
    check(!vectors.has(id) && /^(?:P|C|F)\d\d_[\w-]+$/u.test(id), 'E_VECTOR')
    vectors.set(id, { id, expected, run, recipe })
  }
  registerProtocol(add, environment)
  registerAdditional(add)
  registerControls(add)
  registerEncoding(add)
  return preregister(vectors)
}
export function validateM4Environment(environment) {
  validateEnvironment(environment)
  return true
}

function verifyObservation(vector, programs, log, observations) {
  const refs = vector.protocol.programs ?? []
  if (refs.length !== log.length) return false
  if (!refs.length) return vector.input.expectedStarts === undefined || observations.starts === vector.input.expectedStarts
  for (const [i, e] of log.entries()) {
    const rows = programs[refs[i]]
    if (!e.released || e.cycles.length !== rows.length) return false
    if (e.failure && (!same(e.failure.totals, e.totals) || !e.close.forced)) return false
    if (!e.failure && !(e.close.cleanClose && e.close.sameSocket && e.close.endCalled && e.close.endDone)) return false
    for (const [j, actual] of e.cycles.entries()) {
      const p = rows[j]
      const expectedGeneration = vector.input.fault === 'generation' ? e.generationFault?.from : e.generation
      if (actual.generation !== expectedGeneration || actual.pid !== e.pid ||
        actual.end > Math.min(e.limit, actual.start + (p.timeoutMs ?? 25000)) ||
        actual.scenario !== p.scenario || actual.build !== p.build ||
        !same(actual.events ?? [], p.events) || (e.cycles[j + 1]?.template ?? null) !== p.next ||
        actual.ordinal !== p.ordinal || actual.template !== p.token || actual.before !== p.state ||
        actual.role !== p.role || actual.domain !== p.domain || actual.actualSQL !== p.sql ||
        !same(p.counts, [actual.query, actual.push, actual.send, actual.write]) ||
        frameTags(actual.sent.map(b => Buffer.from(b, 'base64'))) !== p.tx ||
        actual.frames.map(f => f.type).join('') !== p.rx ||
        (actual.terminal ?? null) !== p.terminal || (actual.rfq ?? null) !== p.rfq ||
        (p.rejectAt !== undefined && actual.mismatch !== p.rejectAt)) {
        observations.difference = { connection: i, ordinal: p.ordinal }
        return false
      }
    }
  }
  return true
}
async function main() {
  argumentsOnly(process.argv.slice(2))
  check(/^M1-[a-f0-9]{32}$/u.test(process.env.B5_BATCH), 'E_ENV')
  const environment = await provenance()
  const vectors = new Map()
  const add = (id, expected, run, recipe = {}) => {
    check(!vectors.has(id) && /^(?:P|C|F)\d\d_[\w-]+$/u.test(id), 'E_VECTOR')
    vectors.set(id, { id, expected, run, recipe })
  }
  registerProtocol(add, environment)
  registerAdditional(add)
  registerControls(add)
  registerEncoding(add)
  const { registration, programs, estimate } = preregister(vectors)
  const batch = process.env.B5_BATCH
  check(/^M1-[a-f0-9]{32}$/u.test(batch), 'E_ENV')
  const preflight = { batch, environment, registration, programs, estimate, kind: 'synthetic-loopback', databaseInstances: 0,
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
    const start = clock(), log = [], observations = {}
    const registered = registration[stats.executed + (id.startsWith('C') ? groups.protocol.registered : 0)]
    check(registered.id === id, 'E_VECTOR')
    let actual = 'OK'
    try { await run(log, observations) } catch (err) {
      // Only the codec's private error registry can identify an A6 rejection.
      actual = (id.startsWith('C') ? a6ErrorCode(err) : undefined) ?? category(err)
    }
    stats.executed++
    const cleaned = log.every(e => e.released)
    const trigger = verifyObservation(registered, programs, log, observations)
    if (!trigger && !observations.difference) observations.difference = { stage: 'registration or cleanup' }
    if (expected !== actual || !cleaned || !trigger) {
      first = { id, actual, expected, difference: observations.difference ?? 'category' }
      stats.deviations++
    } else if (expected === 'OK') stats.accepted++
    else stats.rejected++
    await save(id, { id, actual, elapsed: clock() - start, first, log, observations, trigger, cleaned,
      registration: { sha256: recorded[0].sha256, id } })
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

// M2 only. Authentication is consumed in memory before the evidence stream opens.
// No password, SASL bytes or BackendKeyData secret ever enter the transcript.
export async function m2Environment() {
  check(/^M2-[a-f0-9]{32}$/u.test(process.env.B5_BATCH), 'E_ADMIT')
  return provenance(root.replace('/M1/worker', '/M2/worker'))
}

function diagnosticFields(bytes) {
  const fields = {}
  let pos = 5
  while (pos < bytes.length - 1) {
    const k = String.fromCharCode(bytes[pos++])
    const end = bytes.indexOf(0, pos)
    check(end >= pos && !Object.hasOwn(fields, k))
    fields[k] = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(pos, end))
    pos = end + 1
  }
  check(pos === bytes.length - 1 && !bytes[pos])
  return fields
}

function protocolError(msg, bytes, asNotice = false) {
  const fields = diagnosticFields(bytes)
  check(msg.name === (asNotice ? 'notice' : 'error') && msg.length === bytes.length - 1)
  const names = { S: 'severity', C: 'code', M: 'message', D: 'detail', H: 'hint', P: 'position',
    p: 'internalPosition', q: 'internalQuery', W: 'where', s: 'schema', t: 'table', c: 'column',
    d: 'dataType', n: 'constraint', F: 'file', L: 'line', R: 'routine' }
  for (const [k, name] of Object.entries(names)) check(fields[k] === msg[name])
  check(Object.keys(fields).every(k => k === 'V' || Object.hasOwn(names, k)))
  if (asNotice) {
    check(fields.S === 'NOTICE' && fields.V === 'NOTICE' && fields.C === '00000' && !!fields.M)
    return fields.M
  }
  check(fields.S === 'ERROR' && fields.V === 'ERROR' && /^[A-Z0-9]{5}$/u.test(fields.C) && !!fields.M)
  return { code: fields.C, column: fields.c, constraint: fields.n, schema: fields.s, table: fields.t }
}

function expectedProbeError(step, first) {
  return first && first.schema === step.schema && first.table === 'egress_private_write_set_items' &&
    (step.token === 'PP!null' ? first.code === '23502' && first.column === 'rowId'
      : step.token === 'PP!key' && first.code === '23505' && first.constraint === 'b32_plan_proof_table_row_key')
}

function terminalOutcome(step, record) {
  if (step.id === 'C' && record.rfq === 'I') {
    if (record.first) return 'commit_rejected'
    if (record.terminal === 'ROLLBACK') return 'commit_returned_rollback'
    if (record.terminal === 'COMMIT') return 'committed'
  }
  return record.first ? 'rejected' : 'complete'
}

const m2Phases = ['before', 'enqueued', 'terminalBefore', 'terminalAfter', 'ending']

export function m2InstanceControl(instance, started) {
  const connections = new Set()
  const evidence = { instance, started, stops: [] }
  return Object.freeze({
    evidence,
    attach(terminate) {
      check(!evidence.stops.length, 'E_ASSERT')
      connections.add(terminate)
      return () => connections.delete(terminate)
    },
    stop(fault, closingConnection) {
      if (evidence.stops.length) return
      evidence.stops.push({ ...fault, propagation: [] })
      for (const terminate of connections) {
        evidence.stops[0].propagation.push(terminate(fault, terminate === closingConnection))
      }
    },
    open: () => !evidence.stops.length,
  })
}

export function m2ObserverControls() {
  const failures = (id, fn) => {
    try { fn() } catch (error) {
      check(error instanceof Fault && ['E_EVIDENCE','E_PROTOCOL'].includes(error.message), 'E_VECTOR')
      return id
    }
    throw new Fault('E_VECTOR')
  }
  const step = { id: 'C' }
  const commit = { terminal: 'COMMIT', rfq: 'I' }
  check(terminalOutcome(step, commit) === 'committed' &&
    terminalOutcome(step, { ...commit, terminal: 'ROLLBACK' }) === 'commit_returned_rollback' &&
    terminalOutcome(step, { ...commit, terminal: '23502', first: { code: '23502' } }) === 'commit_rejected', 'E_VECTOR')
  const ref = q => q === null ? null : q.number
  const client = {
    _queryQueue: [], _sentQueryQueue: [], _activeQuery: null, readyForQuery: true,
    _getActiveQuery() { return this._activeQuery },
    getTransactionStatus() { return 'I' },
  }
  const sample = { start: clock(), end: clock() + 5000, frames: [], driver: {} }
  driverSample(client, sample, 'before', ref)
  client._queryQueue.push({ number: 1 })
  driverSample(client, sample, 'enqueued', ref)
  client._activeQuery = client._queryQueue.shift()
  client.readyForQuery = false
  sample.frames.push({ seq: 1, type: 'C' })
  driverSample(client, sample, 'terminalBefore', ref)
  driverSample(client, sample, 'terminalAfter', ref)
  client._activeQuery = null
  sample.frames.push({ seq: 2, type: 'Z' })
  client.readyForQuery = true
  driverSample(client, sample, 'ending', ref)
  const r = { ...sample, effectiveEnd: sample.end, protocolAt: clock(), acceptedAt: clock(),
    ordinal: 1, generation: 1, pid: 10, before: 'I', rfq: 'I', canonical: 'source',
    terminal: 'SELECT 1', expected: { terminal: 'SELECT 1', next: null, canonical: 'source',
      before: 'I', after: 'I', writes: 1 }, query: 1, push: 1, send: 1, write: 1 }
  const log = [{ generation: 1, pid: 10, cycles: [r], released: true }]
  validateM2Ledger(log)
  const cases = [
    ['driver-missing-queue', r => delete r.driver.terminalAfter.queryQueue],
    ['driver-missing-sent', r => delete r.driver.terminalAfter.sentQueryQueue],
    ['driver-missing-active', r => delete r.driver.terminalAfter.activeQuery],
    ['driver-missing-getter', r => delete r.driver.terminalAfter.activeGetter],
    ['driver-empty-conflict', r => { r.driver.before.getterUndefined = true }],
    ['driver-queue-residue', r => r.driver.ending.sentQueryQueue.push(1)],
    ['driver-getter-conflict', r => { r.driver.terminalBefore.activeGetter = null }],
    ['driver-cross-generation', r => { r.generation++ }],
    ['driver-cross-cycle-frame', r => { r.driver.terminalBefore.frame = 2 }],
    ['rfq-duplicate', r => r.frames.push({ seq: 3, type: 'Z' })],
    ['rfq-missing', r => r.frames.pop()],
    ['rfq-at-deadline', r => { r.protocolAt = r.effectiveEnd }],
    ['expected-missing', r => delete r.expected],
  ]
  return ['commit-classifications', 'ledger-q', ...cases.map(([id, change]) => failures(id, () => {
    const copy = structuredClone(log)
    change(copy[0].cycles[0])
    validateM2Ledger(copy)
  }))]
}
function driverSample(client, record, phase, ref) {
  const queue = client._queryQueue, sent = client._sentQueryQueue
  check(Array.isArray(queue) && Array.isArray(sent) && typeof client._getActiveQuery === 'function' &&
    Object.hasOwn(client, '_activeQuery') && !Object.hasOwn(record.driver, phase), 'E_EVIDENCE')
  const active = client._activeQuery, getter = client._getActiveQuery()
  const value = {
    at: clock(), frame: record.frames.at(-1)?.seq ?? null,
    activeUndefined: active === undefined, getterUndefined: getter === undefined,
    queryQueue: Array.from(queue, ref), sentQueryQueue: Array.from(sent, ref),
    queryQueueLength: queue.length, sentQueryQueueLength: sent.length,
    activeQuery: ref(active ?? null), activeGetter: ref(getter ?? null),
    status: client.getTransactionStatus(), ready: client.readyForQuery,
  }
  check(value.at < record.end && value.activeQuery === value.activeGetter &&
    value.activeUndefined === value.getterUndefined, 'E_PROTOCOL')
  record.driver[phase] = value
}

export function validateM2Ledger(connections) {
  const generations = new Set()
  for (const entry of connections) {
    check(!generations.has(entry.generation) && entry.released && !entry.failure, 'E_EVIDENCE')
    generations.add(entry.generation)
    let frameSeq = 0, prior = 'I'
    for (const [i, r] of entry.cycles.entries()) {
      check(r.ordinal === i + 1 && r.generation === entry.generation && r.pid === entry.pid &&
        r.before === prior && r.protocolAt < r.effectiveEnd && r.acceptedAt < r.effectiveEnd &&
        !!r.expected && r.expected.canonical === r.canonical && r.expected.before === prior &&
        r.expected.after === r.rfq && (r.expected.terminal === 'SELECT n' ? 'SELECT ' + r.observedRows : r.expected.terminal) === r.terminal &&
        r.expected.next === (entry.cycles[i + 1]?.token ?? null) && !r.missing?.length &&
        r.query === 1 && r.push === 1 && r.send === 1 && r.write === r.expected.writes, 'E_EVIDENCE')
      prior = r.rfq
      const terminal = r.frames.filter(f => ['C', 'E'].includes(f.type))
      check(terminal.length === 1 && r.frames.filter(f => f.type === 'Z').length === 1 &&
        r.frames.at(-1)?.type === 'Z' && r.frames.every(f => f.seq === ++frameSeq), 'E_EVIDENCE')
      let at = r.start
      for (const phase of m2Phases) {
        const sample = r.driver[phase]
        check(sample && sample.at >= at && sample.at < r.effectiveEnd &&
          Array.isArray(sample.queryQueue) && Array.isArray(sample.sentQueryQueue) &&
          sample.queryQueue.length === sample.queryQueueLength && sample.sentQueryQueue.length === sample.sentQueryQueueLength &&
          Object.hasOwn(sample, 'activeQuery') && Object.hasOwn(sample, 'activeGetter') &&
          typeof sample.activeUndefined === 'boolean' && sample.activeUndefined === sample.getterUndefined &&
          (!sample.activeUndefined || sample.activeQuery === null) && sample.activeQuery === sample.activeGetter, 'E_EVIDENCE')
        at = sample.at
      }
      const { before, enqueued, terminalBefore, terminalAfter, ending } = r.driver
      check(before.frame === null && enqueued.frame === null &&
        terminalBefore.frame === terminal[0].seq && terminalAfter.frame === terminal[0].seq &&
        ending.frame === frameSeq && ending.status === prior && before.status === r.before &&
        before.ready && ending.ready && !before.activeQuery && !ending.activeQuery &&
        before.queryQueue.length === 0 && before.sentQueryQueue.length === 0 &&
        enqueued.queryQueue.length === 1 && enqueued.sentQueryQueue.length === 0 &&
        enqueued.activeQuery === null && ending.queryQueue.length === 0 && ending.sentQueryQueue.length === 0, 'E_EVIDENCE')
    }
    check(prior === 'I', 'E_EVIDENCE')
  }
}


async function m2Peer(program, response, login = 'L') {
  const peers = new Set(), startupBytes = startup(login, 'yiling_b3_2_foundation')
  let blocked, received = 0, terminated = false, matched = true
  const listen = Promise.withResolvers()
  const server = net.createServer(socket => {
    peers.add(socket)
    socket.once('close', () => peers.delete(socket))
    socket.on('error', () => {})
    let pending = Buffer.alloc(0), initial = true
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk])
      if (initial) {
        if (pending.length < startupBytes.length) return
        matched &&= pending.subarray(0, startupBytes.length).equals(startupBytes)
        pending = pending.subarray(startupBytes.length)
        initial = false
        socket.write(Buffer.concat([frame('R', integer(0)), frame('K', integer(42), integer(0)), ready('I')]))
      }
      while (pending.length) {
        if (pending[0] === 88) {
          if (pending.length < 5) return
          terminated = pending.equals(frame('X'))
          socket.end()
          return
        }
        const step = program[received]
        if (!step) { matched = false; socket.destroy(); return }
        const want = Buffer.concat(frontend(step))
        if (pending.length < want.length) return
        matched &&= pending.subarray(0, want.length).equals(want)
        if (!matched) { socket.destroy(); return }
        pending = pending.subarray(want.length)
        received++
        let packets = oracle(step, 42, true).packets
        if (packets[0][0] === 83) packets = [packets[1], packets[0], ...packets.slice(2)]
        if (step.error) {
          const [code, key] = step.error.split('/')
          packets[packets.length - 2] = testError(code, key, step.schema)
        }
        packets = response?.(step, packets) ?? packets
        if (packets.length) socket.write(Buffer.concat(packets))
        else blocked = socket
      }
    })
  })
  server.once('error', listen.reject)
  server.listen(0, host, listen.resolve)
  await listen.promise
  return {
    port: server.address().port,
    fault(kind) {
      for (const socket of peers) {
        if (kind === 'disconnect') socket.destroy()
        else if (kind === 'invalid') socket.write(frame('C',str('UNEXPECTED')))
      }
    },
    received: () => received,
    matched: () => matched,
    terminated: () => terminated,
    blocked: () => !!blocked,
    close() {
      for (const socket of peers) socket.destroy()
      return new Promise(resolve => server.close(resolve))
    },
  }
}

function testError(code, detail, schema = 's0') {
  const identity = [str('s' + schema), str('tegress_private_write_set_items')]
  if (code === '23502') identity.push(str('c' + detail))
  if (code === '23505') identity.push(str('n' + detail))
  return frame('E', str('SERROR'), str('VERROR'), str('C' + code), str('Mfixture'), ...identity, str(''))
}

export async function m2SocketControls() {
  const passes = []
  const run = (program, fixturePeer, controller, log, deadline, accept = () => {}, pause) =>
    runM2Session({ program, fixturePeer, deadline, log, password: 'fixture-only', pause, accept,
      permit: { instance: controller.evidence.instance, controller, charge: () => {} } })
  const writer = plan('probe2', 'original', 1).writers[0]
  const probes = plan('probe3', 'original', 1).writers.map(program =>
    Object.freeze(program.map(step => Object.freeze({ ...step, schema: 's0' }))))
  for (const test of [
    { name: 'commit', status: 'committed', end: true },
    { name: 'commit-rejected', status: 'commit_rejected', end: true, inject: () => [testError('23514'),ready('I')] },
    { name: 'commit-rollback', status: 'commit_returned_rollback', end: true, inject: () => [frame('C',str('ROLLBACK')),ready('I')] },
    { name: 'commit-unknown-T', status: 'result_unknown', end: false, inject: () => [testError('23514'),ready('T')] },
    { name: 'commit-unknown-E', status: 'result_unknown', end: false, inject: () => [testError('23514'),ready('E')] },
    { name: 'commit-rfq-missing', status: 'result_unknown', end: false, inject: () => [frame('C',str('COMMIT'))] },
    { name: 'commit-double-terminal', status: 'result_unknown', end: false,
      inject: () => [frame('C',str('COMMIT')),frame('C',str('COMMIT')),ready('I')] },
    { name: 'commit-duplicate-rfq', status: 'result_unknown', end: false,
      inject: () => [frame('C',str('COMMIT')),ready('I'),ready('I')] },
    { name: 'known-id-rejection', status: 'complete', end: true, failBusiness: 'ID' },
    { name: 'known-commit-business-failure', status: 'committed', end: false, failBusiness: 'C' },
  ]) {
    const ctl = m2InstanceControl('003', clock()), log = []
    const peer = await m2Peer(writer, (step, packets) => step.id === 'C' && test.inject ? test.inject() : packets)
    try {
      let code = null
      try {
        await run(writer, peer, ctl, log, clock() + (test.end ? 6000 : 1800), step => {
          check(step.id !== test.failBusiness, 'E_ASSERT')
        })
      } catch (err) { code = category(err) }
      const last = log[0]?.cycles.at(-1)
      check(peer.matched() && last?.outcome === test.status && log[0].close.endCalled === (test.end || undefined) &&
        (test.name === 'commit' ? code === null : code !== null) &&
        (test.status === 'result_unknown') === !!log[0].failure?.unknown &&
        (test.status !== 'commit_rejected' || last.frames[0].type === 'E') &&
        (!test.failBusiness || peer.received() === last.ordinal), 'E_VECTOR')
      if (!code) validateM2Ledger(log)
      passes.push('socket-' + test.name)
    } finally { await peer.close() }
  }
  for (const program of probes) {
    const ctl = m2InstanceControl('004', clock()), log = []
    const peer = await m2Peer(program)
    try {
      await run(program, peer, ctl, log, clock() + 1800)
      validateM2Ledger(log)
      const cycles = log[0].cycles
      check(cycles.at(-2).recoveryUsed === true && cycles.at(-2).outcome === 'rejected' &&
        cycles.at(-1).token === 'ZE' && cycles.at(-1).rfq === 'I' && ctl.open(), 'E_VECTOR')
      passes.push('socket-' + cycles.at(-2).token)
    } finally { await peer.close() }
  }
  for (const fault of ['disconnect','invalid','timeout']) {
    const ctl = m2InstanceControl('003', clock()), log = [], initial = plan('probe2', 'original', 1).verifier
    const v = await m2Peer(initial)
    const w = await m2Peer(writer, step => {
      if (step.id !== 'ID') return undefined
      if (fault !== 'timeout') v.fault(fault)
      return []
    })
    try {
      let code
      try {
        await run(initial, v, ctl, log, clock() + 1100, () => {}, () => run(writer, w, ctl, log, clock() + 2000))
      } catch (err) { code = category(err) }
      check(!!code && ctl.evidence.stops.length === 1 && ctl.evidence.stops[0].propagation.length === 2 &&
        log.length === 2 && log[1].cycles.length === 1 && w.received() === 1 && w.blocked() &&
        log[1].failure.unknown && same(log[1].totals, log[1].failure.totals) && !log[1].close.endCalled, 'E_VECTOR')
      passes.push('socket-v-paused-' + fault)
    } finally { await Promise.all([v.close(), w.close()]) }
  }
  return passes
}

// The worker owns the frozen sequence. A session never exposes a client, SQL
// method or mutable cursor. V can pause only between accepted transactions.
export async function observeM2({ program, password, deadline, log, accept, pause }) {
  const { m2ProgramOwner } = await import('./b5-scenarios.mjs')
  const permit = m2ProgramOwner(program)
  check(permit?.program === program && !permit.stage && permit.deadline === deadline && permit.controller.open() &&
    typeof password === 'string' && password.length >= 32 && Number.isFinite(deadline), 'E_ADMIT')
  await m2Environment()
  return runM2Session({ program, password, deadline, log, accept, pause, permit })
}

export async function m3Environment() {
  check(/^M3-[a-f0-9]{32}$/u.test(process.env.B5_BATCH), 'E_ADMIT')
  return provenance(root.replace('/M1/worker', '/M3/worker'))
}

const m3Controllers = new WeakSet(), usedPrograms = new WeakSet()
export function m3InstanceControl(instance, started) {
  check(/^(?:0[1-9]|[12][0-9]|3[0-6])$/u.test(instance) && Number.isFinite(started), 'E_ADMIT')
  const control = m2InstanceControl(instance, started)
  m3Controllers.add(control)
  return control
}

export async function observeM3({ program, password, deadline, log, accept, pause }) {
  const { m2ProgramOwner } = await import('./b5-scenarios.mjs')
  const permit = m2ProgramOwner(program)
  check(permit?.stage === 'M3' && permit.program === program && !usedPrograms.has(program) &&
    m3Controllers.has(permit.controller) && permit.controller.open() && permit.controller.evidence.instance === permit.instance &&
    permit.deadline === deadline && Number.isFinite(deadline) && typeof password === 'string' && password.length >= 32 &&
    Array.isArray(program) && Object.isFrozen(program) && program.length > 13 && ['L','O','M'].includes(program[0].login) &&
    program.every(s => Object.isFrozen(s) && s.login === program[0].login && Array.isArray(s.notices) &&
      s.canonical && s.hash === sha(s.sql) && Object.isFrozen(s.params)), 'E_ADMIT')
  usedPrograms.add(program)
  await m3Environment()
  return runM2Session({ program, password, deadline, log, accept, pause, permit, m3: true })
}

function m3Recovery(previous, step) {
  if (!previous || previous.rfq !== 'E' || previous.expected.next !== step.token || previous.recoveryUsed) return false
  if (previous.token === 'K!miss') return step.id === 'ZE' && previous.scenario === 'D-no-rollback'
  if (previous.token === 'P!dup') return step.id === 'Ep' && previous.savepoint === 'f_append'
  return ['K!scope', 'X!partial'].includes(previous.token) && step.id === 'Ea' && previous.savepoint === 'a6_execute'
}

function verifyM3Result(step, record) {
  const first = record.first
  if (step.error) {
    const [code, message] = step.error.split('/')
    check(first?.code === code && (code === '42501' || first.message === message))
  } else check(!first)
  const expected = step.notices
  if (step.observed) {
    // D5 permits zero or more complete gates, never a partial or misbound gate.
    check(step.token === 'C:d' && step.scenario === 'C3-release' && step.build === 'event' && expected.length &&
      record.notices.length % expected.length === 0 && record.notices.every((n, i) => n === expected[i % expected.length]))
    record.gateCount = record.notices.length / expected.length
  } else check(same(record.notices, expected))
}

export function validateM3Ledger(connections) {
  check(Array.isArray(connections) && connections.length > 0, 'E_EVIDENCE')
  validateM2Ledger(connections)
  for (const entry of connections) {
    closed(entry.close)
    check(entry.close.terminate && entry.cycles.length === entry.commands && entry.commands > 13 &&
      !entry.unexpectedPrepare && ['O','M','L'].includes(entry.login), 'E_EVIDENCE')
    const total = counts()
    for (const [i, r] of entry.cycles.entries()) {
      for (const key of Object.keys(total)) total[key] += r[key]
      check(r.login === entry.login && r.instance === entry.instance && r.callback === 1 && r.submit && r.pulse &&
        r.outcome === terminalOutcome(r, r) && r.sent.length === r.write && r.protocolAt <= r.acceptedAt &&
        r.frames.filter(f => f.type === 'N').length === r.notices.length &&
        r.frames.filter(f => f.type === 'E').length === Number(!!r.first), 'E_EVIDENCE')
      let noticeIndex = 0
      for (const f of r.frames) {
        const bytes = Buffer.from(f.bytes, 'base64')
        check(bytes.length >= 5 && bytes.length === f.length + 1 && bytes.readUInt32BE(1) === f.length &&
          bytes[0] === f.type.charCodeAt(0) && bytes.toString('base64') === f.bytes, 'E_EVIDENCE')
        if (f.type === 'Z') check(bytes.equals(ready(r.rfq)), 'E_EVIDENCE')
        if (f.type === 'C') check(bytes.equals(frame('C', str(r.terminal))), 'E_EVIDENCE')
        if (f.type === 'E' || f.type === 'N') {
          const message = f.type === 'N' ? r.notices[noticeIndex++] : r.first.message
          const code = f.type === 'N' ? '00000' : r.first.code
          const fields = diagnosticFields(bytes)
          check(fields.M === message && fields.C === code && fields.S === fields.V &&
            fields.S === (f.type === 'N' ? 'NOTICE' : 'ERROR'), 'E_EVIDENCE')
        }
      }
      if (r.rfq === 'E') {
        const next = entry.cycles[i + 1]
        check(r.recoveryUsed && next && m3Recovery({ ...r, recoveryUsed: false }, next) &&
          next.terminal === 'ROLLBACK' && next.acceptedAt < r.effectiveEnd, 'E_EVIDENCE')
      } else check(!r.recoveryUsed, 'E_EVIDENCE')
    }
    check(same(total, entry.totals), 'E_EVIDENCE')
  }
}

function m3AcceptanceError(error) {
  return error instanceof Error && ['E_ASSERT','E_EVIDENCE'].includes(error.message) ? new Fault(error.message) : error
}
export function m3ObserverControls() {
  const passed = []
  check(category(m3AcceptanceError(new Error('E_ASSERT'))) === 'E_ASSERT' &&
    category(m3AcceptanceError(new Error('E_EVIDENCE'))) === 'E_EVIDENCE' &&
    category(m3AcceptanceError(new Error('private'))) === 'E_INTERNAL')
  passed.push('M3_OBS_CALLBACK_CLASSIFICATION')
  const negative = (id, run, code = 'E_PROTOCOL') => { reject(code, run); passed.push('M3_OBS_' + id) }
  const step = (scenario, token) => plan(scenario, 'event', oid).writers.flat().find(s => s.token === token)
  const gate = step('C3-release', 'C:d'), cycle = gate.notices
  for (const n of [0, 1, 2]) {
    const r = { notices: Array(n).fill(cycle).flat() }
    verifyM3Result(gate, r)
    check(r.gateCount === n, 'E_VECTOR')
    passed.push('M3_OBS_GATE_' + n)
  }
  negative('PARTIAL', () => verifyM3Result(gate, { notices: cycle.slice(1) }))
  negative('ORDER', () => verifyM3Result(gate, { notices: [...cycle].reverse() }))
  negative('PAYLOAD', () => verifyM3Result(gate, { notices: cycle.map(s => s.replace(String(oid), '0')) }))
  negative('ZERO', () => verifyM3Result(step('C5', 'K:g'), { notices: [] }))
  negative('EXTRA', () => verifyM3Result(step('A', 'C'), { notices: cycle }))
  const dup = step('F1', 'P!dup')
  const first = { code: 'PZ002', message: 'plan_state' }
  verifyM3Result(dup, { notices: dup.notices, first })
  negative('ERROR', () => verifyM3Result(dup, { notices: dup.notices, first: { ...first, message: 'other' } }))
  negative('RECOVERY', () => check(m3Recovery({ ...dup, rfq: 'E', expected: { next: 'Ea' } }, { id: 'Ea', token: 'Ea' })))
  negative('INSTANCE', () => m3InstanceControl('37', 0), 'E_ADMIT')
  negative('EMPTY', () => validateM3Ledger([]), 'E_EVIDENCE')
  return passed
}

// Loopback only. No external address, SQL, credential or evidence path is accepted.
export async function m3SocketControls() {
  const passed = []
  for (const scenario of ['C1', 'C3-release', 'F1', 'D-no-rollback', 'E-main', '5B-M', 'bad-notice', 'bad-error']) {
    const invalid = scenario.startsWith('bad-')
    const program = plan(invalid ? 'C1' : scenario, 'event', oid).writers.at(-1)
    const log = [], controller = m3InstanceControl('01', clock())
    const fixturePeer = await m2Peer(program, (step, packets) => {
      let n = 0
      return packets.map(packet => {
        if (packet[0] === 78) {
          const value = scenario === 'bad-notice' ? 'unknown' : step.notices[n++]
          return frame('N', str('SNOTICE'), str('VNOTICE'), str('C00000'), str('M' + value), str(''))
        }
        if (packet[0] === 69) {
          const [code, detail] = step.error.split('/')
          return frame('E', str('SERROR'), str('VERROR'), str('C' + code), str('M' + (scenario === 'bad-error' ? 'other' : detail)), str(''))
        }
        return packet
      })
    }, program[0].login)
    try {
      let failure
      try {
        await runM2Session({ program, log, fixturePeer, m3: true, deadline: clock() + 10000,
          password: 'fixture-only', accept: () => {}, permit: { instance: '01', controller, charge: () => {} } })
      } catch (error) { failure = category(error) }
      check(fixturePeer.matched(), 'E_VECTOR')
      if (invalid) check(failure === 'E_PROTOCOL' && !controller.open() &&
        fixturePeer.received() === program.find(s => s.token === 'K!scope').ordinal, 'E_VECTOR')
      else {
        check(!failure && fixturePeer.terminated() && fixturePeer.received() === program.length, 'E_VECTOR')
        validateM3Ledger(log)
        if (scenario === 'C1') {
          const mismatch = structuredClone(log)
          mismatch[0].cycles.find(r => r.notices.length).notices[0] = 'unregistered'
          reject('E_EVIDENCE', () => validateM3Ledger(mismatch))
        }
      }
      passed.push('M3_LOOP_' + scenario)
    } finally { await fixturePeer.close() }
  }
  return passed
}

async function runM2Session({ program, password, deadline, log, accept, pause, permit, fixturePeer, m3 = false }) {
  const { controller, instance } = permit
  const login = m3 ? program[0].login : 'L'
  const port = fixturePeer?.port ?? 5432
  check(controller.open() && clock() < deadline, 'E_TIMEOUT')
  const pg = require('pg')
  const generation = ++serial, started = clock()
  const socket = new net.Socket()
  const database = 'yiling_b3_2_foundation'
  const client = new pg.Client({ host, port, user: roles[login], password, database, options,
    stream: socket, ssl: false, binary: false, pipeline: false, query_timeout: false, connectionTimeoutMillis: 5000 })
  const con = client.connection, queue = client._queryQueue, sent = client._sentQueryQueue
  check(con.stream === socket && !client.ssl && !client.pipeline && !client.binary &&
    !client.connectionParameters.query_timeout && Array.isArray(queue) && Array.isArray(sent), 'E_ENV')
  const totals = counts(), close = {}, entry = { generation, started, cycles: [], totals, close }
  if (m3) Object.assign(entry, { instance, login, purpose: program[0].purpose, commands: program.length })
  log.push(entry)
  let state, cycle, failed, closing, draining, startedWire, keyPid, auth = 0, responses = 0
  let remainder = Buffer.alloc(0), seq = 0, recovery = Infinity
  const rx = [], gone = Promise.withResolvers(), failure = Promise.withResolvers()
  let queryOrdinal = 0
  const references = new WeakMap()
  const ref = query => {
    if (query === null) return null
    check(query && typeof query === 'object', 'E_EVIDENCE')
    if (!references.has(query)) references.set(query, ++queryOrdinal)
    return references.get(query)
  }
  function terminate(fault, allowEnd) {
    const r = cycle?.record
    if (!failed) {
      const unknown = !!r?.transportAttempt && !r.protocolAt
      failed = unknown ? 'E_UNKNOWN' : fault.code
      entry.failure = { code: failed, at: fault.at, unknown, totals: { ...totals } }
      if (r) {
        r.missing = m2Phases.filter(phase => !Object.hasOwn(r.driver, phase))
        if (unknown) r.outcome = 'result_unknown'
      }
      if (!allowEnd) {
        close.forced = true
        socket.destroy()
        failure.resolve()
      }
    }
    return { generation, at: clock(), totals: { ...totals }, allowEnd }
  }
  const detach = controller.attach(terminate)
  function stop(code, allowEnd = false) {
    const r = cycle?.record
    const fault = { code, generation, ordinal: r?.ordinal ?? null, at: clock(), totals: { ...totals } }
    controller.stop(fault, allowEnd ? terminate : undefined)
    if (!failed) terminate(fault, false)
  }
  function guarded(fn) {
    return (...args) => {
      if (!failed) try { fn(...args) } catch (err) { stop(err instanceof Fault ? category(err) : state ? 'E_PROTOCOL' : 'E_ADMIT') }
    }
  }
  async function until(task, end, finalizing = false) {
    let timer
    try {
      check(clock() < end, 'E_TIMEOUT')
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => { if (!finalizing) stop('E_TIMEOUT'); resolve(false) }, Math.max(0, end - clock()))
      })
      const completed = await Promise.race([task.then(() => true), failure.promise.then(() => false), timeout])
      check(completed && (finalizing || !failed) && clock() < end, failed || 'E_TIMEOUT')
    } finally { clearTimeout(timer) }
  }
  function idle() {
    return !failed && !draining && !rx.length && !remainder.length && !socket.writableNeedDrain &&
      con.stream === socket && socket.remoteAddress === host && socket.remotePort === port &&
      !socket.destroyed && socket.writable && socket.write === write && client.connection === con &&
      client.processID === keyPid && queue === client._queryQueue && sent === client._sentQueryQueue &&
      !queue.length && !sent.length && !client._activeQuery && !client._getActiveQuery() && client.readyForQuery
  }
  function live() {
    check(!failed && controller.open() && cycle && clock() < cycle.record.effectiveEnd && !cycle.record.rfq)
    return cycle.record
  }
  function write(bytes, ...rest) {
    try {
      check(Buffer.isBuffer(bytes) && (closing || (!failed && controller.open() && clock() < deadline)))
      if (!state) {
        if (!startedWire) {
          check(bytes.equals(startup(login, database)), 'E_ADMIT')
          startedWire = true
        } else {
          check(bytes[0] === 112 && auth === responses + 1 && responses < 2, 'E_ADMIT')
          responses++
        }
      } else if (closing) {
        check(clock() < shutdownEnd && bytes.equals(frame('X')) && !close.terminate)
        close.terminate = true
      } else {
        const r = live()
        check(r.send === 1 && cycle.delegated === r.write + 1 && bytes.equals(cycle.tx[r.write]))
        const wire = bytes.toString('base64')
        permit.charge(wire)
        r.transportAttempt ??= clock()
        r.sent.push(wire)
        r.write++
        totals.write++
      }
      const ok = net.Socket.prototype.write.call(socket, bytes, ...rest)
      if (!ok && cycle) draining = true
      return ok
    } catch { stop('E_PROTOCOL'); return false }
  }
  function message(msg) {
    const b = rx.shift()
    check(Buffer.isBuffer(b))
    const type = String.fromCharCode(b[0])
    if (!state) {
      if (type === 'R') {
        check(b.readInt32BE(5) === (fixturePeer ? [0] : [10, 11, 12, 0])[auth++] && startedWire)
      } else {
        check(fixturePeer ? auth === 1 && responses === 0 : auth === 4 && responses === 2)
        if (type === 'K') {
          check(!keyPid && b.length === 13 && msg.processID === b.readInt32BE(5))
          keyPid = msg.processID
        } else if (type === 'S') checkMessage(msg, b)
        else {
          check(type === 'Z' && keyPid > 0 && b.equals(ready('I')) && msg.status === 'I')
          state = 'I'
          entry.pid = keyPid
        }
      }
      return
    }
    const r = cycle?.record
    check(!!r)
    const at = clock()
    const captured = { seq: ++seq, at, type, length: b.length - 1, bytes: b.toString('base64') }
    check(!['K', 'R'].includes(type))
    permit.charge(captured)
    r.frames.push(captured)
    live()
    const step = cycle.step
    check(r.write === cycle.tx.length)
    if (type === 'E') {
      r.w0 ??= at
      recovery = Math.min(r.end, r.w0 + 5000)
      r.effectiveEnd = recovery
      cycle.shorten.resolve()
      r.first = protocolError(msg, b)
      if (m3) r.first.message = msg.message
    } else if (m3 && type === 'N') {
      check(!r.terminal)
      r.notices.push(protocolError(msg, b, true))
    } else checkMessage(msg, b)
    if (type === 'T') cycle.fields = msg.fields
    if (type === 'D') cycle.rows.push(msg.fields)
    if (type === 'S') {
      const setting = settings[Number(step.id.slice(1))]
      check(/^S[0-4]$/u.test(step.id) && same(setting, [msg.parameterName, msg.parameterValue]))
    }
    if (type === 'C' || type === 'E') {
      check(!r.terminal)
      r.terminal = type === 'C' ? msg.text : msg.code
      driverSample(client, r, 'terminalBefore', ref)
    }
    if (type === 'Z') {
      check(r.terminal && (msg.status === step.after || (r.first && step.before === 'T' &&
        step.id !== 'C' && msg.status === 'E')))
      r.rfq = msg.status
      cycle.ready.resolve()
    }
  }
  socket.on('error', () => stop('E_UNKNOWN'))
  client.on('error', () => stop('E_UNKNOWN'))
  socket.on('end', () => { if (!closing) stop('E_UNKNOWN') })
  socket.on('close', bad => {
    close.sameSocket = con.stream === socket
    close.cleanClose = !!closing && !bad && !close.forced
    if (!closing) stop('E_UNKNOWN')
    gone.resolve()
  })
  socket.on('drain', () => { draining = false; cycle?.drain.resolve() })
  // Node resets write during connect. Reinstall before pg's connect listener
  // writes StartupMessage, as in the synthetic session. Never log auth bytes.
  socket.once('connect', () => { socket.write = write })
  socket.write = write
  socket.on('data', guarded(chunk => {
    const pending = Buffer.concat([remainder, chunk])
    try {
      remainder = takeFrames(pending, b => rx.push(b))
    } catch (error) {
      if (state && cycle) {
        let offset = 0
        // Skip any complete frames and never retain authentication or key material.
        for (const bytes of rx) offset += bytes.length
        const bad = pending.subarray(offset, offset + 5)
        if (bad.length && ![75,82].includes(bad[0])) {
          const malformed = { at: clock(), header: bad.toString('base64') }
          permit.charge(malformed)
          cycle.record.malformed = malformed
        }
      }
      throw error
    }
  }))
  let shutdownEnd
  async function finish(failureClose = false) {
    check(!closing && state === 'I' && !close.forced)
    shutdownEnd = clock() + 4000
    closing = close.endCalled = true
    try {
      await until(Promise.all([client.end().then(() => { close.endDone = true }), gone.promise]),
        shutdownEnd, failureClose)
      closed(close)
      check(close.terminate, 'E_CLEANUP')
      entry.released = true
    } catch {
      close.forced = true
      close.failure = 'E_CLEANUP'
      socket.destroy()
      throw new Fault('E_CLEANUP')
    }
  }

  con.on('message', guarded(message))
  try {
    await until(client.connect(), Math.min(started + 5000, deadline))
    check(state === 'I' && idle(), 'E_ADMIT')
    for (const event of ['commandComplete', 'errorMessage']) {
      con.on(event, guarded(() => {
        if (state && cycle) driverSample(client, cycle.record, 'terminalAfter', ref)
      }))
    }
    hooksForClient({ client, queue, sent, con, pg, live, idle, totals, current: () => cycle })
    const push = queue.push
    queue.push = function (q) {
      const r = live(), result = push.call(this, q)
      driverSample(client, r, 'enqueued', ref)
      return result
    }
    check(program.length > 13)
    for (let index = 0; index < program.length; index++) {
      let step = program[index]
      const start = clock(), end = Math.min(start + 25000, deadline, recovery)
      const previous = entry.cycles.at(-1)
      const expectedStep = program[entry.cycles.length]
      check(controller.open() && idle() && step === expectedStep && state === step.before &&
        step.hash === sha(step.sql) && step.ordinal === entry.cycles.length + 1 && start < end &&
        (state !== 'E' || ((m3 ? m3Recovery(previous, step) : instance === '004' && step.id === 'ZE') && previous?.outcome === 'rejected' &&
          previous.acceptedAt !== undefined && previous.expected.next === step.token && !previous.recoveryUsed)))
      if (state === 'E') previous.recoveryUsed = true
      const tx = frontend(step)
      const record = { ...counts(), start, end, effectiveEnd: end, generation, pid: keyPid, token: step.token,
        ordinal: step.ordinal, operation: step.ordinal, instance, before: state, sqlHash: step.hash,
        canonical: step.canonical, role: step.role, purpose: step.purpose, driver: {},
        expected: Object.freeze({ canonical: step.canonical, before: step.before, after: step.after, next: step.next,
          terminal: step.error?.split('/')[0] ?? step.terminal, writes: tx.length }),
        sent: [], frames: [], callback: 0 }
      if (m3) Object.assign(record, { notices: [], login, scenario: step.scenario, build: step.build,
        savepoint: step.savepoint, id: step.id, snapshot: step.snapshot })
      permit.charge(record)
      driverSample(client, record, 'before', ref)
      entry.cycles.push(record)
      const config = { text: step.sql, values: step.params, rowMode: 'array', types: { getTypeParser: () => v => v } }
      const callback = Promise.withResolvers(), rfq = Promise.withResolvers(), shorten = Promise.withResolvers()
      cycle = { step, tx, config, record, ready: rfq, shorten, drain: Promise.withResolvers(), delegated: 0, rows: [], fields: [] }
      client.query(config, guarded((err, result) => {
        check(!record.callback++)
        record.callbackAt = clock()
        record.error = err?.code
        cycle.result = result
        callback.resolve()
      }))
      const complete = Promise.all([callback.promise, rfq.promise])
      await until(Promise.race([complete, shorten.promise]), end)
      await until(complete, Math.min(end, recovery))
      if (draining) await until(cycle.drain.promise, Math.min(end, recovery))
      check(idle() && record.query === 1 && record.push === 1 && record.submit && record.send === 1 &&
        record.write === tx.length && record.callback === 1 && record.rfq === client.getTransactionStatus())
      driverSample(client, record, 'ending', ref)
      const tags = record.frames.filter(f => !m3 || f.type !== 'N').map(f => f.type).join('')
      if (record.first) {
        if (m3) check((step.params.length ? /^(?:1(?:2(?:T|n)?)?)?EZ$/u : /^T?EZ$/u).test(tags))
        else check((step.params.length ? /^(?:1(?:2n?)?)?EZ$/u : /^EZ$/u).test(tags))
        check(record.error === record.terminal)
      } else {
        check(!record.error && (step.params.length ? /^12(?:TD*|n)CZ$/u : /^(?:TD*)?CS?Z$/u).test(tags))
        crossCheck(cycle.result, cycle)
      }
      const t = clock()
      check(t < record.effectiveEnd, 'E_TIMEOUT')
      record.protocolAt = t
      record.outcome = terminalOutcome(step, record)
      state = record.rfq
      if (m3 && step.token === 'P!dup' && !record.first) {
        const alternate = permit.unexpectedProgram?.[index]
        check(step.scenario === 'F1' && alternate?.token === 'P:f' && alternate.sql === step.sql &&
          alternate.login === login && same(alternate.params, step.params) && alternate.ordinal === step.ordinal)
        program = permit.unexpectedProgram
        step = alternate
        entry.unexpectedPrepare = true
        entry.commands = program.length
        record.expected = Object.freeze({ ...record.expected, next: step.next, terminal: step.terminal, after: step.after })
      }
      const tag = step.terminal === 'SELECT n' ? 'SELECT ' + cycle.rows.length : (step.error?.split('/')[0] ?? step.terminal)
      check(record.terminal === tag && state === step.after)
      if (m3) {
        verifyM3Result(step, record)
        permit.charge(record.notices)
      } else check(step.error ? tags === '12nEZ' && expectedProbeError(step, record.first) : !record.first)
      permit.charge(record.driver)
      record.observedRows = cycle.rows.length
      try { accept(step, { fields: cycle.fields, rows: cycle.rows }, entry, record) }
      catch (error) { throw m3 ? m3AcceptanceError(error) : error }
      const accepted = clock()
      check(accepted < record.effectiveEnd, 'E_TIMEOUT')
      record.acceptedAt = accepted
      if (m3 ? state !== 'E' : step.id === 'ZE') recovery = Infinity
      cycle = null
      if (pause && step.id === 'C') await until(pause(step), deadline)
    }
    check(idle() && state === 'I')
    await finish()
  } catch (err) {
    const allowEnd = !closing && !!cycle?.record.protocolAt && state === 'I' && idle() &&
      clock() + 4000 < deadline && (cycle.step.before === 'I' ||
        ['commit_rejected', 'commit_returned_rollback'].includes(cycle.record.outcome))
    stop(category(err), allowEnd)
    if (allowEnd && !close.forced) {
      try { await finish(true) } catch { close.failure = 'E_CLEANUP' }
    }
    await Promise.race([gone.promise, wait(1000)])
    throw new Fault(failed)
  } finally {
    detach()
  }
}
