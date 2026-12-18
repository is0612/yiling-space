// Local adapter only. The caller supplies the two independent catalog reads
// and the previously pinned Reader origins, never inferred from this result.
import { A6_TABLES, RAW_LIMIT, ROW_LIMIT, STATES, checkedA6, fromPgText, isA6List as list, requireA6 } from './a6-snapshot-codec.mjs'

// Indexed by type_tag. OID, pg_type.typlen, typmod, collation.
const types = [
  null, [23, 4, -1, 0], [20, 8, -1, 0], [5069, 8, -1, 0], [16, 1, -1, 0],
  [2950, 16, -1, 0], [25, -1, -1, 100], [1042, -1, 68, 100], [null, 4, -1, 0],
  [1184, 8, 6, 0], [17, -1, -1, 0], [3802, -1, -1, 0],
]
const catalog = ok => requireA6(ok, 'E_CATALOG')
const oid = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff

function description(field, expected) {
  catalog(field && Reflect.ownKeys(field).length === 7)
  const copy = {}
  for (const key of Object.keys(expected)) {
    catalog(Object.hasOwn(field, key))
    copy[key] = field[key]
    catalog(copy[key] === expected[key])
  }
  return copy
}

function checkEnum(schema, state) {
  catalog(state && state.schema === schema && state.name === 'ManagementState' && state.typtype === 'e')
  catalog(oid(state.oid) && !types.some(type => type?.[0] === state.oid))
  catalog(list(state.labels, STATES.length))
  for (const [i, label] of STATES.entries()) catalog(state.labels[i] === label)
}

// independent.attributes includes the dropped column. observed is the 5B-2
// directory entry with unparsed meta and directory.attributes.<table> rows.
function bindTable(schema, state, table, independent, observed, origins) {
  const { name, columns, keyCount } = table
  catalog(independent?.table === name && observed?.table === name)
  const { relationOid, rowTypeOid, attributes } = independent
  const { meta } = observed
  catalog(oid(relationOid) && oid(rowTypeOid) && list(meta, 20))
  catalog(observed.relationOid === String(relationOid) && observed.fromOid === observed.relationOid
    && observed.rowTypeOid === String(rowTypeOid) && meta[13] === observed.relationOid
    && meta[7] === 't' && meta[11] === observed.rowTypeOid && meta[12] === observed.rowTypeOid)
  const keys = columns.slice(0, keyCount).map(col => 'p."' + col.name + '"').join(', ')
  catalog(meta[10] === 'SELECT p.* FROM ' + schema + '.' + name + ' AS p ORDER BY ' + keys)
  catalog(list(observed.attributes, columns.length))
  catalog(list(attributes, columns.at(-1).attnum))
  if (attributes.length !== columns.length) {
    const dropped = attributes[5]
    catalog(dropped?.attisdropped === true && dropped.attnum === 6 && dropped.attrelid === relationOid)
  }
  if (origins !== null) catalog(list(origins, columns.length))
  return columns.map(({ name, tag, attnum, nullable }, i) => {
    const a = attributes[attnum - 1]
    const row = observed.attributes[i]
    const [builtin, size, mod, collation] = types[tag]
    const type = builtin ?? state.oid
    catalog(a?.attrelid === relationOid && a.attisdropped === false && a.attname === name
      && a.attnum === attnum && a.atttypid === type && a.typlen === size && a.attnotnull === !nullable
      && a.atttypmod === mod && a.attcollation === collation)
    // Keep the original array_position on indkey (its lower bound is not rebased).
    const pk = a.primaryPosition
    catalog(i < keyCount ? Number.isInteger(pk) && pk >= 0 && (i === 0 || pk === attributes[0].primaryPosition + i) : pk === null)
    catalog(list(row, 10) && row[0] === name && row[1] === String(type) && row[2] === String(attnum)
      && row[3] === (nullable ? 'f' : 't') && row[4] === String(mod) && row[5] === String(collation)
      && row[8] === (pk === null ? null : String(pk)) && row[9] === 'f')
    const origin = origins === null ? { tableID: relationOid, columnID: attnum } : origins[i]
    catalog(origin && ((origin.tableID === relationOid && origin.columnID === attnum)
      || (origins !== null && origin.tableID === 0 && origin.columnID === 0)))
    return { name, tableID: origin.tableID, columnID: origin.columnID, dataTypeID: type,
      dataTypeSize: size, dataTypeModifier: mod, format: 'text' }
  })
}

function receive(result, expected, budget) {
  requireA6(result && !result.error && Array.isArray(result.rows), 'E_SCHEMA')
  const { fields, rows, tag } = result
  catalog(list(fields, expected.length))
  const full = expected.map((field, i) => description(fields[i], field))
  requireA6(rows.length <= ROW_LIMIT, 'E_LIMIT_ROWS')
  requireA6(tag === 'SELECT ' + rows.length, 'E_ROW_COUNT')
  requireA6(list(rows, rows.length), 'E_SCHEMA')
  const lengths = []
  const copy = Array.from(rows, row => {
    requireA6(list(row, expected.length), 'E_SCHEMA')
    const values = Array.from(row)
    lengths.push(values.map(value => {
      requireA6(value === null || typeof value === 'string', 'E_SCHEMA')
      const length = value === null ? -1 : Buffer.byteLength(value)
      budget.bytes += 4 + Math.max(0, length)
      requireA6(budget.bytes <= RAW_LIMIT, 'E_LIMIT_BYTES')
      return length
    }))
    return values
  })
  return { fields: full, rows: copy, lengths, tag }
}

function receiveGate(result, gateOid, budget) {
  catalog(oid(gateOid))
  const raw = receive(result, [{ name: 'id', tableID: gateOid, columnID: 1, dataTypeID: 23,
    dataTypeSize: 4, dataTypeModifier: -1, format: 'text' }], budget)
  requireA6(raw.rows.length === 1 && raw.rows[0][0] === '1', 'E_SCHEMA')
  return raw
}

// results: nine { table, result } entries in frozen Reader order. For V0,
// pass { mode: 'V0', gate } with the separate fixed-gate result.
// Only tables go to the codec. raw and gate are private in-memory evidence.
export function adaptA6Snapshot(results, manifest, options = { mode: 'READER' }) {
  return checkedA6(() => {
    const { mode, gate } = options
    const direct = mode === 'V0'
    requireA6(direct ? !!gate : mode === 'READER' && gate === undefined, 'E_SCHEMA')
    requireA6(list(results, A6_TABLES.length), 'E_SCHEMA')
    catalog(manifest && typeof manifest.schema === 'string' && /^a6_[0-9a-f]{32}$/u.test(manifest.schema))
    const { schema, state, relations, directory, readerOrigins, gateOid } = manifest
    checkEnum(schema, state)
    catalog(list(relations, A6_TABLES.length) && list(directory, A6_TABLES.length))
    if (!direct) catalog(list(readerOrigins, A6_TABLES.length))
    const budget = { bytes: 0 }
    const raw = []
    const relationIds = new Set()
    const rowTypes = new Set([state.oid])
    const tables = A6_TABLES.map((table, t) => {
      requireA6(results[t]?.table === table.name, 'E_SCHEMA')
      const origins = direct ? null : readerOrigins[t]
      if (!direct) catalog(Array.isArray(origins))
      const expected = bindTable(schema, state, table, relations[t], directory[t], origins)
      const { relationOid, rowTypeOid } = relations[t]
      catalog(!relationIds.has(relationOid) && !rowTypes.has(rowTypeOid))
      relationIds.add(relationOid)
      rowTypes.add(rowTypeOid)
      const data = receive(results[t].result, expected, budget)
      raw.push(data)
      const rows = data.rows.map(row => table.columns.map((column, i) => fromPgText(column, row[i])))
      return { name: table.name, rows }
    })
    if (direct) catalog(!relationIds.has(gateOid))
    const control = direct ? receiveGate(gate, gateOid, budget) : null
    return { tables, raw, gate: control, receivedBytes: budget.bytes }
  })
}
