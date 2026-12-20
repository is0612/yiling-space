// Pure local vectors. No server, driver, temporary evidence, or assertion dumps.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildA6Source } from './a6-reader-source.mjs'
import { adaptA6Snapshot, catalogQuery } from './a6-snapshot-adapter.mjs'
import { A6_TABLES, a6ErrorCode, encodeA6Snapshot as encode, decodeA6Snapshot as decode, roundTripA6Snapshot as roundTrip } from './a6-snapshot-codec.mjs'

let id = 'INIT'
let checks = 0
let negatives = 0
function check(ok) {
  if (ok !== true) throw new Error('E_TEST')
  checks++
}
function reject(code, run) {
  try {
    run()
  } catch (error) {
    check(error instanceof Error && a6ErrorCode(error) === code && error.message === code && !('cause' in error)
      && Reflect.ownKeys(error).every(k => k === 'message' || k === 'stack'))
    negatives++
    return
  }
  throw new Error('E_MISSING_REJECTION')
}

const schema = 'a6_' + 'a'.repeat(32)
const labels = ['FROZEN', 'RECONCILING', 'BLOCKED', 'READY_FOR_COMMIT', 'COMMITTED', 'ABANDONED']
const sizes = [null, 4, 8, 8, 1, 16, -1, -1, 4, 8, -1, -1]
const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const precise = ' { "x":9007199254740993.00000000000000001, "x":-0.0E+99999999, "a":[true,false,null,{},[]] } '
const values = [null, '1', '9223372036854775807', '18446744073709551615', 't', uuid,
  '\uFEFFe\u0301 忆 ', 'a'.repeat(64), 'FROZEN', '2026-12-15 01:02:03.4+00', '\\x00aBff80', precise]

// Use the frozen 83 rows as an oracle independent of the implementation.
function readPlan() {
  const path = '../../docs/reviews/2026-12-17-B3-2-第二阶段第五批5B-3-A6类型化无损快照与多重集比较器实施方案-v0.2.md'
  const text = readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  check(createHash('sha1').update('blob ' + Buffer.byteLength(text) + '\0' + text).digest('hex') === '259b2e87fcd4ae4913405c97e0382a3fa6fd8b81')
  const tables = new Map()
  for (const line of text.split('\n')) {
    if (!/^\| (egress_|b32_|b3_2_)\w+ \| \d+ \| \d+ \|/u.test(line)) continue
    const [, table, seq, num, name, , oid, mod, required, collation, hex, format] = line.split('|').map(s => s.trim())
    const columns = tables.get(table) ?? []
    const tag = parseInt(hex, 16)
    check(seq === String(columns.length + 1) && format === 'text')
    columns.push({ name, tag, nullable: required === 'N', attnum: parseInt(num, 10),
      type: oid === 'dynamic' ? null : parseInt(oid, 10), mod: parseInt(mod, 10), collation: parseInt(collation, 10) })
    tables.set(table, columns)
  }
  check(tables.size === 9 && [...tables.values()].flat().length === 83)
  for (const scenario of ['O', 'M', 'F2']) {
    const source = buildA6Source({ scenario, schema, readerSchema: 'a6_reader_' + 'b'.repeat(32) })
    let t = 0
    for (const [name, columns] of tables) {
      const actual = A6_TABLES[t++]
      check(actual.name === name && actual.columns.length === columns.length && source.columns[name].length === columns.length)
      columns.forEach((c, i) => {
        const col = actual.columns[i]
        check(source.columns[name][i] === c.name && col.name === c.name && col.tag === c.tag
          && col.attnum === c.attnum && col.nullable === c.nullable)
      })
    }
  }
  return [...tables]
}

function fixture(plan, mode = 'READER', enumOid = 17001) {
  const state = { schema, name: 'ManagementState', typtype: 'e', oid: enumOid, labels: [...labels] }
  const manifest = { schema, state, gateOid: 18000, relations: [], directory: [], readerOrigins: [] }
  const results = plan.map(([table, columns], t) => {
    const relationOid = 19000 + t
    const rowTypeOid = 20000 + t
    const keys = [1, 1, 2, 1, 2, 2, 1, 1, 2][t]
    const meta = Array(20).fill(null)
    meta[7] = 't'
    meta[10] = 'SELECT p.* FROM ' + schema + '.' + table + ' AS p ORDER BY ' + columns.slice(0, keys).map(c => 'p."' + c.name + '"').join(', ')
    meta[11] = meta[12] = String(rowTypeOid)
    meta[13] = String(relationOid)
    const independent = { table, relationOid, rowTypeOid, attributes: [] }
    const observed = { table, meta, fromOid: meta[13], relationOid: meta[13], rowTypeOid: meta[12], attributes: [] }
    const fields = columns.map(({ name, tag, attnum, nullable, type, mod, collation }, i) => {
      const dataTypeID = type ?? enumOid
      const primaryPosition = i < keys ? i : null
      if (t === 1 && i === 5) independent.attributes.push({ attrelid: relationOid, attnum: 6, attisdropped: true })
      independent.attributes.push({ attrelid: relationOid, attnum, attname: name, attisdropped: false, attnotnull: !nullable,
        atttypid: dataTypeID, typlen: sizes[tag], atttypmod: mod, attcollation: collation, primaryPosition })
      observed.attributes.push([name, String(dataTypeID), String(attnum), nullable ? 'f' : 't', String(mod),
        String(collation), null, null, i < keys ? String(i) : null, 'f'])
      return { name, tableID: mode === 'READER' ? 0 : relationOid, columnID: mode === 'READER' ? 0 : attnum,
        dataTypeID, dataTypeSize: sizes[tag], dataTypeModifier: mod, format: 'text' }
    })
    manifest.relations.push(independent)
    manifest.directory.push(observed)
    manifest.readerOrigins.push(fields.map(() => ({ tableID: 0, columnID: 0 })))
    return { table, result: { fields, rows: [columns.map(c => c.nullable ? null : values[c.tag])], tag: 'SELECT 1' } }
  })
  const options = mode === 'V0' ? { mode, gate: { fields: [{ name: 'id', tableID: manifest.gateOid, columnID: 1,
    dataTypeID: 23, dataTypeSize: 4, dataTypeModifier: -1, format: 'text' }], rows: [['1']], tag: 'SELECT 1' } } : { mode: 'READER' }
  return { results, manifest, options }
}
const adapt = f => adaptA6Snapshot(f.results, f.manifest, f.options)
const row = (f, t) => f.results[t].result.rows[0]
const field = (tables, t, i) => tables[t].rows[0][i]
function setRows(f, t, rows) {
  Object.assign(f.results[t].result, { rows, tag: 'SELECT ' + rows.length })
}

function templateCases() {
  id = 'CATALOG_TEMPLATES'
  const lookup = 'SELECT oid,proname FROM pg_proc WHERE pronamespace=$1::regnamespace'
  const probe = 'SELECT v,length(v) AS chars,octet_length(v) AS bytes FROM (SELECT ($1::pg_temp.a6_char_probe).v) p'
  const args = [schema]
  const query = catalogQuery(lookup, args, 'T')
  args[0] = 'PRIVATE_SENTINEL'
  check(query.text === lookup && query.values[0] === schema)
  check(catalogQuery(probe, ['(x )'], 'T').text === probe)
  for (const [sql, params, status] of [
    [lookup + ' ', [schema], 'T'], [lookup, [], 'T'], [lookup, [schema, schema], 'T'],
    [lookup, ['PRIVATE_SENTINEL'], 'T'], [lookup, [schema], 'I'], [lookup, [schema], 'E'],
    [probe + ';', ['(x )'], 'T'], [probe, [], 'T'], [probe, ['(PRIVATE_SENTINEL)'], 'T'],
    [probe, ['(x )'], 'I'], ['BEGIN READ ONLY', [], 'T'], ['COMMIT', ['PRIVATE_SENTINEL'], 'T'],
  ]) {
    let message
    try { catalogQuery(sql, params, status) } catch (error) { message = error.message }
    check(message === 'E_TEMPLATE')
    negatives++
  }
}

function adapterCases(plan) {
  id = 'READER'
  const base = fixture(plan)
  const a = adapt(base)
  const bytes = roundTrip(a.tables)
  const direct = fixture(plan, 'V0')
  const v = adapt(direct)
  check(v.gate.rows[0][0] === '1' && v.receivedBytes === a.receivedBytes + 5 && roundTrip(v.tables).equals(bytes))
  check(v.raw[1].fields[5].columnID === 7 && a.raw[1].fields[5].columnID === 0)
  check(roundTrip(adapt(fixture(plan, 'READER', 17002)).tables).equals(bytes))
  check(a.raw[0].lengths[0][9] === -1 && a.raw[0].rows[0][9] === null && a.raw[0].lengths[0][3] === Buffer.byteLength(values[6]))
  check(a.raw[3].rows[0][2] === values[10] && a.raw[0].rows[0][14] === values[9])
  row(base, 0)[3] = 'changed'
  base.results[0].result.fields[0].name = 'changed'
  check(a.raw[0].rows[0][3] === values[6] && a.raw[0].fields[0].name === 'id')
  const nonzero = fixture(plan, 'V0')
  nonzero.options = { mode: 'READER' }
  reject('E_CATALOG', () => adapt(nonzero))
  nonzero.manifest.readerOrigins = plan.map(([, columns], t) =>
    columns.map(({ attnum }) => ({ tableID: 19000 + t, columnID: attnum })))
  check(roundTrip(adapt(nonzero).tables).equals(bytes))

  id = 'DESCRIPTION'
  const bad = (code, mutate, initial = fixture(plan)) => {
    const f = structuredClone(initial)
    mutate(f)
    reject(code, () => adapt(f))
  }
  const first = f => f.results[0].result
  for (const [key, value] of Object.entries({ name: 'other', tableID: 19000, columnID: 1, dataTypeID: 25,
    dataTypeSize: 4, dataTypeModifier: 0, format: 'binary' })) {
    bad('E_CATALOG', f => { first(f).fields[0][key] = value })
    bad('E_CATALOG', f => { delete first(f).fields[0][key] })
  }
  for (const mutate of [
    f => first(f).fields.reverse(), f => first(f).fields.pop(), f => first(f).fields.push(first(f).fields[0]),
    f => { first(f).fields[0].extra = true }, f => { first(f).fields[5].dataTypeModifier = 64 },
    f => { first(f).fields[14].dataTypeModifier = -1 }, f => { first(f).fields[10].dataTypeID++ },
    f => { f.manifest.readerOrigins[0] = null }, f => { f.manifest.readerOrigins[0][0].columnID++ },
    f => { first(f).fields = first(f).fields.map(({ name, dataTypeID, format }) => ({ name, dataTypeID, format })) },
  ]) bad('E_CATALOG', mutate)
  bad('E_CATALOG', f => { f.results[1].result.fields[5].columnID = 6 }, direct)
  bad('E_CATALOG', f => { first(f).fields[0].tableID = 0 }, direct)
  bad('E_CATALOG', f => { f.options.gate.fields[0].tableID++ }, direct)
  bad('E_SCHEMA', f => { f.options.gate.rows[0][0] = '2' }, direct)
  bad('E_SCHEMA', f => { delete f.options.gate }, direct)

  id = 'CATALOG'
  for (const mutate of [
    m => m.state.labels.reverse(), m => { m.state.schema = 'other' }, m => { m.state.name = 'other' },
    m => { m.state.oid++ }, m => { m.directory[0].meta[7] = 'f' }, m => { m.directory[0].meta[11] = '0' },
    m => { m.directory[0].meta[10] += ' ' }, m => { m.directory[0].fromOid = '0' },
    m => { m.relations[1].attributes[5].attisdropped = false }, m => m.relations[1].attributes.splice(5, 1),
    m => { m.relations[1].attributes[6].attnum = 6 }, m => { m.relations[0].attributes[5].atttypmod = 64 },
    m => { m.relations[0].attributes[0].attnotnull = false }, m => { m.relations[0].attributes[3].attcollation = 0 },
    m => { m.relations[0].attributes[0].typlen++ }, m => { m.relations[0].attributes[0].atttypid++ },
    m => m.directory[1].attributes.reverse(), m => m.directory[0].attributes.pop(),
    m => { m.directory[0].attributes[1] = m.directory[0].attributes[0] },
  ]) bad('E_CATALOG', f => mutate(f.manifest))
  for (const k of [0, 1, 2, 3, 4, 5, 8, 9]) bad('E_CATALOG', f => { f.manifest.directory[0].attributes[0][k] = '?' })
  id = 'DATA_ROW'
  bad('E_ROW_COUNT', f => { first(f).tag = 'SELECT 0' })
  bad('E_ROW_COUNT', f => { first(f).tag = 'SELECT 01' })
  for (const mutate of [
    f => f.results.reverse(), f => f.results.pop(), f => f.results.push(f.results[0]),
    f => row(f, 0).pop(), f => row(f, 0).push(null), f => { delete row(f, 0)[3] },
    f => { row(f, 1)[2] = 1 }, f => { first(f).error = {} },
  ]) bad('E_SCHEMA', mutate)
  bad('E_NULL_TAG', f => { row(f, 0)[0] = null })
}

function typeCases(plan) {
  id = 'TYPES'
  const f = fixture(plan)
  row(f, 0)[11] = ''
  row(f, 0)[12] = 'null'
  row(f, 2)[9] = '\\x'
  const a = adapt(f)
  check(a.raw[0].lengths[0][11] === 0 && a.raw[0].lengths[0][12] === 4)
  const decoded = decode(roundTrip(a.tables))
  const bytes = (t, i) => field(decoded, t, i).bytes
  check(bytes(0, 11).length === 0 && bytes(0, 12).equals(Buffer.from('null')) && bytes(0, 13) === null)
  check(bytes(2, 9).length === 0 && bytes(2, 11) === null && bytes(3, 2).equals(Buffer.from([0, 171, 255, 128])))
  check(bytes(0, 3).equals(Buffer.from(values[6])) && bytes(0, 2).equals(Buffer.from(precise)))
  check(bytes(1, 2).toString() === values[3] && bytes(2, 1).toString() === values[2])
  const valid = (t, i, input, expected = Buffer.from(input)) => {
    row(f, t)[i] = input
    check(field(decode(roundTrip(adapt(f).tables)), t, i).bytes.equals(expected))
  }
  const invalid = (t, i, code, inputs) => {
    const saved = row(f, t)[i]
    for (const input of inputs) {
      row(f, t)[i] = input
      reject(code, () => adapt(f))
    }
    row(f, t)[i] = saved
  }
  for (const [t, i, min, max] of [[0, 4, '-2147483648', '2147483647'], [2, 1, '-9223372036854775808', values[2]], [1, 2, '0', values[3]]]) {
    for (const input of [min, max, '0']) valid(t, i, input)
    invalid(t, i, 'E_INT_RANGE', [String(BigInt(min) - 1n), String(BigInt(max) + 1n), '9'.repeat(300)])
    invalid(t, i, 'E_INT_FORM', ['-0', '+1', '01', '', ' 1', '1\n', '1e1', '0x1', '1.0'])
  }
  valid(2, 6, 'f', Buffer.from([0]))
  valid(2, 6, 't', Buffer.from([1]))
  invalid(2, 6, 'E_BOOL', ['F', 'T', 'true', '0', ''])
  invalid(0, 0, 'E_UUID', [uuid.toUpperCase(), uuid.slice(1), uuid.replaceAll('-', ''), uuid + '\n'])
  invalid(0, 3, 'E_UTF8', ['\ud800', '\udfff'])
  for (const state of labels) valid(0, 10, state)
  invalid(0, 10, 'E_ENUM', ['frozen', '', 'UNKNOWN'])
  invalid(0, 5, 'E_SCHEMA', ['a'.repeat(63), 'a'.repeat(65), '忆'.repeat(64), 'A'.repeat(64), 'a'.repeat(63) + ' '])
  valid(3, 2, '\\x', Buffer.alloc(0))
  valid(3, 2, '\\x' + 'ff00'.repeat(1024), Buffer.alloc(2048, Buffer.from([255, 0])))
  invalid(3, 2, 'E_BYTEA', ['', 'ff', '\\X00', '\\x0', '\\xgg', '\\x00\n', '\\x00zz'])

  id = 'UTC'
  for (const [date, fraction, out] of [
    ['0001-01-01', '', '000000'], ['1582-10-10', '.4', '400000'], ['2000-02-29', '.12345', '123450'],
    ['2024-02-29', '.000001', '000001'], ['9999-12-31', '.999999', '999999'],
  ]) valid(0, 14, date + ' 23:59:59' + fraction + '+00', Buffer.from(date + 'T23:59:59.' + out + 'Z'))
  invalid(0, 14, 'E_TIME_RANGE', ['0000-01-01', '1900-02-29', '2023-02-29', '2020-00-01', '2020-13-01', '2020-04-31', '2020-01-00']
    .map(d => d + ' 00:00:00+00').concat(['24:00:00', '00:60:00', '00:00:60'].map(t => '2020-01-01 ' + t + '+00')))
  invalid(0, 14, 'E_TIME_FORM', ['infinity', '-infinity', '1' + values[9], values[9] + ' BC', values[9] + '\n',
    ...['+08', '-01', 'Z', '+00:00', '.1234567+00', '.+00'].map(s => '2020-01-01 00:00:00' + s)])

  id = 'JSON_BYTE'
  for (const json of ['"\\u0000\\uD800"', '"\\"\\\\\\/\\b\\f\\n\\r\\t"', '["忆",{"a":-1.2e-3,"a":2}]',
    ' 1e9999999999\r\n', '0', 'null', '[]', '{}', '[[]]', 'true']) valid(0, 2, json)
  invalid(0, 2, 'E_UTF8', ['"\ud800"'])
  invalid(0, 2, 'E_JSON_SYNTAX', ['', '\uFEFFnull', 'NULL', 'NaN', '-Infinity', '+1', '1.', '.1', '01', '1e+', '--1',
    '[,]', '[1,]', '[1 2]', '[1}', '{}[]', '{}\u00a0', '{"x":}', '{x:1}', '{"a":1,}', '{"a" "b"}',
    '"\\x00"', '"\\u000"', '"a\nb"', '"abc', 'null false', '/*x*/true', '[[]'])
}

// Independent expected limit from the pinned PostgreSQL 16.15 calibration.
const pgDepthLimit = 16374

function jsonDepthCases(plan) {
  const f = fixture(plan)
  const numberLeaf = '9007199254740993.00000000000000001'
  const stringLeaf = ' "忆 [ {} ]" '
  const array = (depth, leaf) => '['.repeat(depth) + leaf + ']'.repeat(depth)
  const object = (depth, leaf) => '{"k":'.repeat(depth) + leaf + '}'.repeat(depth)
  const mixed = pairs => '[{"k":'.repeat(pairs) + numberLeaf + '}]'.repeat(pairs)
  for (const [testId, atLimit, overLimit] of [
    ['JSON_DEPTH_ARRAY', array(pgDepthLimit, numberLeaf), array(pgDepthLimit + 1, numberLeaf)],
    ['JSON_DEPTH_OBJECT', object(pgDepthLimit, stringLeaf), object(pgDepthLimit + 1, stringLeaf)],
    ['JSON_DEPTH_MIXED', mixed(pgDepthLimit / 2), '[' + mixed(pgDepthLimit / 2) + ']'],
    ['JSON_DEPTH_EMPTY_ARRAY', array(pgDepthLimit - 1, '[]'), array(pgDepthLimit, '[]')],
    ['JSON_DEPTH_EMPTY_OBJECT', object(pgDepthLimit - 1, '{}'), object(pgDepthLimit, '{}')],
  ]) {
    id = testId
    row(f, 0)[2] = atLimit
    const encoded = roundTrip(adapt(f).tables)
    check(field(decode(encoded), 0, 2).bytes.equals(Buffer.from(atLimit)))

    row(f, 0)[2] = overLimit
    reject('E_JSON_DEPTH', () => adapt(f))
    const overLimitBytes = Buffer.from(overLimit)
    const tables = decode(encoded)
    field(tables, 0, 2).bytes = overLimitBytes
    reject('E_JSON_DEPTH', () => encode(tables))

    // Substitute a same-size field so the decoder sees valid frame lengths.
    const padding = Buffer.from('0'.padEnd(overLimitBytes.length, ' '))
    field(tables, 0, 2).bytes = padding
    const frame = encode(tables)
    const start = frame.indexOf(padding)
    check(start >= 0)
    overLimitBytes.copy(frame, start)
    reject('E_JSON_DEPTH', () => decode(frame))
  }
}

function wireCases(plan) {
  id = 'GOLDEN_V1'
  const f = fixture(plan)
  for (let t = 0; t < 9; t++) setRows(f, t, [])
  const empty = adapt(f).tables
  check(roundTrip(empty).equals(Buffer.alloc(36)))
  const r = ['A', '1', '']
  setRows(f, 8, [r])
  const golden = Buffer.concat([Buffer.alloc(32), Buffer.from('00000001 00000014 06010000000141 01010000000131 060100000000'.replaceAll(' ', ''), 'hex')])
  check(roundTrip(adapt(f).tables).equals(golden))
  check(encode(decode(golden)).equals(golden))
  // Prefix order wins even though the longer body starts with a lower value.
  const long = ['0', '1', '忆'.repeat(86)]
  setRows(f, 8, [long])
  const wide = roundTrip(adapt(f).tables)
  check(wide.readUInt32BE(36) === 278 && wide.readUInt32BE(56) === 258)
  setRows(f, 8, [long, r, ['B', '1', ''], r])
  const sorted = roundTrip(adapt(f).tables)
  const rows = decode(sorted)[8].rows
  check(rows.length === 4 && rows.map(row => row[0].bytes.toString()).join('') === 'AAB0')
  f.results[8].result.rows.reverse()
  check(roundTrip(adapt(f).tables).equals(sorted))
  const unordered = Buffer.from(sorted)
  unordered[46] = 90
  reject('E_ORDER', () => decode(unordered))
  id = 'FRAMES'
  const corrupt = (source, code, edit) => {
    const copy = Buffer.from(source)
    edit(copy)
    reject(code, () => decode(copy))
  }
  for (let i = 0; i < golden.length; i++) reject('E_TRUNCATED', () => decode(golden.subarray(0, i)))
  reject('E_TRAILING', () => decode(Buffer.concat([golden, Buffer.alloc(1)])))
  reject('E_SCHEMA', () => decode(new Uint8Array(golden)))
  corrupt(golden, 'E_LIMIT_ROWS', b => b.writeUInt32BE(0xffffffff, 32))
  corrupt(golden, 'E_LIMIT_ROWS', b => b.writeUInt32LE(1, 32))
  corrupt(golden, 'E_TRUNCATED', b => b.writeUInt32BE(0xffffffff, 36))
  corrupt(golden, 'E_LEN', b => b.writeUInt32BE(19, 36))
  corrupt(Buffer.concat([golden, Buffer.alloc(1)]), 'E_LEN', b => b.writeUInt32BE(21, 36))
  corrupt(golden, 'E_LEN', b => b.writeUInt32BE(0xffffffff, 42))
  corrupt(golden, 'E_LEN', b => b.writeUInt32LE(1, 42))
  corrupt(golden, 'E_LEN', b => { b[41] = 0 })
  corrupt(golden, 'E_NULL_TAG', b => { b[41] = 2 })
  corrupt(golden, 'E_NULL_TAG', b => { b[55] = 0 })
  corrupt(golden, 'E_TAG', b => { b[40] = 255 })
  corrupt(golden, 'E_TAG', b => { b[47] = 6 })
  corrupt(golden, 'E_UTF8', b => { b[46] = 255 })
  for (const invalid of [[0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe2, 0x82]]) {
    const text = Buffer.from(invalid)
    const binary = Buffer.concat([golden, text])
    binary.writeUInt32BE(20 + text.length, 36)
    binary.writeUInt32BE(text.length, 56)
    reject('E_UTF8', () => decode(binary))
  }
  corrupt(golden, 'E_INT_FORM', b => { b[53] = 43 })
  const full = roundTrip(adapt(fixture(plan)).tables)
  // Locate fields via frame lengths, independently of the decoder.
  function position(t, i) {
    let p = 0
    for (let k = 0; k < t; k++) p += 8 + full.readUInt32BE(p + 4)
    p += 8
    for (let k = 0; k < i; k++) p += 6 + full.readUInt32BE(p + 2)
    return p
  }
  corrupt(full, 'E_TAG', b => { b[position(0, 9)] = 6 })
  for (const [t, i, code, value] of [
    [0, 0, 'E_UUID', 65], [0, 2, 'E_JSON_SYNTAX', 33], [0, 2, 'E_UTF8', 255], [0, 5, 'E_SCHEMA', 32],
    [0, 10, 'E_ENUM', 97], [0, 14, 'E_TIME_FORM', 32], [1, 2, 'E_INT_RANGE', 57], [2, 6, 'E_BOOL', 2],
  ]) {
    corrupt(full, code, b => { b[position(t, i) + 6] = value })
    const tables = decode(full)
    field(tables, t, i).bytes[0] = value
    reject(code, () => encode(tables))
  }
  corrupt(full, 'E_TIME_RANGE', b => { b[position(0, 14) + 11] = 57 })
  const bad = (code, edit) => {
    const tables = decode(full)
    edit(tables)
    reject(code, () => encode(tables))
  }
  bad('E_TAG', t => { field(t, 0, 9).tag = 6 })
  bad('E_NULL_TAG', t => { field(t, 0, 0).bytes = null })
  bad('E_SCHEMA', t => { field(t, 0, 0).bytes = uuid })
  bad('E_SCHEMA', t => { field(t, 0, 0).other = 1 })
  bad('E_SCHEMA', t => { t[0].rows[0].reverse() })
  bad('E_SCHEMA', t => { t[0].rows[0].pop() })
  bad('E_SCHEMA', t => { delete t[0].rows[0][0]; t[0].rows[0].extra = null })
  bad('E_SCHEMA', t => { t[0].rows[0].push(field(t, 0, 0)) })
  bad('E_SCHEMA', t => { t.reverse() })
  bad('E_SCHEMA', t => { t.pop() })
  bad('E_SCHEMA', t => { t.push(t[0]) })
}

function budgetCases(plan) {
  id = 'RAW_LIMIT'
  for (const mode of ['READER', 'V0']) {
    const f = fixture(plan, mode)
    const pad = row(f, 8)
    pad[2] += 'x'.repeat(1048576 - adapt(f).receivedBytes)
    check(adapt(f).receivedBytes === 1048576)
    pad[2] += 'x'
    reject('E_LIMIT_BYTES', () => adapt(f))
  }
  id = 'ROW_LIMIT'
  const f = fixture(plan)
  for (let t = 0; t < 9; t++) setRows(f, t, Array(64).fill(row(f, t)))
  const { tables } = adapt(f)
  const encoded = roundTrip(tables)
  check(decode(encoded).every(t => t.rows.length === 64))
  setRows(f, 8, Array(65).fill(row(f, 8)))
  reject('E_LIMIT_ROWS', () => adapt(f))
  tables[8].rows.push(tables[8].rows[0])
  reject('E_LIMIT_ROWS', () => encode(tables))
  tables[8].rows.pop()
  id = 'BYTE_LIMIT'
  // Exercise the independent post-conversion limit with synthetic typed bytes.
  const pad = field(tables, 8, 2)
  pad.bytes = Buffer.alloc(pad.bytes.length + 1061540 - encoded.length, 97)
  const exact = roundTrip(tables)
  check(exact.length === 1061540)
  pad.bytes = Buffer.concat([pad.bytes, Buffer.from('x')])
  reject('E_LIMIT_BYTES', () => encode(tables))
  reject('E_LIMIT_BYTES', () => decode(Buffer.concat([exact, Buffer.alloc(1)])))
}

function redactionCases(plan) {
  id = 'REDACTION'
  const f = fixture(plan)
  const sentinel = 'PRIVATE_SYNTHETIC_SENTINEL'
  Object.defineProperty(f.results[0].result, 'fields', { get() { throw new Error(sentinel) } })
  reject('E_SCHEMA', () => adapt(f))
  const typed = adapt(fixture(plan)).tables
  Object.defineProperty(field(typed, 0, 0), 'bytes', { get() { throw new Error(sentinel) } })
  reject('E_SCHEMA', () => encode(typed))
  for (const [mode, code] of [
    ['--invalid-input', 'E_JSON_SYNTAX'], ['--over-depth', 'E_JSON_DEPTH'], ['--failed-check', 'E_TEST'],
  ]) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), mode], { encoding: 'utf8', timeout: 10000 })
    check(child.status === 1 && child.stdout === '' && child.stderr.trim() === 'A6 FAIL REDACTION ' + code)
    check(!(child.stdout + child.stderr).includes(sentinel))
  }
}

try {
  id = 'FROZEN_INPUT'
  const plan = readPlan()
  const mode = process.argv[2]
  if (['--invalid-input', '--over-depth', '--failed-check'].includes(mode)) {
    id = 'REDACTION'
    const f = fixture(plan)
    row(f, 0)[2] = 'PRIVATE_SYNTHETIC_SENTINEL'
    if (mode === '--over-depth') {
      const depth = pgDepthLimit + 1
      row(f, 0)[2] = '['.repeat(depth) + '"' + row(f, 0)[2] + '"' + ']'.repeat(depth)
    }
    if (mode === '--failed-check') check(row(f, 0)[2] === '')
    adapt(f)
    throw new Error('E_MISSING_REJECTION')
  }
  templateCases()
  adapterCases(plan)
  typeCases(plan)
  jsonDepthCases(plan)
  wireCases(plan)
  budgetCases(plan)
  redactionCases(plan)
  console.log('A6 BYTE v1 PASS', checks, 'checks,', negatives, 'fixed-category rejections')
} catch (error) {
  const code = a6ErrorCode(error) ?? 'E_TEST'
  console.error('A6 FAIL', id, code)
  process.exitCode = 1
}
