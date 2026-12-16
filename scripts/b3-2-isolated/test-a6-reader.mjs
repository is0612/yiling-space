// 5B-2 only. The runner owns provisioning, the source schema and container disposal.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { observe } from './a6-observer.mjs'

const relations = [
  ['egress_management_operations', ['id'], [2950, 2950, 3802, 25, 23, 1042, 3802, 3802, 3802, 2950, 'enum', 25, 3802, 3802, 1184, 1184, 25, 2950]],
  ['egress_private_transaction_proofs', ['id'], [2950, 23, 5069, 2950, 25, 25, 25, 1184, 23, 23, 23, 23, 3802]],
  ['egress_private_write_set_items', ['proofId', 'ordinal'], [2950, 20, 25, 25, 25, 2950, 16, 23, 25, 17, 25, 17, 23, 23, 23, 3802]],
  ['egress_private_write_set_seals', ['proofId'], [2950, 20, 17, 23, 23, 1184]],
  ['egress_private_write_consumptions', ['proofId', 'ordinal'], [2950, 20, 25, 25, 25, 2950, 17, 17, 23, 23, 1184]],
  ['egress_private_write_finalizations', ['proofId', 'ordinal'], [2950, 20, 25, 25, 25, 17, 16, 23, 23, 1184]],
  ['b32_synthetic_protected_rows', ['id'], [2950, 3802, 20]],
  ['b32_synthetic_protected_rows_alt', ['id'], [2950, 3802, 20]],
  ['b3_2_version_registry', ['kind', 'version'], [25, 23, 25]],
]
const registry = [
  ['before_image', '1', 'b3-2-before-image-v1'], ['digest', '1', 'pg-core-sha256+utf8-text-v1'],
  ['projection', '1', 'b3-2-row-projection-v1'], ['proof_schema', '1', 'b3-2-proof-schema-v1'],
  ['row_id_encoding', '1', 'v1:uuid:canonical-lowercase'], ['seal_digest_algorithm', '1', 'pg-core-sha256+utf8-text-v1'],
]
const settings = { client_min_messages: 'notice', TimeZone: 'UTC', DateStyle: 'ISO, YMD', bytea_output: 'hex', client_encoding: 'UTF8' }
const select = /^SELECT (0|[1-9][0-9]*)$/
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const sha = text => createHash('sha256').update(text).digest('hex')
const one = rows => { assert.equal(rows.length, 1); return rows[0] }
const scalar = rows => one(one(rows))
const tf = value => value ? 't' : 'f'
const sqlIdentity = 'SELECT session_user, current_user, pg_catalog.pg_backend_pid()'
const sqlBoundary = `${sqlIdentity}, pg_catalog.pg_current_xact_id_if_assigned(), pg_catalog.transaction_timestamp(), pg_catalog.current_setting('transaction_isolation')`

// Run on the runner's independent L connection only after a confirmed close.
// Object ownership permits regranting ordinary rights. Test ordinary ACLs and
// effective rights separately, including when a function owner has no EXECUTE.
export async function finalizeMirror(c, source, manifest) {
  const { schema, readerSchema, roles: { T, W, L, O, M }, gate, helper } = source
  assert.equal(source.scenario, 'F2')
  const { before } = manifest
  const audit = manifest.mirrorCleanup = {}
  const roles = [T, W, L, O, M, 'b3_2_web', 'b3_2_worker', 'b3_2_adapter', 'b3_2_verifier', 'b3_2_fake_gateway'].sort()
  const tableNames = [...relations.map(([name]) => name), 'egress_fixed_gate'].sort()
  const tableRights = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
  const columnRights = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']
  const allRoles = `CROSS JOIN pg_roles r WHERE NOT r.rolsuper AND r.rolname !~ '^pg_'`
  const rows = async (text, values = [schema]) => (await c.query({ text, values, rowMode: 'array' })).rows
  const acl = `a.grantor::regrole::text,a.grantee::regrole::text,a.privilege_type,a.is_grantable`
  const tableFrom = `FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace`
  const targets = `n.nspname=$1 AND t.relkind='r'`
  const functionFrom = `FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace`
  const sorted = rows => rows.map(row => JSON.stringify(row)).sort()
  const same = (actual, expected) => assert.deepEqual(sorted(actual), sorted(expected))
  async function check(phase, gatePresent, helperPresent) {
    const log = audit[phase] = {}
    log.identity = await rows('SELECT session_user,current_user,to_regnamespace($1)', [readerSchema])
    assert.deepEqual(log.identity, [[L, L, null]])
    log.roles = await rows(`SELECT rolname,oid FROM pg_roles WHERE NOT rolsuper AND rolname !~ '^pg_' ORDER BY rolname`, [])
    assert.deepEqual(log.roles.map(([name]) => name).sort(), roles)
    const owner = log.roles.find(([name]) => name === T)[1]
    log.namespace = await rows('SELECT oid,nspowner,nspacl FROM pg_namespace WHERE nspname=$1')
    assert.deepEqual(one(log.namespace).slice(0, 2), [one(before.namespace).oid, owner])
    log.schemaAcl = await rows(`SELECT ${acl} FROM pg_namespace n CROSS JOIN LATERAL
      aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname=$1`)
    const grants = [[T, T, 'CREATE', false], [T, T, 'USAGE', false]]
    if (gatePresent) grants.push([T, W, 'USAGE', false])
    same(log.schemaAcl, grants)
    log.schemaAccess = await rows(`SELECT r.rolname,has_schema_privilege(r.oid,n.oid,'USAGE'),
      has_schema_privilege(r.oid,n.oid,'CREATE') FROM pg_namespace n ${allRoles} AND n.nspname=$1`)
    same(log.schemaAccess, roles.map(role => [role, role === T || (gatePresent && role === W), role === T]))

    const names = helperPresent ? [helper, 'build_ordinary_gate_fixture', 'append_extra_plan'] : []
    if (gatePresent) names.push(gate)
    log.functions = await rows(`SELECT p.proname,p.oid,p.proowner::regrole::text,p.proacl ${functionFrom} WHERE n.nspname=$1`)
    same(log.functions.map(row => row.slice(0, 3)), names.map(name => [name,
      one(before.functions.filter(f => f.proname === name)).oid, name === gate ? W : T]))
    log.functionAcl = await rows(`SELECT p.oid,${acl} ${functionFrom} CROSS JOIN LATERAL
      aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname=$1`)
    assert.deepEqual(log.functionAcl, [])
    log.functionAccess = await rows(`SELECT p.proname,r.rolname,has_function_privilege(r.oid,p.oid,'EXECUTE')
      ${functionFrom} ${allRoles} AND n.nspname=$1`)
    same(log.functionAccess, names.flatMap(name => roles.map(role => [name, role, false])))
    log.triggers = await rows(`SELECT g.oid,g.tgfoid,g.tgrelid,g.tgname,g.tgisinternal ${tableFrom}
      JOIN pg_trigger g ON g.tgrelid=t.oid WHERE n.nspname=$1`)
    same(log.triggers, before.triggers.filter(g => g.tgisinternal || gatePresent)
      .map(g => [g.oid, g.tgfoid, g.tgrelid, g.tgname, g.tgisinternal]))

    log.relations = await rows(`SELECT t.oid,t.relname,t.relkind,t.relowner,t.relacl ${tableFrom} WHERE n.nspname=$1`)
    same(log.relations, before.relations.map(t => [t.oid, t.relname, t.relkind, owner, t.relacl]))
    log.tableAcl = await rows(`SELECT t.relname,${acl} ${tableFrom} CROSS JOIN LATERAL
      aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a WHERE ${targets}`)
    same(log.tableAcl, tableNames.flatMap(name => tableRights.map(p => [name, T, T, p, false])))
    log.tableAccess = await rows(`SELECT t.relname,r.rolname,${tableRights.map(p =>
      `has_table_privilege(r.oid,t.oid,'${p}')`).join(',')} ${tableFrom} ${allRoles} AND ${targets}`)
    same(log.tableAccess, tableNames.flatMap(name => roles.map(role => [name, role, ...tableRights.map(() => role === T)])))
    const attr = `${tableFrom} JOIN pg_attribute col ON col.attrelid=t.oid`
    log.columnAcl = await rows(`SELECT t.relname,col.attname,${acl} ${attr} CROSS JOIN LATERAL aclexplode(col.attacl) a WHERE n.nspname=$1`)
    assert.deepEqual(log.columnAcl, [])
    log.columnAccess = await rows(`SELECT t.relname,col.attname,r.rolname,${columnRights.map(p =>
      `has_column_privilege(r.oid,t.oid,col.attnum,'${p}')`).join(',')} ${attr} ${allRoles}
      AND ${targets} AND col.attnum>0 AND NOT col.attisdropped`)
    same(log.columnAccess, tableNames.flatMap(name => (name === 'egress_fixed_gate' ? ['id'] : source.columns[name])
      .flatMap(column => roles.map(role => [name, column, role, ...columnRights.map(() => role === T)]))))
  }
  await c.query('BEGIN')
  await c.query(source.revokeMirror)
  await check('revoked', true, true)
  await c.query(source.dropMirrorGate)
  await check('usageRevoked', false, true)
  await c.query(source.dropMirrorFunctions)
  assert.equal((await c.query('COMMIT')).command, 'COMMIT')
  await check('committed', false, false)
}

function readerTemplates({ schema, readerSchema, columns }) {
  return relations.map(([table, keys, types]) => {
    const relation = `${schema}.${table}`
    const name = `read_${table}`
    const signature = `${readerSchema}.${name}()`
    const order = keys.map(key => `p."${key}"`).join(', ')
    const body = `SELECT p.* FROM ${relation} AS p ORDER BY ${order}`
    const create = `CREATE FUNCTION ${signature} RETURNS SETOF ${relation} LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$${body}$reader$`
    assert.equal(columns[table].length, types.length)
    return { table, keys, types, relation, name, signature, body, create, columns: columns[table] }
  })
}

// Keep the raw protocol values unchanged. Length -1 is the SQL NULL tag.
function receive(result, expected, budget) {
  const { fields, rows, tag } = result
  assert.equal(tag, `SELECT ${rows.length}`)
  assert.ok(rows.length <= 64)
  assert.deepEqual(fields.map(f => [f.name, String(f.dataTypeID), f.format]), expected)
  const lengths = rows.map(row => {
    assert.equal(row.length, expected.length)
    return row.map(value => {
      assert.ok(value === null || typeof value === 'string')
      const length = value === null ? -1 : Buffer.byteLength(value)
      budget.bytes += 4 + Math.max(length, 0)
      assert.ok(budget.bytes <= 1024 * 1024)
      return length
    })
  })
  return { fields: expected, rows, lengths, tag }
}

// Development controls for the raw receiver. Only observed server rows count as Reader evidence.
export function checkRawReceiver() {
  const field = { name: 'value', dataTypeID: 3802, format: 'text' }
  const expected = [['value', '3802', 'text']]
  const good = { fields: [field], rows: [[null], ['null'], ['"忆"']], tag: 'SELECT 3' }
  const take = patch => receive({ ...good, ...patch }, expected, { bytes: 0 })
  assert.deepEqual(take({}).lengths, [[-1], [4], [5]])
  for (const patch of [
    { fields: [{ ...field, dataTypeID: 0 }] }, { fields: [{ ...field, format: 'binary' }] },
    { fields: [{ ...field, name: 'other' }] }, { fields: [field, field] }, { tag: 'SELECT 2' },
    { rows: [[null], [null], []] }, { rows: [[null], [null], ['null', null]] }, { rows: [[null], [null], [0]] },
    { tag: 'SELECT 65', rows: Array.from({ length: 65 }, () => [null]) },
    { tag: 'SELECT 1', rows: [['x'.repeat(1024 * 1024)]] },
  ]) assert.throws(() => take(patch), assert.AssertionError)
}

function checkChain(s, proof, time) {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const key = `v1:uuid:${id}`
  const table = 'synthetic_protected_rows'
  const digest = `\\x${sha(`{"rowId": "${key}", "payload": {}, "tableId": "${table}"}`)}`
  assert.deepEqual(one(s[2].rows), [proof, '1', table, 'INSERT', key, null, 'f', '1', null, null, key, digest, '1', '1', '1', '{}'])
  const seal = one(s[3].rows)
  assert.match(seal[2], /^\\x[0-9a-f]{64}$/)
  assert.deepEqual(seal, [proof, '1', seal[2], '1', '1', time])
  assert.deepEqual(one(s[4].rows), [proof, '1', table, key, 'INSERT', null, null, digest, '1', '1', time])
  assert.deepEqual(one(s[5].rows), [proof, '1', table, key, 'INSERT', digest, 't', '1', '1', time])
  assert.deepEqual(one(s[6].rows), [id, '{}', '1'])
  assert.deepEqual(s[7].rows, [])
}

export async function testA6Reader({ scenario, config, manifest, source }) {
  checkRawReceiver()
  assert.ok(['O', 'M', 'F2'].includes(scenario))
  const { schema, readerSchema, roles: { L, T, W, O, M } } = source
  for (const token of [schema, readerSchema, L, T, W, O, M]) assert.match(token, /^[a-z][a-z0-9_]{0,62}$/)
  assert.notEqual(schema, readerSchema)
  assert.ok(![schema, readerSchema].includes('public'))
  const mirror = scenario === 'F2'
  const login = scenario === 'M' ? M : O
  const readers = readerTemplates(source)
  const signatures = readers.map(r => r.signature)
  const constructors = mirror ? [`${schema}.build_ordinary_gate_fixture()`, `${schema}.append_extra_plan()`] : []
  // R2 §4.19.4. Explicit direct EXECUTE grants, including the two legacy owner grants.
  const formalGrants = [
    ...['b32_guard_foundation', 'b32_reject_mutation'].map(name => [name, T, T]),
    ...['proof_head', 'prepare', 'seal', 'execute'].map(part => [`b3_2_ordinary_${part}_fixture`, W, O]),
    ...['fixture_seed', 'frozen_fixture_seed', 'fixture_immutable_probe', 'fixture_identity_probe'].map(part => [`b3_2_operation_${part}`, T, M]),
    ['b3_2_managec_proof_head_fixture', W, M],
    ...['commit', 'negative', 'terminal'].map(part => [`b3_2_operation_fixture_${part}_probe`, W, M]),
  ]
  const evidence = manifest.reader = { connections: [], snapshots: {}, permissions: {}, directory: [], refusals: [] }
  const open = new Set()
  const generations = new Set()
  async function connect(role, purpose) {
    const log = { role, purpose, cycles: [], settings: {} }
    evidence.connections.push(log)
    const c = await observe({ ...config(role), schema, readerSchema, scenario, purpose }, log.cycles)
    open.add(c)
    assert.ok(!generations.has(c.generation))
    generations.add(c.generation)
    Object.assign(log, { pid: c.pid, generation: c.generation })
    const run = (text, tag, status = 'I', options = {}) => c.run(text, { tag, status, xid: log.xid, ...options })
    const query = async (text, status = 'I', tag = select, options) => (await run(text, tag, status, options)).rows
    assert.deepEqual(one(await query(sqlIdentity, 'I', 'SELECT 1')), [role, role, String(c.pid)])
    for (const [key, value] of Object.entries(settings)) {
      await run(`SET ${key} = '${value}'`, 'SET', 'I', { parameters: { [key]: value } })
    }
    for (const [key, value] of Object.entries(settings)) {
      log.settings[key] = scalar(await query(`SELECT pg_catalog.current_setting('${key}')`, 'I', 'SELECT 1'))
      assert.equal(log.settings[key], value)
    }
    async function close() {
      await c.close()
      open.delete(c)
      log.closed = true
    }
    async function boundary() {
      const row = one(await query(sqlBoundary, 'T', 'SELECT 1'))
      log.time ??= row[4]
      assert.ok(log.time)
      assert.deepEqual(row, [role, role, String(c.pid), log.xid, log.time, 'read committed'])
    }
    async function begin() {
      await run('BEGIN', 'BEGIN', 'T')
      log.xid = scalar(await query('SELECT pg_catalog.pg_current_xact_id()', 'T', 'SELECT 1'))
      assert.match(log.xid, /^[1-9][0-9]*$/)
      await boundary()
    }
    async function call(sql, values = [], notices = []) {
      await boundary()
      const result = scalar(await query(sql, 'T', 'SELECT 1', { values, notices }))
      await boundary()
      return result
    }
    return { run, query, begin, boundary, call, close, log }
  }

  async function deploy(commands) {
    const c = await connect(L, 'deploy')
    await c.run('BEGIN', 'BEGIN', 'T')
    await c.run(`SET LOCAL ROLE ${T}`, 'SET', 'T')
    for (const [sql, tag] of commands) await c.run(sql, tag, 'T')
    await c.run('COMMIT', 'COMMIT')
    await c.close()
  }

  async function permissions(phase, readerExecute, constructorExecute, readerUsage = true, mirrorUsage = true) {
    const c = await connect(L, `acl-${phase}`)
    const { query } = c
    const log = evidence.permissions[phase] = {}
    const roles = log.roles = await query(`SELECT rolname,oid,rolcanlogin,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,
      pg_has_role(oid,'${T}','SET'),pg_has_role(oid,'${W}','SET') FROM pg_roles WHERE rolname !~ '^pg_' AND NOT rolsuper ORDER BY rolname`)
    for (const role of [L, T, W, O, M, 'b3_2_web', 'b3_2_worker', 'b3_2_adapter', 'b3_2_verifier', 'b3_2_fake_gateway']) {
      assert.ok(roles.some(r => r[0] === role))
    }
    for (const [name, , canLogin, , , createRole, createDb, repl, bypass, setT, setW] of roles) {
      assert.deepEqual([createRole, createDb, repl, bypass, setT, setW], ['f', 'f', 'f', 'f', tf([T, L].includes(name)), tf([W, T, L].includes(name))])
      if ([L, T, W, M, O].includes(name)) assert.equal(canLogin, tf(![T, W].includes(name)))
    }
    const members = log.members = await query(`SELECT m.member::regrole,m.roleid::regrole,m.grantor::regrole,m.admin_option,m.inherit_option,m.set_option
      FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname !~ '^pg_' AND NOT r.rolsuper ORDER BY 1::text`)
    assert.deepEqual(members.map(([a, b, , ...opts]) => [a, b, ...opts]).sort(), [[L, T, 'f', 'f', 't'], [T, W, 'f', 'f', 't']].sort())
    const space = `n.nspname IN ('${readerSchema}','${schema}')`
    const roleFilter = `r.rolname !~ '^pg_' AND NOT r.rolsuper`
    const schemaAcl = log.schemaAcl = await query(`SELECT n.nspname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
      FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) x WHERE ${space}`)
    const expectedSchemas = [[readerSchema, T, T, 'CREATE', 'f'], [readerSchema, T, T, 'USAGE', 'f']]
    if (readerUsage) expectedSchemas.push([readerSchema, T, login, 'USAGE', 'f'])
    expectedSchemas.push([schema, T, T, 'CREATE', 'f'], [schema, T, T, 'USAGE', 'f'], [schema, T, W, 'USAGE', 'f'])
    if (!mirror || mirrorUsage) expectedSchemas.push([schema, T, O, 'USAGE', 'f'])
    if (!mirror) for (const role of [L, M]) expectedSchemas.push([schema, T, role, 'USAGE', 'f'])
    assert.deepEqual(schemaAcl.sort(), expectedSchemas.sort())
    const schemaAccess = log.schemaAccess = await query(`SELECT n.nspname,r.rolname,has_schema_privilege(r.oid,n.oid,'USAGE'),has_schema_privilege(r.oid,n.oid,'CREATE')
      FROM pg_namespace n CROSS JOIN pg_roles r WHERE ${space} AND ${roleFilter}`)
    for (const [ns, role, usage, create] of schemaAccess) {
      assert.deepEqual([usage, create], ['USAGE', 'CREATE'].map(p => tf(expectedSchemas.some(row => row[0] === ns && row[2] === role && row[3] === p))))
    }
    const fnAcl = log.functionAcl = await query(`SELECT n.nspname,p.proname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
      FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE ${space}`)
    const expected = []
    if (readerExecute) for (const r of readers) expected.push([readerSchema, r.name, T, login, 'EXECUTE', 'f'])
    expected.push([schema, 'b3_2_ordinary_scope_helper', T, W, 'EXECUTE', 'f'])
    if (constructorExecute) for (const name of ['build_ordinary_gate_fixture', 'append_extra_plan']) expected.push([schema, name, T, O, 'EXECUTE', 'f'])
    if (!mirror) for (const [name, owner, role] of formalGrants) expected.push([schema, name, owner, role, 'EXECUTE', 'f'])
    assert.deepEqual(fnAcl.sort(), expected.sort())
    const fnAccess = log.functionAccess = await query(`SELECT n.nspname,p.proname,r.rolname,has_function_privilege(r.oid,p.oid,'EXECUTE')
      FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid CROSS JOIN pg_roles r WHERE ${space} AND ${roleFilter}`)
    assert.equal(fnAccess.length, roles.length * (mirror ? 13 : 33))
    for (const [ns, name, role, access] of fnAccess) {
      assert.equal(access, tf(expected.some(row => row[0] === ns && row[1] === name && row[3] === role)))
    }
    const names = [...readers.map(r => r.table), 'egress_fixed_gate']
    const targets = `cl.relnamespace='${schema}'::regnamespace AND cl.relkind='r' AND cl.relname IN ('${names.join("','")}')`
    const tablePrivileges = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
    const tableGrants = log.tableAcl = await query(`SELECT cl.relname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
      FROM pg_class cl CROSS JOIN LATERAL aclexplode(coalesce(cl.relacl,acldefault('r',cl.relowner))) x WHERE ${targets}`)
    const expectedTables = names.flatMap(name => tablePrivileges.map(privilege => [name, T, T, privilege, 'f']))
    if (!mirror) {
      for (const i of [0, 1, 9]) expectedTables.push([names[i], T, L, 'SELECT', 'f'])
      for (const i of [6, 7]) expectedTables.push([names[i], T, W, 'DELETE', 'f'])
    }
    assert.deepEqual(tableGrants.sort(), expectedTables.sort())
    const tables = log.tableAccess = await query(`SELECT cl.relname,r.rolname,has_table_privilege(r.oid,cl.oid,'SELECT'),
      has_table_privilege(r.oid,cl.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') FROM pg_class cl CROSS JOIN pg_roles r WHERE ${targets} AND ${roleFilter}`)
    assert.equal(tables.length, roles.length * names.length)
    for (const [name, role, read, write] of tables) {
      const rights = expectedTables.filter(row => row[0] === name && row[2] === role).map(row => row[3])
      assert.deepEqual([read, write], [tf(rights.includes('SELECT')), tf(rights.some(p => p !== 'SELECT'))])
    }
    const columnPrivileges = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']
    const expectedColumns = Object.entries(source.wSelect).flatMap(([table, columns]) => columns.map(name => [table, name, T, W, 'SELECT', 'f']))
    if (!mirror) {
      for (const i of [1, 2, 3, 4, 5, 6, 7]) {
        const insert = i === 1 ? ['id', 'operationId', 'phase', 'fixtureTargets'] : readers[i].columns
        for (const col of insert) expectedColumns.push([names[i], col, T, W, 'INSERT', 'f'])
      }
      for (const i of [0, 6, 7]) for (const col of i === 0 ? ['status', 'commitProofId'] : ['payload', 'version']) {
        expectedColumns.push([names[i], col, T, W, 'UPDATE', 'f'])
      }
    }
    const cols = log.columnAccess = await query(`SELECT cl.relname,a.attname,r.rolname,has_column_privilege(r.oid,cl.oid,a.attnum,'SELECT'),
      has_column_privilege(r.oid,cl.oid,a.attnum,'INSERT'),has_column_privilege(r.oid,cl.oid,a.attnum,'UPDATE'),has_column_privilege(r.oid,cl.oid,a.attnum,'REFERENCES') FROM pg_class cl JOIN pg_attribute a ON cl.oid=a.attrelid
      CROSS JOIN pg_roles r WHERE ${targets} AND a.attnum>0 AND NOT a.attisdropped AND r.rolname IN ('${O}','${M}','${W}')`)
    assert.equal(cols.length, (readers.reduce((count, r) => count + r.columns.length, 0) + 1) * 3)
    for (const [table, column, role, ...rights] of cols) {
      assert.deepEqual(rights, columnPrivileges.map(p => tf(expectedColumns.some(row => row[0] === table && row[1] === column && row[3] === role && row[4] === p))))
    }
    const grants = log.columnAcl = await query(`SELECT cl.relname,a.attname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
      FROM pg_class cl JOIN pg_attribute a ON cl.oid=a.attrelid CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE ${targets}`)
    assert.deepEqual(grants.sort(), expectedColumns.sort())
    await c.close()
  }

  async function directory() {
    const c = await connect(L, 'directory')
    await c.run(`SET ROLE ${T}`, 'SET')
    const { query } = c
    const labels = evidence.enum = await query(`SELECT enumtypid, enumlabel FROM pg_enum WHERE enumtypid='${schema}."ManagementState"'::regtype ORDER BY enumsortorder`)
    assert.deepEqual(labels.map(r => r[1]), ['FROZEN', 'RECONCILING', 'BLOCKED', 'READY_FOR_COMMIT', 'COMMITTED', 'ABANDONED'])
    const ns = evidence.schemas = await query(`SELECT oid,nspname,nspowner::regrole,nspacl FROM pg_namespace WHERE nspname IN ('${schema}','${readerSchema}')`)
    assert.equal(ns.length, 2)
    assert.notEqual(ns[0][0], ns[1][0])
    for (const row of ns) assert.equal(row[2], T)
    for (const r of readers) {
      const meta = one(await query(`SELECT p.oid,p.proowner::regrole,l.lanname,p.prokind,p.provolatile,p.proparallel,p.prosecdef,p.proretset,p.pronargs,
        p.proconfig,p.prosrc,p.prorettype,cl.reltype,cl.oid,cl.relowner::regrole,pg_get_functiondef(p.oid),p.proacl,p.proisstrict,p.proleakproof,p.proargtypes
        FROM pg_proc p JOIN pg_language l ON p.prolang=l.oid CROSS JOIN pg_class cl
        WHERE p.oid='${r.signature}'::regprocedure AND cl.oid='${r.relation}'::regclass AND cl.relkind='r'`))
      assert.deepEqual(meta.slice(1, 11), [T, 'sql', 'f', 'v', 'u', 't', 't', '0', '{"search_path=pg_catalog, pg_temp"}', r.body])
      assert.equal(meta[11], meta[12])
      assert.equal(meta[14], T)
      assert.deepEqual(meta.slice(17), ['f', 'f', ''])
      const definition = meta[15]
      assert.ok(definition.includes(`$function$${r.body}$function$`))
      const from = / FROM ([a-z0-9_]+\.[a-z0-9_]+) AS p ORDER BY /.exec(definition)?.[1]
      assert.equal(from, r.relation)
      r.oid = scalar(await query(`SELECT '${from}'::regclass::oid`))
      assert.equal(r.oid, meta[13])
      const attributes = await query(`SELECT a.attname,a.atttypid,a.attnum,a.attnotnull,a.atttypmod,a.attcollation,format_type(a.atttypid,a.atttypmod),a.attacl,
        array_position(i.indkey::smallint[],a.attnum),a.attisdropped
        FROM pg_attribute a JOIN pg_index i ON i.indrelid=a.attrelid AND i.indisprimary
        WHERE a.attrelid='${r.relation}'::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`)
      r.fields = r.types.map((type, i) => [r.columns[i], type === 'enum' ? labels[0][0] : String(type), 'text'])
      assert.deepEqual(attributes.map(a => [a[0], a[1], 'text']), r.fields)
      const primary = attributes.filter(a => a[8] !== null).sort((a, b) => a[8] - b[8]).map(a => a[0])
      assert.deepEqual(primary, r.keys)
      const nullable = [
        ['targetEvidenceId', 'reason', 'result', 'evidenceProgress', 'commitProofId'], ['operationId', 'fixtureTargets'],
        ['operationId', 'oldKey', 'oldDigest', 'newKey', 'newDigest', 'newPayload'], [], ['operationId', 'oldDigest', 'newDigest'],
      ][readers.indexOf(r)] ?? []
      attributes.forEach(([column, type, attnum, required, mod, collation, , , , dropped], i) => {
        // The frozen ALTER drops proof.writeSet at attnum 6 before adding the eight proof fields.
        const physical = i + (r === readers[1] && i >= 5 ? 2 : 1)
        assert.deepEqual([attnum, required, mod, collation, dropped], [String(physical), tf(!nullable.includes(column)),
          type === '1042' ? '68' : type === '1184' ? '6' : '-1', ['25', '1042'].includes(type) ? '100' : '0', 'f'])
      })
      const constraints = await query(`SELECT oid,conname,contype,conkey,confrelid,pg_get_constraintdef(oid),convalidated,condeferrable FROM pg_constraint WHERE conrelid='${r.relation}'::regclass ORDER BY conname`)
      for (const con of constraints) if (con[2] !== 't') assert.deepEqual(con.slice(-2), ['t', 'f'])
      const indexes = await query(`SELECT indexrelid,pg_get_indexdef(indexrelid),indisvalid,indisready FROM pg_index WHERE indrelid='${r.relation}'::regclass`)
      for (const index of indexes) assert.deepEqual(index.slice(-2), ['t', 't'])
      evidence.directory.push({ table: r.table, functionOid: meta[0], relationOid: r.oid, fromOid: meta[13], rowTypeOid: meta[12], order: r.keys,
        bodySha256: sha(r.body), meta, attributes, constraints, indexes })
    }
    const triggers = evidence.triggers = await query(`SELECT t.tgname,t.tgfoid,t.tgrelid,t.tgtype,t.tgdeferrable,t.tginitdeferred,t.tgisinternal,t.tgenabled,
      t.tgconstraint,t.tgparentid,t.tgqual,t.oid,pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid
      WHERE cl.relnamespace='${schema}'::regnamespace AND NOT t.tgisinternal ORDER BY t.tgname`)
    if (mirror) {
      const funcs = evidence.mirrorFunctions = await query(`SELECT p.proname,p.oid,p.proowner::regrole,l.lanname,p.prosecdef,p.provolatile,p.proparallel,p.proisstrict,p.proconfig,
        p.proargtypes,p.prorettype,p.proretset,p.prosrc,p.proacl,p.pronargdefaults,p.prokind FROM pg_proc p JOIN pg_language l ON p.prolang=l.oid WHERE pronamespace='${schema}'::regnamespace`)
      const expected = { build_ordinary_gate_fixture: ['', '2950', 'f'], append_extra_plan: ['', '2278', 'f'],
        b3_2_ordinary_scope_helper: ['2950', '2249', 't'], b32_proof_commit_gate: ['', '2279', 'f'] }
      assert.deepEqual(funcs.map(f => f[0]).sort(), Object.keys(expected).sort())
      for (const f of funcs) {
        assert.deepEqual(f.slice(2, 12), [f[0] === 'b32_proof_commit_gate' ? W : T, 'plpgsql', 't', 'v', 'u', 'f', '{"search_path=pg_catalog, pg_temp"}', ...expected[f[0]]])
        assert.equal(f[12], source.bodies[f[0]])
        assert.deepEqual(f.slice(14), ['0', 'f'])
      }
      const trigger = one(triggers)
      const gateOid = funcs.find(f => f[0] === 'b32_proof_commit_gate')[1]
      assert.notEqual(trigger[8], '0')
      assert.deepEqual(trigger.slice(0, 11), ['b32_proof_commit_gate', gateOid, readers[1].oid, '5', 't', 't', 'f', 'O', trigger[8], '0', null])
    }
    await c.close()
  }

  async function refuse(phase, names, direct = false) {
    const c = await connect(login, phase)
    const queries = names.map(name => `SELECT * FROM ${name}`)
    if (direct) {
      queries.push(...readers.map(r => `SELECT * FROM ${r.relation}`))
      if (mirror) queries.push(`SELECT * FROM ${schema}.b3_2_ordinary_scope_helper(NULL::uuid)`)
    }
    for (const sql of queries) {
      const result = await c.run(sql, undefined, 'I', { error: { code: '42501' } })
      assert.equal(result.error.code, '42501')
      evidence.refusals.push({ phase, login, sql, code: result.error.code, generation: c.log.generation })
    }
    await c.close()
  }

  async function snapshot(c, label, independent = false) {
    const data = evidence.snapshots[label] = []
    const budget = { bytes: 0 }
    if (independent) {
      await c.run('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY', 'BEGIN', 'T')
      await c.run(`SET LOCAL ROLE ${T}`, 'SET', 'T')
      assert.deepEqual(one(await c.query(`${sqlIdentity}, current_setting('transaction_isolation'), current_setting('transaction_read_only')`, 'T', 'SELECT 1')),
        [L, T, String(c.log.pid), 'read committed', 'on'])
    }
    for (const r of readers) {
      if (!independent) await c.boundary()
      const result = await c.run(independent ? r.body : `SELECT * FROM ${r.signature}`, select, 'T')
      data.push(receive(result, r.fields, budget))
      if (!independent) await c.boundary()
    }
    assert.deepEqual(data[8].rows, registry)
    if (independent) {
      const gate = await c.run(`SELECT id FROM ${schema}.egress_fixed_gate ORDER BY id`, 'SELECT 1', 'T')
      data.push(receive(gate, [['id', '23', 'text']], budget))
      assert.deepEqual(gate.rows, [['1']])
      await c.run('COMMIT', 'COMMIT')
    }
    return data
  }

  async function exercise() {
    let operation = null
    let seed
    if (scenario === 'M') {
      seed = await connect(M, 'M-seed')
      await seed.begin()
      operation = await seed.call(`SELECT ${schema}.b3_2_operation_fixture_seed()`)
      assert.match(operation, uuid)
      await seed.run('COMMIT', 'COMMIT')
      await seed.close()
    }
    const v = await connect(L, 'V')
    const base = await snapshot(v, 'V0', true)
    for (const table of base.slice(operation ? 1 : 0, 8)) assert.deepEqual(table.rows, [])
    if (operation) {
      const row = one(base[0].rows)
      assert.deepEqual([row[0], row[10], row[16], row[17]], [operation, 'READY_FOR_COMMIT', M, null])
    }
    const w = await connect(login, `${scenario}-test`)
    assert.notEqual(w.log.pid, v.log.pid)
    if (seed) assert.notEqual(w.log.pid, seed.log.pid)
    await w.begin()
    const proof = operation ? await w.call(`SELECT ${schema}.b3_2_managec_proof_head_fixture($1::uuid)`, [operation])
      : await w.call(mirror ? `SELECT ${schema}.build_ordinary_gate_fixture()` : source.ordinarySql)
    assert.match(proof, uuid)
    const s = await snapshot(w, 'S')
    assert.deepEqual(s[0], base[0])
    assert.deepEqual(one(s[1].rows), [proof, String(w.log.pid), w.log.xid, operation, operation ? 'MANAGEMENT_C' : 'ORDINARY',
      login, W, w.log.time, '1', '1', '1', '1', operation ? null : source.targetsText])
    if (!mirror) assert.deepEqual(s.slice(2), base.slice(2, 9))
    if (operation) {
      assert.equal(await w.call(`SELECT ${schema}.b3_2_operation_fixture_commit_probe($1::uuid)`, [operation], ['b32_a3_commit_update_verified']), '')
      const x = await snapshot(w, 'X')
      const changed = [...one(s[0].rows)]
      changed[10] = 'COMMITTED'
      changed[17] = proof
      assert.deepEqual(one(x[0].rows), changed)
      assert.deepEqual(x.slice(1), s.slice(1))
    }
    if (mirror) {
      checkChain(s, proof, w.log.time)
      await w.run('SAVEPOINT f_check', 'SAVEPOINT', 'T')
      const proofOid = readers[1].oid
      const notices = source.notices(proofOid)
      const result = await w.run('SET CONSTRAINTS ALL IMMEDIATE', 'SET CONSTRAINTS', 'T', { proofOid, notices })
      assert.deepEqual(result.notices, notices)
      for (const key of ['gate_enter', 'gate_done', 'scope_read_enter', 'scope_read_done']) {
        const actual = one(result.notices.filter(line => line.startsWith(`${key} `)))
        assert.equal(actual, key.startsWith('gate_') ? `${key} ${proofOid} t t t f` : `${key} read t t`)
      }
      evidence.gate = { proofOid, notices: result.notices, xid: w.log.xid, tag: result.tag, status: result.status }
      assert.deepEqual(await snapshot(w, 'X'), s)
      await w.run('ROLLBACK TO SAVEPOINT f_check', 'ROLLBACK', 'T')
      assert.deepEqual(await snapshot(w, 'R'), s)
      await w.run('RELEASE SAVEPOINT f_check', 'RELEASE', 'T')
      assert.deepEqual(await snapshot(w, 'L1'), s)
    }
    await w.run('ROLLBACK', 'ROLLBACK')
    await w.close()
    assert.deepEqual(await snapshot(v, 'V', true), base)
    await v.close()
  }

  const grant = names => names.map(name => [`GRANT EXECUTE ON FUNCTION ${name} TO ${login}`, 'GRANT'])
  const revoke = names => names.map(name => [`REVOKE EXECUTE ON FUNCTION ${name} FROM ${login}`, 'REVOKE'])
  try {
    await deploy([
      ...readers.flatMap(r => [[r.create, 'CREATE FUNCTION'], [`REVOKE ALL ON FUNCTION ${r.signature} FROM PUBLIC, ${T}`, 'REVOKE']]),
      [`GRANT USAGE ON SCHEMA ${readerSchema} TO ${login}`, 'GRANT'],
    ])
    await directory()
    await permissions('before', false, false)
    await refuse('before-readers', signatures, true)
    if (mirror) await refuse('before-constructors', constructors)
    await deploy(grant(signatures))
    if (mirror) await deploy(grant(constructors))
    await permissions('granted', true, mirror)
    await exercise()
    await deploy(revoke(signatures))
    await permissions('reader-revoked', false, mirror)
    await refuse('after-readers', signatures)
    await deploy([[`REVOKE USAGE ON SCHEMA ${readerSchema} FROM ${login}`, 'REVOKE']])
    if (mirror) {
      await deploy(revoke(constructors))
      await permissions('constructor-revoked', false, false, false)
      await refuse('after-constructors', constructors)
      await deploy([[`REVOKE USAGE ON SCHEMA ${schema} FROM ${login}`, 'REVOKE']])
    }
    await permissions('final', false, false, false, false)
    await deploy([...signatures.map(name => [`DROP FUNCTION ${name} RESTRICT`, 'DROP FUNCTION']), [`DROP SCHEMA ${readerSchema} RESTRICT`, 'DROP SCHEMA']])
    const check = await connect(L, 'reader-removed')
    assert.equal(scalar(await check.query(`SELECT pg_catalog.to_regnamespace('${readerSchema}')`)), null)
    await check.close()
    evidence.readerRemoved = true
    assert.equal(open.size, 0)
  } catch (error) {
    // Never dispatch cleanup, reconnect, or ask V for a post-state on an uncertain path.
    evidence.interrupted = { open: open.size, cleanup: 'container disposal only' }
    for (const c of open) c.abort()
    throw error
  }
}
