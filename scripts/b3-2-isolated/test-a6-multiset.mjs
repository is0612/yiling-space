// Local synthetic fixtures only. Never pass frames or private reports to assertions.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  A6_TABLES, BYTE_LIMIT, RAW_LIMIT, a6ErrorCode, checkedA6, encodeA6Snapshot, decodeA6Snapshot,
} from './a6-snapshot-codec.mjs'
import { JSONB_LIMITS, jsonbSemanticKey } from './a6-jsonb-semantic.mjs'
import { compareA6Snapshots, assertModeConsistency, netMultiplicity } from './a6-multiset.mjs'

let stage = 'INIT'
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
    check(error instanceof Error && error.message === code && a6ErrorCode(error) === code
      && Reflect.ownKeys(error).every(name => name === 'message' || name === 'stack'))
    negatives++
    return
  }
  throw new Error('E_MISSING_REJECTION')
}

const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const marker = 'PRIVATE_SYNTHETIC_SENTINEL'
const semanticNul = '"' + marker + '\\u0000"'
const defaults = [null, '1', '1', '1', Buffer.from([1]), uuid, marker, 'a'.repeat(64), 'FROZEN',
  '2026-12-19T00:00:00.000000Z', Buffer.from([0, 128, 255]), '1']

function row(index, overrides = {}) {
  return A6_TABLES[index].columns.map(({ name, tag }) => {
    const value = Object.hasOwn(overrides, name) ? overrides[name] : defaults[tag]
    return { name, tag, bytes: value === null ? null : Buffer.from(value) }
  })
}

function tables(index = 6, rows = []) {
  return A6_TABLES.map(({ name }, i) => ({ name, rows: i === index ? rows : [] }))
}

const json = (...values) => tables(6, values.map(payload => row(6, { payload })))
const compare = (left, right) => compareA6Snapshots('S_X1', left, right)
const modes = ['BYTE', 'SEMANTIC']
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function verifyReports(result, left, right, id = 'S_X1') {
  check(isDeepStrictEqual(Reflect.ownKeys(result), modes))
  for (const mode of modes) {
    check(result[mode].length === 9)
    for (const [i, report] of result[mode].entries()) {
      const name = A6_TABLES[i].name
      const expectedId = id.startsWith('CROSS_') ? [id, name, mode].join('_') : id
      check(isDeepStrictEqual(Reflect.ownKeys(report), [
        'comparison_id', 'mode', 'table_index', 'table_name', 'left_row_count', 'right_row_count', 'equal', 'diff_entries',
      ]))
      check(report.comparison_id === expectedId && report.mode === mode && report.table_index === i
        && report.table_name === name && report.left_row_count === left[i].rows.length
        && report.right_row_count === right[i].rows.length && Array.isArray(report.diff_entries)
        && report.equal === (report.diff_entries.length === 0))
      let net = 0
      for (const entry of report.diff_entries) {
        check(isDeepStrictEqual(Reflect.ownKeys(entry), [
          'row_key_sha256', 'left_multiplicity', 'right_multiplicity', 'missing_multiplicity', 'extra_multiplicity',
        ]))
        check(typeof entry.row_key_sha256 === 'string' && /^[0-9a-f]{64}$/.test(entry.row_key_sha256))
        const counts = [entry.left_multiplicity, entry.right_multiplicity, entry.missing_multiplicity, entry.extra_multiplicity]
        check(counts.every(n => Number.isInteger(n) && n >= 0 && n <= 64))
        const delta = netMultiplicity(entry)
        check(delta !== 0 && entry.missing_multiplicity === Math.max(-delta, 0)
          && entry.extra_multiplicity === Math.max(delta, 0))
        net += delta
      }
      check(net === report.right_row_count - report.left_row_count)
    }
  }
}

function oneDifference(report, left, right) {
  check(report.equal === false && report.diff_entries.length === 1)
  const [entry] = report.diff_entries
  check(entry.left_multiplicity === left && entry.right_multiplicity === right
    && entry.missing_multiplicity === Math.max(0, left - right)
    && entry.extra_multiplicity === Math.max(0, right - left) && netMultiplicity(entry) === right - left)
}

function frameCases() {
  stage = 'FRAMES'
  const left = json('1')
  const right = tables()
  const result = compare(left, right)
  verifyReports(result, left, right)
  // Independent wire fixture: three fields; the BYTE body is 56 bytes.
  const id = '050100000024' + Buffer.from(uuid).toString('hex')
  const version = '02010000000131'
  const byte = Buffer.from('00000038' + id + '0b010000000131' + version, 'hex')
  const semantic = Buffer.from('00000003' + id + '0b010000000b0301000000013100000000' + version, 'hex')
  check(result.BYTE[6].diff_entries[0].row_key_sha256 === digest(byte))
  check(result.SEMANTIC[6].diff_entries[0].row_key_sha256 === digest(semantic))
  // Same primary key. BYTE sorts the shorter frame first, SEMANTIC sorts by
  // the derived numeric payload. Neither order is a digest order.
  const changed = compare(json('1.0'), json('2'))
  check(isDeepStrictEqual(changed.BYTE[6].diff_entries.map(netMultiplicity), [1, -1]))
  check(isDeepStrictEqual(changed.SEMANTIC[6].diff_entries.map(netMultiplicity), [-1, 1]))
  const binary = byte => tables(2, [row(2, { oldDigest: Buffer.from([byte]) })])
  const unsigned = compare(binary(255), binary(128))
  for (const mode of modes) check(isDeepStrictEqual(unsigned[mode][2].diff_entries.map(netMultiplicity), [1, -1]))
  const input = json('1.0', '2', '2', '1')
  const wire = encodeA6Snapshot(input)
  const original = Buffer.from(wire)
  const shuffled = json('2', '1', '1.0', '2')
  const first = shuffled[6].rows[0]
  const ordered = compare(wire, shuffled)
  check(modes.every(mode => ordered[mode].every(table => table.equal)))
  check(wire.equals(original) && shuffled[6].rows[0] === first && encodeA6Snapshot(shuffled).equals(wire))
  check(isDeepStrictEqual(ordered, compare(input, decodeA6Snapshot(wire))))
}

function multisetCases() {
  stage = 'MULTIPLICITY'
  for (const [a, b] of [[1, 2], [2, 1], [2, 3], [3, 2], [1, 0], [0, 1], [64, 0], [0, 64], [64, 1]]) {
    const left = tables(6, Array(a).fill(row(6)))
    const right = tables(6, Array(b).fill(row(6)))
    const result = compare(left, right)
    verifyReports(result, left, right)
    for (const mode of modes) oneDifference(result[mode][6], a, b)
  }
  const sameRow = row(6)
  const left = tables(6, [sameRow])
  const right = tables(7, [sameRow])
  const moved = compare(left, right)
  verifyReports(moved, left, right)
  for (const mode of modes) {
    oneDifference(moved[mode][6], 1, 0)
    oneDifference(moved[mode][7], 0, 1)
    check(moved[mode][6].diff_entries[0].row_key_sha256 === moved[mode][7].diff_entries[0].row_key_sha256)
  }

  // Equal runs on both sides must be consumed, including before either tail.
  const mixed = compare(json('0', '1', '1', '2', '4', '6'), json('0', '1', '2', '3', '3', '5', '6'))
  for (const mode of modes) check(isDeepStrictEqual(mixed[mode][6].diff_entries.map(netMultiplicity), [-1, 2, -1, 1]))
  const a = json('1', '1.0', '2')
  const b = json('1.00', '2.0', '2')
  const merged = compare(a, b)
  verifyReports(merged, a, b)
  check(merged.BYTE[6].diff_entries.length === 4)
  check(isDeepStrictEqual(merged.SEMANTIC[6].diff_entries.map(entry =>
    [entry.left_multiplicity, entry.right_multiplicity]), [[2, 1], [1, 2]]))
  check(isDeepStrictEqual(merged, compare(json('2', '1', '1.0'), json('2', '2.0', '1.00'))))
}

function histogramCases() {
  stage = 'HISTOGRAM'
  // Fixed wire order (length first) and independent numeric equivalence classes.
  // Count fixture indices directly, without calling any key or merge functions.
  const values = ['0', '1', '2', '1.0', '2.0', '1.00']
  const classes = { BYTE: [[0], [1], [2], [3], [4], [5]], SEMANTIC: [[0], [1, 3, 5], [2, 4]] }
  const build = counts => json(...counts.flatMap((n, i) => Array(n).fill(values[i])).reverse())
  const sum = (counts, group) => group.reduce((n, i) => n + counts[i], 0)
  for (let i = 0; i < 64; i++) {
    const a = [i % 4, 2, i % 5, 0, i % 3, 1]
    const b = [i % 3, i % 5, 1, i % 4, 1, 0]
    const result = compare(build(a), build(b))
    for (const mode of modes) {
      const expected = classes[mode].map(group => [sum(a, group), sum(b, group)]).filter(([l, r]) => l !== r)
      const report = result[mode][6]
      const actual = report.diff_entries.map(e => [e.left_multiplicity, e.right_multiplicity])
      check(report.equal === (expected.length === 0) && isDeepStrictEqual(actual, expected))
    }
  }
}

function semanticCases() {
  stage = 'SEMANTIC'
  for (const [a, b] of [
    ['1', '1.00'], ['{"a":1,"b":[2]}', '{"b":[2.00],"a":1.0}'], ['"a"', '"\\u0061"'],
  ]) {
    const result = compare(json(a), json(b))
    check(!result.BYTE[6].equal && result.SEMANTIC[6].equal && result.SEMANTIC[6].diff_entries.length === 0)
  }
  for (const [a, b] of [
    ['9007199254740992', '9007199254740993'], ['0.123456789012345678901', '0.123456789012345678902'],
    ['[1,2]', '[2,1]'], ['true', '1'], ['"1"', '1'], ['null', '"null"'], ['[]', '{}'], ['"é"', '"e\\u0301"'],
  ]) {
    const result = compare(json(a), json(b))
    for (const mode of modes) check(result[mode][6].diff_entries.length === 2)
  }
  for (const [index, a, b] of [
    [0, { reason: null }, { reason: '' }], [0, { result: null }, { result: 'null' }],
    [1, { backendPid: '1' }, { backendPid: '2' }], [1, { transactionId: '1' }, { transactionId: '2' }],
    [2, { oldDigest: Buffer.alloc(0) }, { oldDigest: null }],
    [2, { newDigest: Buffer.from([255]) }, { newDigest: Buffer.from([254]) }],
    [6, { version: '1' }, { version: '2' }], [8, { implementation: 'é' }, { implementation: 'e\u0301' }],
  ]) {
    const left = tables(index, [row(index, a)])
    const right = tables(index, [row(index, b)])
    const result = compare(left, right)
    verifyReports(result, left, right)
    for (const mode of modes) {
      const entries = result[mode][index].diff_entries
      check(entries.length === 2 && entries.some(e => e.missing_multiplicity === 1) && entries.some(e => e.extra_multiplicity === 1))
    }
  }
}

// Frozen synthetic states. A symbol denotes a complete row, never a primary
// key. Delta tuples specify [symbol, left count, right count] independently
// of both input lists. No expected value is obtained from another comparison.
const fixtures = {
  base: [8, {}],
  proof: [1, {}], plan: [2, {}], seal: [3, {}], consume: [4, {}], finish: [5, {}],
  old: [6, {}], updated: [6, { version: '2' }], spelling: [6, { payload: '1.0' }],
  alt: [7, {}],
  pid: [1, { backendPid: '2' }],
  xid: [1, { transactionId: '18446744073709551615' }],
  uid: [1, { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }],
  time: [1, { createdAt: '2026-12-19T00:00:00.000001Z' }],
}
function state(symbols) {
  const snapshot = tables()
  for (const symbol of symbols) {
    const [index, values] = fixtures[symbol]
    snapshot[index].rows.push(row(index, values))
  }
  return snapshot
}

// Independent diagnostic framing for these non-null fixtures. Both JSONB
// spellings here have the one pre-registered semantic node for decimal one.
function expectedKey(symbol, mode) {
  const fields = row(...fixtures[symbol])
  const parts = fields.map(({ tag, bytes }) => {
    if (mode === 'SEMANTIC' && tag === 11) {
      check(bytes.equals(Buffer.from('1')) || bytes.equals(Buffer.from('1.0')))
      bytes = Buffer.from('0301000000013100000000', 'hex')
    }
    const header = Buffer.from([tag, 1, 0, 0, 0, 0])
    header.writeUInt32BE(bytes.length, 2)
    return Buffer.concat([header, bytes])
  })
  const body = Buffer.concat(parts)
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(mode === 'BYTE' ? body.length : fields.length)
  return Buffer.concat([prefix, body])
}

function scenarioCases() {
  const cases = [
    ['S_R', ['base', 'proof', 'old'], ['old', 'proof', 'base'], [], []],
    ['S_L1', ['base', 'old'], ['base', 'old'], [], []],
    ['S_L1', ['old'], ['old', 'old'], [['old', 1, 2]], [['old', 1, 2]]],
    ['S_X1', ['proof', 'plan', 'seal', 'old'], ['proof', 'plan', 'seal', 'consume', 'finish', 'updated'],
      [['consume', 0, 1], ['finish', 0, 1], ['old', 1, 0], ['updated', 0, 1]],
      [['consume', 0, 1], ['finish', 0, 1], ['old', 1, 0], ['updated', 0, 1]]],
    ['R_L1', ['old', 'base'], ['base', 'old'], [], []],
    ['R_L1', ['old', 'old'], ['old', 'alt'],
      [['old', 2, 1], ['alt', 0, 1]], [['old', 2, 1], ['alt', 0, 1]]],
    ['V0_V', ['base'], ['base'], [], []],
    ['V0_V', ['base'], ['base', 'proof', 'plan', 'seal', 'consume', 'finish', 'old'],
      [['proof', 0, 1], ['plan', 0, 1], ['seal', 0, 1], ['consume', 0, 1], ['finish', 0, 1], ['old', 0, 1]],
      [['proof', 0, 1], ['plan', 0, 1], ['seal', 0, 1], ['consume', 0, 1], ['finish', 0, 1], ['old', 0, 1]]],
    ['CROSS_O_M', ['base', 'old'], ['base', 'spelling'], [['old', 1, 0], ['spelling', 0, 1]], []],
    ['CROSS_O_F2', ['base', 'proof'], ['base', 'pid'],
      [['proof', 1, 0], ['pid', 0, 1]], [['proof', 1, 0], ['pid', 0, 1]]],
    ['CROSS_M_F2', ['base', 'old'], ['base', 'alt'],
      [['old', 1, 0], ['alt', 0, 1]], [['old', 1, 0], ['alt', 0, 1]]],
    ...['xid', 'uid', 'time'].map(symbol => ['CROSS_O_M', ['base', 'proof'], ['base', symbol],
      [['proof', 1, 0], [symbol, 0, 1]], [['proof', 1, 0], [symbol, 0, 1]]]),
  ]
  check(cases.length === 14)
  for (const [id, before, after, byte, semantic] of cases) {
    stage = id
    const left = state(before)
    const right = state(after)
    const result = compareA6Snapshots(id, left, right)
    verifyReports(result, left, right, id)
    for (const [mode, delta] of [['BYTE', byte], ['SEMANTIC', semantic]]) {
      const expected = A6_TABLES.map(() => [])
      for (const [symbol, a, b] of delta) {
        expected[fixtures[symbol][0]].push({ key: expectedKey(symbol, mode), a, b })
      }
      for (const [i, entries] of expected.entries()) {
        const report = result[mode][i]
        check(report.equal === (entries.length === 0))
        if (i === 8) check(report.equal)
        entries.sort((x, y) => Buffer.compare(x.key, y.key))
        check(isDeepStrictEqual(report.diff_entries, entries.map(({ key, a, b }) => ({
          row_key_sha256: digest(key), left_multiplicity: a, right_multiplicity: b,
          missing_multiplicity: Math.max(a - b, 0), extra_multiplicity: Math.max(b - a, 0),
        }))))
      }
    }
  }
}

function matrixCases() {
  stage = 'MATRIX'
  const all = A6_TABLES.map(({ name }, i) => ({ name, rows: [row(i)] }))
  const wire = encodeA6Snapshot(all)
  for (const id of ['ROUND_TRIP', 'S_R', 'S_L1', 'S_X1', 'R_L1', 'V0_V', 'CROSS_O_M', 'CROSS_O_F2', 'CROSS_M_F2']) {
    const result = compareA6Snapshots(id, all, wire)
    verifyReports(result, all, all, id)
    check(modes.every(mode => result[mode].every(report => report.equal)))
  }
  // Combine two real reports with matching metadata and counts but contradictory
  // equality. Exercise the same per-table guard as the public comparison path.
  const equal = compare(json('1'), json('1'))
  const unequal = compare(json('1'), json('2'))
  reject('E_INVARIANT', () => assertModeConsistency(equal.BYTE[6], unequal.SEMANTIC[6]))
}

function limits() {
  stage = 'BUDGET'
  const full = A6_TABLES.map(({ name }, i) => ({ name, rows: Array.from({ length: 64 }, () => row(i)) }))
  const pad = full[8].rows[0][2]
  pad.bytes = Buffer.alloc(pad.bytes.length + BYTE_LIMIT - encodeA6Snapshot(full).length, 97)
  const exact = encodeA6Snapshot(full)
  check(exact.length === BYTE_LIMIT)
  const result = compare(full, exact)
  check(modes.every(mode => result[mode].every(t => t.equal && t.left_row_count === 64 && t.right_row_count === 64)))
  const distinct = start => tables(8, Array.from({ length: 64 }, (_, i) => row(8, { implementation: String(start + i) })))
  const disjoint = compare(distinct(0), distinct(64))
  for (const mode of modes) {
    const entries = disjoint[mode][8].diff_entries
    check(entries.length === 128 && entries.filter(e => e.missing_multiplicity === 1).length === 64
      && entries.filter(e => e.extra_multiplicity === 1).length === 64)
  }
  reject('E_LIMIT_BYTES', () => compare(tables(), Buffer.concat([exact, Buffer.alloc(1)])))
  pad.bytes = Buffer.concat([pad.bytes, Buffer.alloc(1)])
  reject('E_LIMIT_BYTES', () => compare(full, tables()))
  reject('E_LIMIT_ROWS', () => compare(tables(6, Array(65).fill(row(6))), tables()))
  const deep = '['.repeat(16374) + '0' + ']'.repeat(16374)
  check(compare(json(deep), json(deep)).SEMANTIC[6].equal)
  reject('E_JSON_DEPTH', () => compare(json('[' + deep + ']'), tables()))
}

function malformed() {
  stage = 'MALFORMED'
  for (const id of [marker, uuid, 'CROSS_M_O', 'CROSS_O_M_PRIVATE', null, {}]) {
    reject('E_SCHEMA', () => compareA6Snapshots(id, tables(), tables()))
  }
  const input = json('1')
  const wire = encodeA6Snapshot(input)
  reject('E_TRUNCATED', () => compare(wire.subarray(0, -1), wire))
  reject('E_TRAILING', () => compare(wire, Buffer.concat([wire, Buffer.alloc(1)])))
  for (const [index, byte, code] of [
    [0, 255, 'E_LIMIT_ROWS'], [28, 255, 'E_TRUNCATED'], [32, 1, 'E_TAG'], [33, 2, 'E_NULL_TAG'],
    [34, 255, 'E_LEN'], [38, 255, 'E_UTF8'],
  ]) {
    const invalid = Buffer.from(wire)
    invalid[index] = byte
    reject(code, () => compare(wire, invalid))
  }
  const unordered = encodeA6Snapshot(json('1', '2'))
  // Table 6 starts at offset 24; both complete row frames are 60 bytes.
  unordered.copyWithin(28, 88, 148)
  wire.copy(unordered, 88, 28, 88)
  reject('E_ORDER', () => compare(unordered, wire))
  const swapped = tables()
  swapped.reverse()
  reject('E_SCHEMA', () => compare(swapped, tables()))
  reject('E_SCHEMA', () => compare(tables(), tables(6, Array(1))))
  reject('E_JSON_SYNTAX', () => compare(json(marker), tables()))
  const hostile = row(6)
  Object.defineProperty(hostile[1], 'bytes', { get() { throw new Error(marker) } })
  reject('E_SCHEMA', () => compare(tables(6, [hostile]), tables()))
  reject('E_SCHEMA', () => netMultiplicity({ left_multiplicity: 0, right_multiplicity: marker }))
  reject('E_SCHEMA', () => assertModeConsistency({ get mode() { throw new Error(marker) } }, {}))
}

function semanticErrorCases() {
  stage = 'SEMANTIC_ERRORS'
  // Also check the codec-certified inputs through the comparator. On equal
  // BYTE frames, a semantic rejection must still abort the whole comparison.
  const wireCases = [
    ['1e131072', 'E_JSON_NUM'], [semanticNul, 'E_JSON_NUL'],
    ['"\\ud800"', 'E_JSON_HIGH_SURROGATE'], ['"\\udfff"', 'E_JSON_LOW_SURROGATE'],
    [' '.repeat(RAW_LIMIT) + '0', 'E_LIMIT_BYTES'],
  ]
  for (const [value, code] of wireCases) {
    const data = encodeA6Snapshot(json(value))
    check(decodeA6Snapshot(data)[6].rows.length === 1)
    reject(code, () => compare(data, data))
  }
  const late = tables(7, [row(7, { payload: '0e-16384' })])
  reject('E_JSON_NUM', () => compare(tables(0, [row(0)]), late))

  // BYTE rejects over-depth inputs first. Use the semantic entry point for
  // that guard and tighten only the relevant budget for each count fixture.
  const depth = JSONB_LIMITS.depth + 1
  const directCases = [
    ['['.repeat(depth) + '0' + ']'.repeat(depth), 'E_JSON_DEPTH'],
    ['[0]', 'E_LIMIT_NODES', { nodes: 1 }],
    ['{"a":0}', 'E_LIMIT_KEYS', { objectKeys: 0 }],
    ['[0]', 'E_LIMIT_ELEMENTS', { arrayElements: 0 }],
    ['0', 'E_LIMIT_BYTES', { keyBytes: 10 }],
  ]
  for (const [value, code, budget] of [...wireCases, ...directCases]) {
    const input = Buffer.from(value)
    reject(code, () => jsonbSemanticKey(input, budget))
    reject(code, () => checkedA6(() => jsonbSemanticKey(input, budget)))
  }
}

function redaction() {
  stage = 'REDACTION'
  for (const [flag, code, input] of [
    ['--invalid', 'E_JSON_SYNTAX', marker], ['--semantic-nul', 'E_JSON_NUL', semanticNul],
  ]) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), flag], { encoding: 'utf8', timeout: 10000 })
    check(child.status === 1 && child.stdout === '' && child.stderr.trim() === 'A6 MULTISET FAIL REDACTION ' + code
      && !child.stderr.includes(input) && !child.stderr.includes(marker))
  }
}

try {
  if (process.argv[2] === '--invalid') {
    stage = 'REDACTION'
    compare(tables(), json(marker))
    throw new Error('E_MISSING_REJECTION')
  }
  if (process.argv[2] === '--semantic-nul') {
    stage = 'REDACTION'
    const encoded = encodeA6Snapshot(json(semanticNul))
    compare(encoded, encoded)
    throw new Error('E_MISSING_REJECTION')
  }
  frameCases()
  multisetCases()
  histogramCases()
  semanticCases()
  matrixCases()
  scenarioCases()
  limits()
  malformed()
  semanticErrorCases()
  redaction()
  console.log('A6 MULTISET PASS', checks, 'checks,', negatives, 'fixed-category rejections')
} catch (error) {
  console.error('A6 MULTISET FAIL', stage, a6ErrorCode(error) ?? 'E_TEST')
  process.exitCode = 1
}
