// 5B-3 §8. Compare complete A6 snapshots. Reports are private diagnostics.
import { createHash } from 'node:crypto'
import {
  A6_TABLES, BYTE_LIMIT, ROW_LIMIT, checkedA6, decodeA6Snapshot, encodeA6Snapshot, requireA6,
} from './a6-snapshot-codec.mjs'
import { jsonbSemanticKey } from './a6-jsonb-semantic.mjs'

// Only fixed matrix identifiers may reach a report. The cross-instance table
// identifier is the frozen relation name, never an instance OID.
const comparisons = new Set([
  'ROUND_TRIP', 'S_R', 'S_L1', 'S_X1', 'R_L1', 'V0_V',
  'CROSS_O_M', 'CROSS_O_F2', 'CROSS_M_F2',
])

function snapshot(input) {
  return checkedA6(() => {
    // The adapter enforces the raw receive budget. Here the codec enforces
    // the post-conversion budget, field types, row counts and canonical order.
    let bytes
    if (Buffer.isBuffer(input)) {
      requireA6(input.length <= BYTE_LIMIT, 'E_LIMIT_BYTES')
      bytes = Buffer.from(input)
    } else {
      bytes = encodeA6Snapshot(input)
    }
    const tables = decodeA6Snapshot(bytes)
    let offset = 0
    const frames = tables.map(({ rows }) => {
      offset += 4 // validated table row_count
      return rows.map(row => {
        const start = offset
        offset += 4 + bytes.readUInt32BE(start)
        return { row, frame: bytes.subarray(start, offset) }
      })
    })
    requireA6(offset === bytes.length, 'E_INVARIANT')
    return { bytes, frames }
  })
}

// u32be field count, then tag:u8, present:u8, length:u32be, payload for
// each field. Only present JSONB payloads and their lengths are replaced.
function semanticKey({ row, frame }) {
  const count = Buffer.alloc(4)
  count.writeUInt32BE(row.length)
  const parts = [count]
  let offset = 4 // skip the BYTE body_length
  for (const { tag, bytes } of row) {
    const end = offset + 6 + (bytes?.length ?? 0)
    if (tag === 0x0b && bytes !== null) {
      const payload = jsonbSemanticKey(bytes)
      const header = Buffer.alloc(6)
      header[0] = tag
      header[1] = 1
      header.writeUInt32BE(payload.length, 2)
      parts.push(header, payload)
    } else {
      parts.push(frame.subarray(offset, end))
    }
    offset = end
  }
  requireA6(offset === frame.length, 'E_INVARIANT')
  return Buffer.concat(parts)
}

// §8.3 signed net change, derived without extending the §8.4 report schema.
export function netMultiplicity(entry) {
  return checkedA6(() => {
    const { left_multiplicity: left, right_multiplicity: right } = entry
    requireA6([left, right].every(n => Number.isInteger(n) && n >= 0 && n <= ROW_LIMIT), 'E_SCHEMA')
    return right - left
  })
}

function merge(left, right) {
  const differences = []
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    const takeLeft = j === right.length || (i < left.length && Buffer.compare(left[i], right[j]) <= 0)
    const key = takeLeft ? left[i] : right[j]
    const leftStart = i
    const rightStart = j
    while (i < left.length && Buffer.compare(left[i], key) === 0) i++
    while (j < right.length && Buffer.compare(right[j], key) === 0) j++
    const counts = { left_multiplicity: i - leftStart, right_multiplicity: j - rightStart }
    const net = netMultiplicity(counts)
    if (net === 0) continue
    differences.push({
      row_key_sha256: createHash('sha256').update(key).digest('hex'),
      ...counts,
      missing_multiplicity: Math.max(0, -net),
      extra_multiplicity: Math.max(0, net),
    })
  }
  return differences
}

function compareMode(id, mode, left, right, keyOf) {
  return A6_TABLES.map(({ name }, index) => {
    const a = left.frames[index].map(keyOf).sort(Buffer.compare)
    const b = right.frames[index].map(keyOf).sort(Buffer.compare)
    const diff = merge(a, b)
    return {
      comparison_id: id.startsWith('CROSS_') ? [id, name, mode].join('_') : id,
      mode,
      table_index: index,
      table_name: name,
      left_row_count: a.length,
      right_row_count: b.length,
      equal: diff.length === 0,
      diff_entries: diff,
    }
  })
}

// Check each table, including when another table already differs in BYTE.
export function assertModeConsistency(byte, semantic) {
  checkedA6(() => {
    requireA6(byte.mode === 'BYTE' && semantic.mode === 'SEMANTIC'
      && byte.table_index === semantic.table_index && byte.table_name === semantic.table_name
      && byte.left_row_count === semantic.left_row_count && byte.right_row_count === semantic.right_row_count
      && typeof byte.equal === 'boolean' && typeof semantic.equal === 'boolean'
      && (!byte.equal || semantic.equal), 'E_INVARIANT')
  })
}

// Each input is either the adapter's .tables or an encoded v1 Buffer.
// Return both complete report arrays together, or propagate a fixed error.
export function compareA6Snapshots(comparisonId, leftInput, rightInput) {
  requireA6(comparisons.has(comparisonId), 'E_SCHEMA')
  const left = snapshot(leftInput)
  const right = snapshot(rightInput)
  const BYTE = compareMode(comparisonId, 'BYTE', left, right, item => item.frame)
  const SEMANTIC = compareMode(comparisonId, 'SEMANTIC', left, right, semanticKey)
  requireA6(BYTE.every(table => table.equal) === left.bytes.equals(right.bytes), 'E_INVARIANT')
  for (const [index, table] of BYTE.entries()) assertModeConsistency(table, SEMANTIC[index])
  return { BYTE, SEMANTIC }
}
