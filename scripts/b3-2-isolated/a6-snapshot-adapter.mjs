// The caller supplies the observer results and the pinned Reader origins.
import { once } from 'node:events'
import { A6_TABLES, RAW_LIMIT, ROW_LIMIT, STATES, checkedA6, fromPgText, isA6List as list, requireA6 } from './a6-snapshot-codec.mjs'

// Indexed by type_tag. OID, pg_type.typlen, typmod, collation.
const types = [
  null, [23, 4, -1, 0], [20, 8, -1, 0], [5069, 8, -1, 0], [16, 1, -1, 0],
  [2950, 16, -1, 0], [25, -1, -1, 100], [1042, -1, 68, 100], [null, 4, -1, 0],
  [1184, 8, 6, 0], [17, -1, -1, 0], [3802, -1, -1, 0],
]
const catalog = ok => requireA6(ok, 'E_CATALOG')
const oid = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff

// Independent L session. Neither identifiers nor values are interpolated into SQL.
const attributes = `SELECT c.relname, c.reltype, c.relnamespace, a.attrelid, a.attnum, a.attname,
  a.atttypid, a.attnotnull, a.atttypmod, a.attcollation, a.attisdropped, a.attacl::text,
  t.oid, t.typname, t.typnamespace, t.typtype, t.typlen, t.typcategory, t.typcollation,
  format_type(a.atttypid,a.atttypmod) AS formatted,
  array_position(i.indkey::smallint[],a.attnum) AS "primaryPosition"
  FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid
  JOIN pg_type r ON r.oid=c.reltype AND r.typrelid=c.oid AND r.typtype='c'
    AND r.typnamespace=n.oid AND r.typname=c.relname
  JOIN pg_index i ON i.indrelid=c.oid AND i.indisprimary AND i.indisvalid AND i.indisready
  JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0
  LEFT JOIN pg_type t ON t.oid=a.atttypid
  WHERE n.nspname=$1 AND c.relkind='r' AND c.relname IN (
    'egress_management_operations','egress_private_transaction_proofs',
    'egress_private_write_set_items','egress_private_write_set_seals',
    'egress_private_write_consumptions','egress_private_write_finalizations',
    'b32_synthetic_protected_rows','b32_synthetic_protected_rows_alt',
    'b3_2_version_registry','egress_fixed_gate') ORDER BY c.relname,a.attnum`
const labels = `SELECT e.enumtypid,e.enumlabel,e.enumsortorder,t.typtype,n.oid AS namespace
  FROM pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid JOIN pg_enum e ON e.enumtypid=t.oid
  WHERE n.nspname=$1 AND t.typname='ManagementState' ORDER BY e.enumsortorder`
const locale = `SELECT c.oid,c.collname,c.collprovider,c.collcollate,c.collctype,c.colliculocale,
  pg_encoding_to_char(d.encoding) AS encoding,d.datcollate,d.datctype,d.datlocprovider
  FROM pg_collation c CROSS JOIN pg_database d WHERE c.oid=100 AND d.datname=current_database()`
const mirrorRelations = 'SELECT oid,relname,relkind,relowner,relacl FROM pg_class WHERE relnamespace=$1::regnamespace'
const mirrorFunctions = 'SELECT oid,proname FROM pg_proc WHERE pronamespace=$1::regnamespace'
const mirrorTriggers = `SELECT oid,tgfoid,tgrelid,tgname,tgisinternal FROM pg_trigger
  WHERE tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace=$1::regnamespace)`
const temp = 'CREATE TEMP TABLE pg_temp.a6_char_probe (v character(64)) ON COMMIT DROP'
const probe = 'SELECT v,length(v) AS chars,octet_length(v) AS bytes FROM (SELECT ($1::pg_temp.a6_char_probe).v) p'
const probeCount = "SELECT count(*)::int AS n FROM pg_class WHERE relname='a6_char_probe'"
const vectors = ['x'.repeat(64), '界'.repeat(64), 'x ', 'x'.repeat(64) + ' ', 'x'.repeat(65)]
const namespace = s => typeof s === 'string' && /^a6_[0-9a-f]{32}$/u.test(s)
const templates = new Map([
  ...[attributes, labels, mirrorRelations, mirrorFunctions, mirrorTriggers].map(sql => [sql, ['T', namespace]]),
  [locale, ['T']], ['BEGIN READ ONLY', ['I']], ['SHOW transaction_read_only', ['T']],
  ['BEGIN', ['I']], [temp, ['T']], [probeCount, ['T']],
  [probe, ['T', v => vectors.some(s => v === '(' + s + ')')]],
  ['ROLLBACK', ['E']], ['COMMIT', ['T']],
])

export function catalogQuery(text, values, status) {
  const entry = templates.get(text)
  if (!entry || status !== entry[0] || !Array.isArray(values) || values.length !== entry.length - 1) {
    throw new Error('E_TEMPLATE')
  }
  if (entry.length === 1) return { text, values: [] }
  const value = values[0]
  if (!Object.hasOwn(values, 0) || !entry[1](value)) throw new Error('E_TEMPLATE')
  return { text, values: [value] }
}

function channel(client) {
  return async (text, values = []) => {
    const result = await client.query(catalogQuery(text, values, client.getTransactionStatus()))
    catalog(result.command === text.split(' ')[0])
    return result.rows
  }
}

export async function probeBpchar(client) {
  const run = channel(client)
  await run('BEGIN')
  catalog((await run(probeCount))[0].n === 0)
  await run(temp)
  catalog((await run(probeCount))[0].n === 1)
  // Composite input applies bpcharin with the real typmod without INSERT or an
  // explicit cast that would silently truncate a 65th non-space character.
  for (const value of vectors.slice(0, -1)) {
    const rows = await run(probe, ['(' + value + ')'])
    const expected = value.slice(0, 64).padEnd(64)
    catalog(rows.length === 1 && rows[0].v === expected && rows[0].chars === expected.trimEnd().length
      && rows[0].bytes === Buffer.byteLength(expected))
  }
  await run('COMMIT')
  await run('BEGIN')
  catalog((await run(probeCount))[0].n === 0)
  await run(temp)
  try {
    await run(probe, ['(' + vectors.at(-1) + ')'])
    catalog(false)
  } catch (error) {
    catalog(error.code === '22001')
    if (client.getTransactionStatus() === 'T') {
      await once(client.connection, 'readyForQuery', { signal: AbortSignal.timeout(5000) })
    }
    catalog(client.getTransactionStatus() === 'E')
    await run('ROLLBACK')
    catalog(client.getTransactionStatus() === 'I')
  }
}

const typeNames = [null, 'int4', 'int8', 'xid8', 'bool', 'uuid', 'text', 'bpchar',
  'ManagementState', 'timestamptz', 'bytea', 'jsonb']
const categories = [null, 'N', 'N', 'U', 'B', 'U', 'S', 'S', 'E', 'D', 'U', 'U']

export async function readCatalog(client, schema, mirror) {
  const run = channel(client)
  await run('BEGIN READ ONLY')
  catalog((await run('SHOW transaction_read_only'))[0].transaction_read_only === 'on')
  // Independent check after COMMIT and close of the dedicated probe session.
  catalog((await run(probeCount))[0].n === 0)
  const rows = await run(attributes, [schema])
  const enums = await run(labels, [schema])
  const db = await run(locale)
  catalog(db.length === 1 && db[0].collname === 'default' && db[0].collprovider === 'd'
    && db[0].encoding === 'UTF8' && db[0].datcollate === 'C' && db[0].datctype === 'C' && db[0].datlocprovider === 'c')
  catalog(rows.length === 85 && enums.length === STATES.length)
  const { namespace, enumtypid } = enums[0]
  catalog(enums.every((e, i) => e.namespace === namespace && e.enumtypid === enumtypid
    && e.typtype === 'e' && e.enumlabel === STATES[i] && e.enumsortorder === i + 1))
  const state = { name: 'ManagementState', schema, oid: enumtypid, typtype: 'e', labels: enums.map(e => e.enumlabel) }
  const formats = [null, 'integer', 'bigint', 'xid8', 'boolean', 'uuid', 'text', 'character(64)',
    schema + '."ManagementState"', 'timestamp(6) with time zone', 'bytea', 'jsonb']
  const relations = A6_TABLES.map(({ name, columns }) => {
    const attrs = rows.filter(a => a.relname === name)
    catalog(attrs.length === columns.at(-1).attnum)
    const { attrelid, reltype } = attrs[0]
    catalog(attrs.every(a => a.reltype === reltype && a.relnamespace === namespace && a.attrelid === attrelid))
    for (const { tag, attnum } of columns) {
      const a = attrs[attnum - 1]
      catalog(a.oid === a.atttypid && a.typname === typeNames[tag] && a.typcategory === categories[tag]
        && a.typnamespace === (tag === 8 ? namespace : 11) && a.typtype === (tag === 8 ? 'e' : 'b')
        && a.typcollation === a.attcollation && !a.attisdropped && a.formatted === formats[tag])
    }
    return { table: name, relationOid: attrelid, rowTypeOid: reltype, attributes: attrs }
  })
  const gate = rows.filter(a => a.relname === 'egress_fixed_gate')
  catalog(gate.length === 1 && gate[0].attname === 'id' && gate[0].attnum === 1 && gate[0].atttypid === 23)
  const before = mirror ? { namespace: [{ oid: namespace }], relations: await run(mirrorRelations, [schema]),
    functions: await run(mirrorFunctions, [schema]), triggers: await run(mirrorTriggers, [schema]) } : null
  await run('COMMIT')
  return { schema, state, relations, enums, db, gateOid: gate[0].attrelid, before }
}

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
    if (Object.hasOwn(a, 'formatted')) catalog(row[6] === a.formatted && row[7] === a.attacl)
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
