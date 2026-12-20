// A6 v1. The schema is positional on the wire. Names are checked before encoding
// and restored on decode. Instance OIDs and the original protocol rows stay outside.
import { isUtf8 } from 'node:buffer'

export const RAW_LIMIT = 1024 * 1024
export const ROW_LIMIT = 64
export const BYTE_LIMIT = RAW_LIMIT + 2 * 83 * ROW_LIMIT + 4 * 9 * ROW_LIMIT + 4 * 9
export const STATES = Object.freeze(['FROZEN', 'RECONCILING', 'BLOCKED', 'READY_FOR_COMMIT', 'COMMITTED', 'ABANDONED'])

function table(name, keyCount, fields) {
  const columns = fields.map(([field, tag, nullable = false], i) => Object.freeze({
    name: field, tag, nullable, attnum: name === 'egress_private_transaction_proofs' && i >= 5 ? i + 2 : i + 1,
  }))
  return Object.freeze({ name, keyCount, columns: Object.freeze(columns) })
}

// v0.2 §5.2. The first keyCount columns form the ordered primary key.
export const A6_TABLES = Object.freeze([
  table('egress_management_operations', 1, [
    ['id', 5], ['actorId', 5], ['scope', 11], ['kind', 6], ['normalization', 1], ['parameterHash', 7],
    ['original', 11], ['versionVector', 11], ['destination', 11], ['targetEvidenceId', 5, true],
    ['status', 8], ['reason', 6, true], ['result', 11, true], ['evidenceProgress', 11, true],
    ['createdAt', 9], ['updatedAt', 9], ['initiatorLoginRole', 6], ['commitProofId', 5, true],
  ]),
  table('egress_private_transaction_proofs', 1, [
    ['id', 5], ['backendPid', 1], ['transactionId', 3], ['operationId', 5, true], ['phase', 6],
    ['sessionRole', 6], ['writerRole', 6], ['createdAt', 9], ['projectionVersion', 1],
    ['digestVersion', 1], ['proofSchemaVersion', 1], ['rowIdEncodingVersion', 1], ['fixtureTargets', 11, true],
  ]),
  table('egress_private_write_set_items', 2, [
    ['proofId', 5], ['ordinal', 2], ['tableId', 6], ['action', 6], ['rowId', 6], ['operationId', 5, true],
    ['oldRowExisted', 4], ['beforeImageVersion', 1], ['oldKey', 6, true], ['oldDigest', 10, true],
    ['newKey', 6, true], ['newDigest', 10, true], ['projectionVersion', 1], ['digestVersion', 1],
    ['rowIdEncodingVersion', 1], ['newPayload', 11, true],
  ]),
  table('egress_private_write_set_seals', 1, [
    ['proofId', 5], ['planCount', 2], ['planDigest', 10], ['digestVersion', 1],
    ['sealDigestAlgorithmVersion', 1], ['sealedAt', 9],
  ]),
  table('egress_private_write_consumptions', 2, [
    ['proofId', 5], ['ordinal', 2], ['tableId', 6], ['rowId', 6], ['action', 6], ['operationId', 5, true],
    ['oldDigest', 10, true], ['newDigest', 10, true], ['projectionVersion', 1], ['digestVersion', 1], ['consumedAt', 9],
  ]),
  table('egress_private_write_finalizations', 2, [
    ['proofId', 5], ['ordinal', 2], ['tableId', 6], ['rowId', 6], ['action', 6], ['actualDigest', 10],
    ['rowExists', 4], ['projectionVersion', 1], ['digestVersion', 1], ['finalizedAt', 9],
  ]),
  table('b32_synthetic_protected_rows', 1, [['id', 5], ['payload', 11], ['version', 2]]),
  table('b32_synthetic_protected_rows_alt', 1, [['id', 5], ['payload', 11], ['version', 2]]),
  table('b3_2_version_registry', 2, [['kind', 6], ['version', 1], ['implementation', 6]]),
])

// No assertion values, driver errors or causes may escape the public boundary.
const failures = new WeakMap()
const categories = new Set([
  'E_SCHEMA', 'E_CATALOG', 'E_TAG', 'E_NULL_TAG', 'E_LEN', 'E_TRUNCATED', 'E_TRAILING',
  'E_INT_FORM', 'E_INT_RANGE', 'E_BOOL', 'E_UUID', 'E_UTF8', 'E_ENUM', 'E_BYTEA',
  'E_TIME_FORM', 'E_TIME_RANGE', 'E_JSON_SYNTAX', 'E_JSON_DEPTH', 'E_LIMIT_ROWS', 'E_LIMIT_BYTES',
  'E_ROW_COUNT', 'E_ORDER', 'E_INVARIANT',
  'E_JSON_NUM', 'E_JSON_NUL', 'E_JSON_HIGH_SURROGATE', 'E_JSON_LOW_SURROGATE',
  'E_LIMIT_NODES', 'E_LIMIT_KEYS', 'E_LIMIT_ELEMENTS',
])

export function a6ErrorCode(error) {
  return failures.get(error)
}

export function requireA6(ok, code) {
  if (!ok) {
    const category = categories.has(code) ? code : 'E_SCHEMA'
    const error = new Error(category)
    failures.set(error, category)
    throw error
  }
}

export function checkedA6(run) {
  try {
    return run()
  } catch (error) {
    requireA6(false, a6ErrorCode(error) ?? 'E_SCHEMA')
  }
}

const ranges = [
  null, [-2147483648n, 2147483647n], [-9223372036854775808n, 9223372036854775807n], [0n, 18446744073709551615n],
]
function integer(text, tag) {
  requireA6(/^(?:0|-?[1-9][0-9]*)$/u.test(text), 'E_INT_FORM')
  requireA6(text.length <= 20, 'E_INT_RANGE')
  const [min, max] = ranges[tag]
  const value = BigInt(text)
  requireA6(value >= min && value <= max, 'E_INT_RANGE')
}

function timestamp(text, pg) {
  const pattern = pg
    ? /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?\+00$/u
    : /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)\.(\d{6})Z$/u
  const match = pattern.exec(text)
  requireA6(match, 'E_TIME_FORM')
  const [, year, month, day, hour, minute, second, fraction = ''] = match
  const y = BigInt(year)
  const leap = y % 4n === 0n && (y % 100n !== 0n || y % 400n === 0n)
  const last = month === '02' ? (leap ? '29' : '28') : ['04', '06', '09', '11'].includes(month) ? '30' : '31'
  requireA6(y !== 0n && month >= '01' && month <= '12' && day >= '01' && day <= last
    && hour <= '23' && minute <= '59' && second <= '59', 'E_TIME_RANGE')
  return year + '-' + month + '-' + day + 'T' + hour + ':' + minute + ':' + second + '.' + fraction.padEnd(6, '0') + 'Z'
}

// 5B-3 v0.2 §9.3. Calibrated with the pinned PostgreSQL 16.15 Alpine image
// on Linux amd64 (max_stack_depth=2MB). Depth 16375 produced SQLSTATE 54001.
// Count only array/object containers, including an empty innermost container.
const JSONB_MAX_DEPTH = 16374

// BYTE only: scan tokens without building values, interpreting escapes, or expanding exponents.
function jsonSyntax(text) {
  const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
  const literal = /true|false|null/y
  const escape = /["\\/bfnrt]|u[\da-fA-F]{4}/y
  const stack = []
  let i = 0
  const syntax = ok => requireA6(ok, 'E_JSON_SYNTAX')
  function space() {
    while (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t') i++
  }
  function take(pattern) {
    pattern.lastIndex = i
    syntax(pattern.test(text))
    i = pattern.lastIndex
  }
  function string() {
    syntax(text[i++] === '"')
    while (text[i] !== '"') {
      syntax(text.charCodeAt(i) >= 32)
      if (text[i++] === '\\') take(escape)
    }
    i++
  }
  function key() {
    string()
    space()
    syntax(text[i++] === ':')
    space()
  }
  space()
  for (;;) {
    const c = text[i]
    if (c === '[' || c === '{') {
      requireA6(stack.length < JSONB_MAX_DEPTH, 'E_JSON_DEPTH')
      const end = c === '[' ? ']' : '}'
      i++
      space()
      if (text[i] !== end) {
        stack.push(end)
        if (end === '}') key()
        continue
      }
      i++
    } else if (c === '"') string()
    else if (c === '-' || (c >= '0' && c <= '9')) take(number)
    else take(literal)

    space()
    while (stack.length && text[i] === stack.at(-1)) {
      stack.pop()
      i++
      space()
    }
    if (!stack.length) break
    syntax(text[i++] === ',')
    space()
    if (stack.at(-1) === '}') key()
  }
  syntax(i === text.length)
}

function validate(column, bytes) {
  if (bytes === null) {
    requireA6(column.nullable, 'E_NULL_TAG')
    return
  }
  requireA6(Buffer.isBuffer(bytes), 'E_SCHEMA')
  requireA6(bytes.length <= BYTE_LIMIT, 'E_LIMIT_BYTES')
  const { tag } = column
  if (tag === 10) return
  if (tag === 4) {
    requireA6(bytes.length === 1 && bytes[0] <= 1, 'E_BOOL')
    return
  }
  requireA6(isUtf8(bytes), 'E_UTF8')
  const text = bytes.toString('utf8') // includes a leading U+FEFF
  switch (tag) {
    case 1: case 2: case 3: integer(text, tag); break
    case 5: requireA6(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(text), 'E_UUID'); break
    case 6: break
    case 7: requireA6(/^[0-9a-f]{64}$/u.test(text), 'E_SCHEMA'); break // parameterHash CHECK
    case 8: requireA6(STATES.includes(text), 'E_ENUM'); break
    case 9: timestamp(text, false); break
    case 11: jsonSyntax(text); break
    default: requireA6(false, 'E_TAG')
  }
}

// Called only for columns from A6_TABLES after charging the original text length.
export function fromPgText(column, value) {
  const { name, tag } = column
  let bytes = null
  if (value !== null) {
    requireA6(typeof value === 'string', 'E_SCHEMA')
    requireA6(value.isWellFormed(), 'E_UTF8')
    if (tag === 4) {
      requireA6(value === 't' || value === 'f', 'E_BOOL')
      bytes = Buffer.from([value === 't' ? 1 : 0])
    } else if (tag === 10) {
      requireA6(value.length % 2 === 0 && /^\\x[0-9a-fA-F]*$/u.test(value), 'E_BYTEA')
      bytes = Buffer.from(value.slice(2), 'hex')
    } else {
      bytes = Buffer.from(tag === 9 ? timestamp(value, true) : value, 'utf8')
    }
  }
  validate(column, bytes)
  return { name, tag, bytes }
}

function shape(value, keys) {
  requireA6(value && typeof value === 'object' && Reflect.ownKeys(value).length === keys.length
    && keys.every(k => Object.hasOwn(value, k)), 'E_SCHEMA')
}

export function isA6List(value, length) {
  if (!Array.isArray(value) || value.length !== length || Reflect.ownKeys(value).length !== length + 1) return false
  for (let i = 0; i < length; i++) if (!Object.hasOwn(value, i)) return false
  return true
}

// Typed input and output: [{ name, rows: [[{ name, tag, bytes: Buffer | null }]] }].
// The raw text budget applies before conversion, the BYTE budget to the whole frame.
export function encodeA6Snapshot(tables) {
  return checkedA6(() => {
    requireA6(isA6List(tables, A6_TABLES.length), 'E_SCHEMA')
    const parts = []
    let total = 4 * A6_TABLES.length
    for (const [t, schema] of A6_TABLES.entries()) {
      shape(tables[t], ['name', 'rows'])
      const { name, rows } = tables[t]
      requireA6(name === schema.name && Array.isArray(rows), 'E_SCHEMA')
      requireA6(rows.length <= ROW_LIMIT, 'E_LIMIT_ROWS')
      requireA6(isA6List(rows, rows.length), 'E_SCHEMA')
      const count = Buffer.alloc(4)
      count.writeUInt32BE(rows.length)
      const frames = []
      for (const row of rows) {
        requireA6(isA6List(row, schema.columns.length), 'E_SCHEMA')
        const fields = []
        let size = 0
        for (const [i, column] of schema.columns.entries()) {
          shape(row[i], ['name', 'tag', 'bytes'])
          const { name, tag, bytes } = row[i]
          requireA6(name === column.name, 'E_SCHEMA')
          requireA6(tag === column.tag, 'E_TAG')
          validate(column, bytes)
          const len = bytes === null ? 0 : bytes.length
          size += 6 + len
          requireA6(total + 4 + size <= BYTE_LIMIT, 'E_LIMIT_BYTES')
          const header = Buffer.alloc(6)
          header[0] = tag
          header[1] = bytes === null ? 0 : 1
          header.writeUInt32BE(len, 2)
          fields.push(header)
          if (bytes !== null) fields.push(bytes)
        }
        total += 4 + size
        const prefix = Buffer.alloc(4)
        prefix.writeUInt32BE(size)
        frames.push(Buffer.concat([prefix, ...fields]))
      }
      parts.push(count, ...frames.sort(Buffer.compare))
    }
    return Buffer.concat(parts)
  })
}

export function decodeA6Snapshot(input) {
  return checkedA6(() => {
    requireA6(Buffer.isBuffer(input), 'E_SCHEMA')
    requireA6(input.length <= BYTE_LIMIT, 'E_LIMIT_BYTES')
    let offset = 0
    function u32() {
      requireA6(input.length - offset >= 4, 'E_TRUNCATED')
      const n = input.readUInt32BE(offset)
      offset += 4
      return n
    }
    const tables = A6_TABLES.map(({ name, columns }) => {
      const count = u32()
      requireA6(count <= ROW_LIMIT, 'E_LIMIT_ROWS')
      let previous
      const rows = []
      for (let r = 0; r < count; r++) {
        const start = offset
        const size = u32()
        requireA6(size >= columns.length * 6, 'E_LEN')
        requireA6(size <= input.length - offset, 'E_TRUNCATED')
        const end = offset + size
        const row = columns.map(column => {
          requireA6(end - offset >= 6, 'E_LEN')
          const tag = input[offset++]
          const present = input[offset++]
          requireA6(tag === column.tag, 'E_TAG')
          requireA6(present === 0 || present === 1, 'E_NULL_TAG')
          const len = u32()
          requireA6(len <= end - offset && (present || len === 0), 'E_LEN')
          const bytes = present ? Buffer.from(input.subarray(offset, offset + len)) : null
          offset += len
          validate(column, bytes)
          return { name: column.name, tag, bytes }
        })
        requireA6(offset === end, 'E_LEN')
        const frame = input.subarray(start, end)
        requireA6(!previous || Buffer.compare(previous, frame) <= 0, 'E_ORDER')
        previous = frame
        rows.push(row)
      }
      return { name, rows }
    })
    requireA6(offset === input.length, 'E_TRAILING')
    return tables
  })
}

export function roundTripA6Snapshot(tables) {
  const encoded = encodeA6Snapshot(tables)
  const decoded = decodeA6Snapshot(encoded)
  requireA6(encoded.equals(encodeA6Snapshot(decoded)), 'E_INVARIANT')
  return encoded
}
