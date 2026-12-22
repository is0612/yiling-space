// M2 only. Each invocation binds one isolated instance, never a caller-supplied SQL string.
import { createHash, randomUUID } from 'node:crypto'
import { admission, plan, roles } from './b5-templates.mjs'
import { observeM2 } from './b5-observer.mjs'
import { adaptA6Snapshot } from './a6-snapshot-adapter.mjs'
import { A6_TABLES, STATES, fromPgText, roundTripA6Snapshot } from './a6-snapshot-codec.mjs'
import { compareA6Snapshots } from './a6-multiset.mjs'
import { frozenStatements, managementTemplates } from './b5-source.mjs'
import { goldenQuery, SINGLE, PAIR } from './a6-jsonb-golden-templates.mjs'
import { jsonbSemanticKey } from './a6-jsonb-semantic.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')
const issued = new Set()
function requireStep(ok) {
  if (!ok) throw new Error('E_ASSERT')
}

const mirror = ['B6-6', 'B15-19', 'B22-41', 'B227-236', 'B310-310', 'B311-311', 'B319-319']
const catalogs = ['CAT_attributes', 'CAT_labels', 'CAT_locale', 'CAT_mirrorRelations', 'CAT_mirrorFunctions',
  'CAT_mirrorTriggers', 'TR', 'CK', 'IX', 'ACL', 'PR']

// M0 §§10, 12.4. The index is in frozen dispatch order, not source line order.
export function managementPrograms(instance, schema, reader) {
  requireStep(['001', '002', '003', '004'].includes(instance) && typeof schema === 'string' &&
    typeof reader === 'string' && /^a6_[a-f0-9]{32}$/u.test(schema) && /^r6_[a-f0-9]{32}$/u.test(reader))
  const dict = managementTemplates(), statements = frozenStatements(), ids = [...statements.keys()]
  const full = instance === '001'
  const acl = [...dict.keys()].filter(id => id.startsWith('acl.'))
  const directory = [...catalogs, 'ACL:reader', 'PR:reader', ...acl]
  requireStep(directory.length === 23 && ids[65] === 'D39-42' && ids[100] === 'D645-661' &&
    ids[121] === 'D406-414' && ids[122] === 'R329-413' && ids[253] === 'R249-249')
  const readers = Array.from({ length: 9 }, (_, i) => i + 1)
  const bounded = list => list.flatMap(id => ['SET', 'RESET'].includes(statements.get(id).tag) ? ['BD', id, 'BD'] : [id])
  const build = ['B', 'BD', 'NS', 'NR', 'BD', 'RT', 'BD', 'PATH0', 'PUB', 'GSL',
    ...full ? ids.slice(0, 65) : mirror, 'D39-42', 'EMPTY', ...full ? bounded(ids.slice(253, 255)) : [],
    ...ids.slice(66, 100), ...full ? ids.slice(100, 121) : [], 'D406-414',
    ...full ? bounded(ids.slice(122, 253).concat(ids.slice(255))) : [],
    ...readers.flatMap(i => ['F' + i, 'N' + i]), ...directory, 'C']
  const start = ['B', 'BD', 'RT', 'BD']
  function program(purpose, body, count) {
    const tokens = [...admission.split(' '), ...body]
    requireStep(body.length === count)
    let role = 'L', state = 'I'
    return Object.freeze(tokens.map((token, i) => {
      const [id, target] = token.split(':')
      const source = statements.get(id)
      const spec = source ? { id, sql: source.sql, hash: source.digest, roles: source.role, states: 'TT',
        terminal: source.tag, types: Object.freeze([]) } : dict.get(id)
      requireStep(spec && spec.states[0] === state && (spec.roles === 'ALL' || spec.roles.includes(role)) &&
        spec.hash === sha(spec.sql) && spec.types.length <= 1)
      const sql = spec.sql.replace(/\bs0\b/gu, schema).replace(/\br0\b/gu, reader)
      const params = spec.types.length ? [target === 'reader' ? reader : schema] : []
      const step = Object.freeze({ ...spec, canonical: spec.hash, hash: sha(sql), sql, schema,
        params: Object.freeze(params), scenario: instance, purpose, build: 'original', role, login: 'L',
        token, ordinal: i + 1, before: state, after: spec.states[1], savepoint: null, error: null,
        notices: Object.freeze([]), next: tokens[i + 1] ?? null })
      state = step.after
      if (id === 'RT' || sql === 'SET LOCAL ROLE b3_2_table_owner;') role = 'T'
      if (sql === 'SET LOCAL ROLE b3_2_writer;') role = 'W'
      if (sql === 'RESET ROLE;' || state === 'I') role = 'L'
      return step
    }))
  }
  return Object.freeze({ build: program('build', build, full ? 368 : 96),
    catalog: full ? program('directory', [...start, ...directory, 'C'], 28) : null,
    cleanup: program('cleanup', [...start, ...readers.map(i => 'Y' + i), 'DR', 'ABSENT', ...acl, 'C'], 26) })
}

export function probePrograms(instance, schema, proofRelationOid) {
  requireStep(/^00[234]$/u.test(instance) && typeof instance === 'string' &&
    typeof schema === 'string' && /^a6_[a-f0-9]{32}$/u.test(schema))
  const n = Number(instance) - 1
  const { writers, verifier } = plan('probe' + n, 'original', proofRelationOid)
  const bind = (steps, proof) => Object.freeze(steps.map(step => {
    requireStep(step.login === 'L' && !step.notices.length && step.hash === sha(step.sql))
    const sql = step.sql.replace(/\bs0\./gu, schema + '.')
    const params = [...step.params]
    if (step.id === 'PH' || step.id === 'PP') {
      requireStep(proof && step.types[0] === 'uuid')
      params[0] = proof
    }
    return Object.freeze({ ...step, schema, canonical: step.hash, hash: sha(sql), sql, params: Object.freeze(params) })
  }))
  const programs = writers.map(steps => {
    const proof = randomUUID()
    requireStep(!issued.has(proof) && steps.filter(s => s.id === 'PH').length === 1)
    issued.add(proof)
    return bind(steps, proof)
  })
  requireStep(programs.reduce((sum, w) => sum + w.length, verifier.length) === [97, 110, 158][n - 1])
  return Object.freeze({ writers: Object.freeze(programs), verifier: bind(verifier) })
}

// Fixed pairs from test-a6-jsonb-golden L35–54. The legacy worker is not imported.
const pairs = [
  ['J01', '1.0', '1', true], ['J02', '1.00', '1e0', true],
  ['J03', '9007199254740992', '9007199254740993', false],
  ['J04', '0.123456789012345678901', '0.123456789012345678902', false],
  ['J05', '{"a":1,"b":2}', '{"b":2,"a":1}', true], ['J06', '[1,2]', '[2,1]', false],
  ['J07', '{"a":1,"a":2}', '{"a":2}', true], ['J08', '{"a":1,"\\u0061":2}', '{"a":2}', true],
  ['J09', '"é"', '"e\\u0301"', false], ['J10', '-0', '0', true], ['J11', 'null', 'null', true],
  ['J12', 'true', '1', false], ['J13', '{"a":[{"b":1}]}', '{"a":[{"b":1.0}]}', true],
  ['J14', '{"a":1}', '{"a":"1"}', false], ['J_SQL_NULL', null, 'null', null],
  ['J_SURROGATE_PAIR', '"\\uD83D\\uDE00"', '"😀"', true],
  ['J_SIGN', '-0.012300', '-123e-4', true], ['J_SCALE', '12300e-4', '1.23', true],
]
const arrayItem = value => value === null ? 'NULL' : '"' + value.replace(/["\\]/gu, '\\$&') + '"'
const semantic = value => jsonbSemanticKey(value === null ? null : Buffer.from(value))

export function goldenProgram() {
  const dict = managementTemplates(), steps = []
  function append(id, params = [], sample = null) {
    const spec = dict.get(id)
    requireStep((spec.roles === 'ALL' || spec.roles.includes('L')) && spec.types.length === params.length &&
      spec.states[0] === (steps.at(-1)?.after ?? 'I'))
    steps.push({ ...spec, canonical: spec.hash, purpose: 'J', scenario: 'catalog', build: 'original',
      token: id, ordinal: steps.length + 1, login: 'L', role: 'L', before: spec.states[0], after: spec.states[1],
      params: Object.freeze(params), notices: Object.freeze([]), error: null, savepoint: null, sample })
  }
  for (const id of admission.split(' ')) append(id)
  for (const [sample, left, right] of pairs) {
    for (const value of [left, right, [left, right]]) {
      const pair = Array.isArray(value), id = pair ? 'JPAIR' : 'JSINGLE'
      const query = goldenQuery(pair ? PAIR : SINGLE, [value], 'T')
      requireStep(query.text === dict.get(id).sql)
      append('JB')
      append('JR')
      // Bind the canonical text[] representation as one text parameter on both wire paths.
      append(id, [pair ? '{' + value.map(arrayItem).join(',') + '}' : value], sample)
      append('C')
    }
  }
  requireStep(steps.length === 229 && steps.at(-1).after === 'I')
  return Object.freeze(steps.map((s, i) => Object.freeze({ ...s, next: steps[i + 1]?.id ?? null })))
}

export function goldenResults() {
  let index = 0
  const singles = []
  return {
    accept(step, { rows, fields }) {
      if (step.id === 'JR') {
        requireStep(rows.length === 1 && rows[0].length === 1 && rows[0][0] === 'on')
        return
      }
      if (!step.sample) return
      const [id, left, right, expected] = pairs[index]
      const types = step.id === 'JSINGLE' ? [25] : [25, 25, 16]
      requireStep(step.sample === id && rows.length === 1 && rows[0].length === types.length &&
        fields.length === types.length && fields.every((f, i) => f.dataTypeID === types[i] && f.format === 'text'))
      const [x, y, equal] = rows[0]
      if (step.id === 'JSINGLE') {
        const input = singles.length ? right : left
        requireStep(singles.length < 2 && (input === null ? x === null : semantic(input).equals(semantic(x))))
        singles.push(x)
        return
      }
      requireStep(step.id === 'JPAIR' && singles.length === 2 && x === singles[0] && y === singles[1] &&
        equal === (expected === null ? null : expected ? 't' : 'f') &&
        (expected === null ? x === null && semantic(y).equals(Buffer.from([0])) : semantic(x).equals(semantic(y)) === expected))
      singles.length = 0
      index++
    },
    finish() { requireStep(index === pairs.length && !singles.length) },
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const registryRows = [
  ['before_image', '1', 'b3-2-before-image-v1'], ['digest', '1', 'pg-core-sha256+utf8-text-v1'],
  ['projection', '1', 'b3-2-row-projection-v1'], ['proof_schema', '1', 'b3-2-proof-schema-v1'],
  ['row_id_encoding', '1', 'v1:uuid:canonical-lowercase'], ['seal_digest_algorithm', '1', 'pg-core-sha256+utf8-text-v1'],
]
function unique(rows, predicate) {
  const found = rows.filter(predicate)
  requireStep(found.length === 1)
  return found[0]
}
function positive(text) {
  requireStep(/^[1-9]\d*$/u.test(text) && Number.isSafeInteger(Number(text)))
  return Number(text)
}

// Project the actual pg_proc, pg_type and pg_attribute results onto the A6 adapter fields.
function catalogManifest(schema, reader, data, full, build) {
  const labels = data.CAT_labels, attrs = data.CAT_attributes, functions = data['ACL:reader']
  requireStep(labels.length === STATES.length && attrs.length === 85 && functions.length === 9)
  const [enumId, , , , namespace] = labels[0]
  requireStep(labels.every((row, i) => same(row, [enumId, STATES[i], String(i + 1), 'e', namespace])))
  const locale = unique(data.CAT_locale, () => true)
  requireStep(same(locale.slice(0, 3), ['100', 'default', 'd']) && same(locale.slice(-4), ['UTF8', 'C', 'C', 'c']))
  const owner = unique(data['acl.roles'], row => row[0] === roles.T)[1]
  const writer = unique(data['acl.roles'], row => row[0] === roles.W)[1]
  const definitions = new Map()
  for (const { sql, role } of build) {
    const create = /^CREATE (?:OR REPLACE )?FUNCTION (\w+)\.(\w+)\(/u.exec(sql)
    if (create && create[1] === schema) {
      const body = /\bAS\s+(\$\w*\$)([\s\S]*?)\1/iu.exec(sql)
      requireStep(body && ['T', 'W'].includes(role))
      definitions.set(create[2], { body: body[2], owner: role === 'T' ? owner : writer })
    }
    const alter = /^ALTER FUNCTION \w+\.(\w+)\([\s\S]*\)\s+OWNER TO b3_2_writer;/u.exec(sql)
    if (alter) {
      requireStep(definitions.has(alter[1]))
      definitions.get(alter[1]).owner = writer
    }
  }
  requireStep(definitions.size === data.ACL.length && data.CAT_mirrorFunctions.length === definitions.size)
  for (const [name, expected] of definitions) {
    const fn = unique(data.ACL, r => r[2] === name)
    requireStep(fn[1] === namespace && fn[3] === expected.owner && fn[14] === expected.body &&
      data.CAT_mirrorFunctions.some(r => r[0] === fn[0] && r[1] === name))
  }
  for (const suffix of ['', ':reader']) {
    const functionsByOid = data['ACL' + suffix], effective = data['PR' + suffix]
    const grants = data['acl.functionAccess'].filter(r => r[0] === (suffix ? reader : schema))
    requireStep(grants.length === functionsByOid.length * 10)
    for (const [name, oid] of data['acl.roles']) {
      for (const fn of functionsByOid) {
        const privilege = unique(effective, r => r[0] === oid && r[1] === fn[0])
        const grant = unique(grants, r => r[1] === fn[2] && r[2] === name)
        requireStep(privilege[3] === grant[3])
        if (suffix && name !== roles.T) requireStep(privilege[2] === 'f' && privilege[3] === 'f')
      }
    }
  }
  const directory = [], relations = [], tableIds = new Set()
  for (const { name, columns, keyCount } of A6_TABLES) {
    const raw = attrs.filter(row => row[0] === name)
    requireStep(raw.length === columns.at(-1).attnum)
    const [, type, ns, oid] = raw[0]
    requireStep(ns === namespace && !tableIds.has(oid))
    tableIds.add(oid)
    const relation = unique(data.CAT_mirrorRelations, r => r[0] === oid)
    requireStep(same(relation.slice(1, 4), [name, 'r', owner]))
    const fn = unique(functions, r => r[2] === 'read_' + name)
    const projection = `SELECT p.* FROM ${schema}.${name} AS p ORDER BY ` + columns.slice(0, keyCount).map(c => `p."${c.name}"`).join(', ')
    requireStep(fn[1] !== namespace && fn[3] === owner && fn[4] === type && fn[5] === 't' && fn[6] === '' &&
      fn[8] === 'v' && fn[9] === 'u' && fn[10] === 't' && fn[11] === 'f' && fn[14] === projection)
    const attributes = raw.map((r, i) => {
      requireStep(r[1] === type && r[2] === ns && r[3] === oid && Number(r[4]) === i + 1)
      if (r[10] === 'f') requireStep(r[6] === r[12] && r[9] === r[18] && r[14] === (r[6] === enumId ? ns : '11'))
      return { attrelid: positive(r[3]), attnum: Number(r[4]), attname: r[5], atttypid: Number(r[6]),
        attnotnull: r[7] === 't', atttypmod: Number(r[8]), attcollation: Number(r[9]), attisdropped: r[10] === 't',
        attacl: r[11], typlen: Number(r[16]), formatted: r[19], primaryPosition: r[20] === null ? null : Number(r[20]) }
    })
    relations.push({ table: name, relationOid: positive(oid), rowTypeOid: positive(type), attributes })
    const meta = Array(20).fill(null)
    meta[7] = fn[5]; meta[10] = fn[14]; meta[11] = fn[4]; meta[12] = type; meta[13] = relation[0]
    directory.push({ table: name, meta, relationOid: oid, fromOid: relation[0], rowTypeOid: type,
      attributes: raw.filter(r => r[10] === 'f').map(r => [r[5], r[6], r[4], r[7], r[8], r[9], r[19], r[11], r[20], r[10]]) })
  }
  const gate = unique(attrs, r => r[0] === 'egress_fixed_gate')
  requireStep(gate[2] === namespace && !tableIds.has(gate[3]) && same(gate.slice(4, 11), ['1', 'id', '23', 't', '-1', '0', 'f']))
  const fk = unique(data.CK, r => r[1] === 'b32_plan_proof_fkey')
  requireStep(fk[2] === directory[2].relationOid && fk[3] === directory[1].relationOid && fk[4] === 'f' &&
    same(fk.slice(5, 10), ['{1}', '{1}', 'f', 'f', 't']))
  const key = unique(data.CK, r => r[1] === 'b32_plan_proof_table_row_key')
  requireStep(key[2] === fk[2] && key[4] === 'u' && key[5] === '{1,3,5}' && key[7] === 'f' && key[9] === 't')
  requireStep(data.IX.length > 0 && data.IX.every(r => r[3] === 't' && r[4] === 't'))
  const triggers = data.TR.filter(r => r[6] === 'f')
  if (full) {
    const gateTrigger = unique(triggers, r => r[1] === 'b32_proof_commit_gate')
    requireStep(gateTrigger[3] === fk[3] && gateTrigger[5] === 'O' && gateTrigger[8] === 't' && gateTrigger[9] === 't')
    requireStep(data.ACL.some(r => r[0] === gateTrigger[2] && r[10] === 't'))
  } else requireStep(!triggers.length && !data.ACL.length && !data.CAT_mirrorFunctions.length)
  const access = data['acl.functionAccess'].filter(r => r[0] === reader)
  requireStep(access.length === functions.length * 10 && access.every(r => r[3] === 'f'))
  requireStep(data['acl.schemaAccess'].filter(r => r[0] === reader && r[1] !== roles.T).every(r => r[2] === 'f' && r[3] === 'f'))
  return { schema, relations, directory, gateOid: positive(gate[3]),
    state: { schema, name: 'ManagementState', oid: positive(enumId), typtype: 'e', labels: labels.map(r => r[1]) } }
}

function expectedSnapshot(proof, count) {
  const rows = A6_TABLES.map(() => [])
  rows[8] = registryRows
  if (count) {
    const { id, pid, xid, stamp } = proof
    const keys = ['a', 'b'].map(c => 'v1:uuid:' + [8, 4, 4, 4, 12].map((n, i) =>
      (i === 2 ? '4' : i === 3 ? '8' : c) + c.repeat(n - 1)).join('-'))
    const targets = '[' + keys.map(k => `{"rowId": "${k}", "action": "INSERT", "tableId": "synthetic_protected_rows"}`).join(', ') + ']'
    rows[1].push([id, pid, xid, null, 'ORDINARY', roles.O, roles.W, stamp, '1', '1', '1', '1', targets])
    for (const [i, k] of keys.slice(0, count).entries()) {
      const digest = sha(`{"rowId": "${k}", "payload": {}, "tableId": "synthetic_protected_rows"}`)
      rows[2].push([id, String(i + 1), 'synthetic_protected_rows', 'INSERT', k, null, 'f', '1', null, null,
        k, '\\x' + digest, '1', '1', '1', '{}'])
    }
  }
  return A6_TABLES.map(({ name, columns }, i) => ({ name,
    rows: rows[i].map(row => columns.map((col, j) => fromPgText(col, row[j]))) }))
}

function compareTables(left, right) {
  const modes = compareA6Snapshots('V0_V', left, right)
  requireStep([modes.BYTE, modes.SEMANTIC].every(t => t.length === 9 && t.every(r => r.equal)))
  return modes
}

const settings = { TIME: '20s', PATH: 'pg_catalog', Q0: 'UTF8', Q1: 'UTC', Q2: 'ISO, YMD', Q3: 'hex', Q4: 'notice' }
export async function executeInstance({ instance, password, started, evidence }) {
  const schema = 'a6_' + randomUUID().replaceAll('-', '')
  const reader = 'r6_' + randomUUID().replaceAll('-', '')
  const programs = managementPrograms(instance, schema, reader)
  const log = evidence.connections = [], snapshots = evidence.snapshots = [], pids = new Set()
  const writerEnd = started + 300000
  let manifest, baseline, committed, currentProof, previousGate
  async function run(program, deadline, onResult, pause) {
    let stamp, xid, pending = []
    function accept(step, result, entry, record) {
      const { id } = step, { rows } = result
      if (id === 'ID') {
        requireStep(!pids.has(entry.pid) && same(rows, [[roles.L, roles.L, String(entry.pid)]]))
        pids.add(entry.pid)
      } else if (Object.hasOwn(settings, id)) requireStep(same(rows, [[settings[id]]]))
      else if (id === 'B' || id === 'RO') { stamp = undefined; xid = null }
      else if (id === 'BD' || id === 'VB') {
        requireStep(rows.length === 1 && rows[0].length === (id === 'VB' ? 7 : 6))
        const [login, role, pid, assigned, time, isolation, ro] = rows[0]
        requireStep(login === roles.L && role === roles[step.role] && pid === String(entry.pid) &&
          isolation === 'read committed' && time && (!stamp || stamp === time) && (!xid || assigned === xid))
        if (id === 'VB') requireStep(ro === 'on' && assigned === null)
        stamp = time
        xid = assigned
      } else if (id === 'XI') {
        requireStep(rows.length === 1 && rows[0].length === 1 && /^[1-9]\d*$/u.test(rows[0][0]))
        xid = rows[0][0]
      } else if (id === 'PH') {
        requireStep(stamp && xid && step.role === 'T')
        currentProof = { id: step.params[0], pid: String(entry.pid), xid, stamp, count: 0 }
      } else if (id === 'PP') {
        requireStep(currentProof.id === step.params[0] && step.params[1] === String(currentProof.count + 1))
        if (!step.error) currentProof.count++
      } else if (/^V[1-9]$/u.test(id)) {
        requireStep(Number(id[1]) === pending.length + 1 && step.role === 'T')
        pending.push({ table: A6_TABLES[pending.length].name, result: { ...result, tag: record.terminal } })
      } else if (id === 'V_FIXED_GATE') {
        requireStep(pending.length === 9 && stamp && record.rfq === 'T' && record.terminal === 'SELECT 1')
        const gate = { ...result, tag: record.terminal }
        const view = adaptA6Snapshot(pending, manifest, { mode: 'V0', gate })
        const proof = step.purpose === 'V' ? committed : currentProof
        const actual = roundTripA6Snapshot(view.tables)
        const expected = roundTripA6Snapshot(expectedSnapshot(proof, proof?.count ?? 0))
        const comparison = compareTables(expected, actual)
        if (previousGate) requireStep(same(previousGate, view.gate))
        else previousGate = view.gate
        if (!baseline) {
          requireStep(step.purpose === 'V' && !proof)
          baseline = actual
        }
        if (step.purpose === 'V' && !committed) compareTables(baseline, actual)
        snapshots.push({ generation: entry.generation, pid: entry.pid, purpose: step.purpose, ordinal: step.ordinal,
          stamp, xid, gate: view.gate, gateOid: manifest.gateOid, gateHash: step.hash, comparison,
          actual: actual.toString('base64'), expected: expected.toString('base64'), bytes: view.receivedBytes })
        pending = []
      }
      onResult?.(step, result)
    }
    await observeM2({ program, password, deadline, log, accept, pause })
    requireStep(!pending.length)
  }
  async function inspectProgram(program) {
    const data = {}
    await run(program, writerEnd, (step, { rows }) => {
      if (step.id === 'EMPTY') requireStep(same(rows, [['t']]))
      if (catalogs.includes(step.id) || step.id.startsWith('acl.')) data[step.token] = rows
      if (step.next === 'C') {
        const found = catalogManifest(schema, reader, data, instance === '001', programs.build)
        if (manifest) requireStep(same(found.relations.map(r => [r.relationOid, r.rowTypeOid]),
          manifest.relations.map(r => [r.relationOid, r.rowTypeOid])) && manifest.gateOid === found.gateOid)
        manifest = found
      }
    })
    requireStep(manifest)
  }
  await inspectProgram(programs.build)
  if (programs.catalog) {
    await inspectProgram(programs.catalog)
    const results = goldenResults()
    await run(goldenProgram(), writerEnd, results.accept)
    results.finish()
  } else {
    const { writers, verifier } = probePrograms(instance, schema, manifest.relations[1].relationOid)
    let index = 0
    await run(verifier, writerEnd + 30000, null, async () => {
      if (index >= writers.length) return
      const writer = writers[index++]
      await run(writer, writerEnd)
      requireStep(currentProof.count === (instance === '003' ? 2 : 1))
      if (instance === '003') committed = currentProof
      currentProof = undefined
    })
    requireStep(index === writers.length && snapshots.length === ({ '002': 3, '003': 4, '004': 5 })[instance])
  }
  await run(programs.cleanup, writerEnd + 120000, (step, { rows }) => {
    if (step.id === 'ABSENT') requireStep(same(rows, [[null]]))
    if (step.id.startsWith('acl.')) requireStep(!rows.some(row => row.includes(reader)))
  })
  requireStep(log.length === (instance === '004' ? 5 : 4) && log.every(e => e.released) &&
    log.reduce((sum, e) => sum + e.cycles.length, 0) === ({ '001': 690, '002': 245, '003': 258, '004': 306 })[instance])
  evidence.manifest = manifest
}
