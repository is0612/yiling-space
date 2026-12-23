// Each invocation binds one isolated instance, never a caller-supplied SQL string.
import { createHash, randomUUID } from 'node:crypto'
import { admission, plan, roles, scenarios, unexpectedPrepare } from './b5-templates.mjs'
import { m2InstanceControl as instanceControl, observeM2, m3InstanceControl, observeM3, validateM3Ledger } from './b5-observer.mjs'
import { adaptA6Snapshot } from './a6-snapshot-adapter.mjs'
import { A6_TABLES, STATES, fromPgText, roundTripA6Snapshot } from './a6-snapshot-codec.mjs'
import { compareA6Snapshots } from './a6-multiset.mjs'
import { frozenStatements, managementTemplates, m3ManagementTemplates } from './b5-source.mjs'
import { goldenQuery, SINGLE, PAIR } from './a6-jsonb-golden-templates.mjs'
import { jsonbSemanticKey } from './a6-jsonb-semantic.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')

// Activation is private to executeInstance. Exported template builders cannot issue permission.
const authorized = new WeakMap()
export function m2ProgramOwner(program) {
  return authorized.get(program)
}

const m3Keys = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
const edgeRow = [m3Keys[1], '{"e": "edge-before"}', '9223372036854775806']
const m3Cases = scenarios.slice(0, 18)
function m3Identity(instance, scenario, build) {
  requireStep(typeof instance === 'string' && /^(?:0[1-9]|[12]\d|3[0-6])$/u.test(instance) &&
    scenario === m3Cases[Math.floor((Number(instance) - 1) / 2)] && build === (Number(instance) % 2 ? 'original' : 'event'))
}

// format_type qualifies the enum when the new session cannot see its schema.
// Compare a projection only. Keep both observed catalog and reader metadata intact.
function m3RelationIdentity({ relations, state, schema }) {
  requireStep(state.schema === schema && state.name === 'ManagementState' && state.typtype === 'e')
  let matches = 0
  const result = relations.map(relation => ({ ...relation, attributes: relation.attributes.map(a => {
    if (a.atttypid !== state.oid) return a
    requireStep(relation.table === 'egress_management_operations' && a.attname === 'status' &&
      (a.formatted === '"ManagementState"' || a.formatted === schema + '."ManagementState"'))
    matches++
    return { ...a, formatted: '"ManagementState"' }
  }) }))
  requireStep(matches === 1)
  return result
}
function stableM3Catalog(before, after) {
  requireStep(before.schema === after.schema && before.gateOid === after.gateOid && same(before.state, after.state) &&
    same(m3RelationIdentity(before), m3RelationIdentity(after)))
}

// Only frozen, ASCII fixture values are encoded here. jsonb sorts these keys by byte length, then byte value.
function fixtureJson(value) {
  if (Array.isArray(value)) return '[' + value.map(fixtureJson).join(', ') + ']'
  if (!value || typeof value !== 'object') return JSON.stringify(value)
  const keys = Object.keys(value).sort((a,b) => a.length - b.length || (a < b ? -1 : 1))
  return '{' + keys.map(k => JSON.stringify(k) + ': ' + fixtureJson(value[k])).join(', ') + '}'
}
function m3Bytes(rows) {
  requireStep(rows.length === 9)
  return roundTripA6Snapshot(A6_TABLES.map(({ name, columns }, index) => ({ name,
    rows: rows[index].map(row => {
      requireStep(row.length === columns.length)
      return columns.map((col, j) => fromPgText(col, row[j]))
    }) })))
}
function uuidResult(rows) {
  requireStep(rows.length === 1 && rows[0].length === 1 &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(rows[0][0]))
  return rows[0][0]
}

// Derive the nine tables independently from command inputs and transaction boundaries.
// Only newly generated identifiers and server transaction identity come from the writer.
function m3Model(scenario) {
  const committed = A6_TABLES.map(() => [])
  committed[8] = registryRows
  if (scenario.startsWith('E-')) committed[scenario.endsWith('-alt') ? 7 : 6].push(edgeRow)
  let tx, saved, proof, operation, seedStamp
  const image = (tableId, rowId, payload) => '\\x' + sha(fixtureJson({ tableId, rowId, payload: JSON.parse(payload) }))
  function prepare(params) {
    const [table, action, key, input] = params
    const rows = tx[table.endsWith('_alt') ? 7 : 6]
    const old = rows.find(row => row[0] === key.slice(8))
    requireStep((action === 'UPDATE') === Boolean(old))
    const n = tx[2].filter(r => r[0] === proof).length + 1
    const payload = fixtureJson(JSON.parse(input))
    tx[2].push([proof, String(n), table, action, key, null, bool(old), '1', old ? key : null,
      old ? image(table,key,old[1]) : null, key, image(table,key,payload), '1','1','1',payload])
  }
  function seal(stamp) {
    const head = tx[1].at(-1)
    const items = tx[2].filter(r => r[0] === proof).map(r => [Number(r[1]), r[2],r[3],r[4],null,
      r[6] === 't',1,r[8],r[9]?.slice(2) ?? null,r[10],r[11].slice(2),1,1,1,JSON.parse(r[15])])
    const input = [proof,'ORDINARY',null,Number(head[1]),head[2],roles.O,roles.W,1,1,1,items.length,items]
    tx[3].push([proof,String(items.length),'\\x' + sha(fixtureJson(input)),'1','1',stamp])
  }
  function execute(stamp) {
    for (const r of tx[2].filter(r => r[0] === proof)) {
      const [,n,table,action,key] = r, rows = tx[table.endsWith('_alt') ? 7 : 6]
      const id = key.slice(8)
      if (action === 'INSERT') rows.push([id,r[15],'1'])
      else {
        const row = unique(rows, row => row[0] === id)
        row[1] = r[15]; row[2] = String(BigInt(row[2]) + 1n)
      }
      tx[4].push([proof,n,table,key,action,null,r[9],r[11],'1','1',stamp])
      tx[5].push([proof,n,table,key,action,r[11],'t','1','1',stamp])
    }
  }
  function advance(step, rows, { pid, stamp, xid }) {
    const { id, params } = step
    if (id === 'B') { tx = structuredClone(committed); saved = proof = undefined }
    if (id === 'C') {
      if (!step.error) committed.splice(0,9,...tx)
      tx = undefined
    }
    if (id === 'Z' || id === 'ZE') tx = undefined
    if (step.error) return
    if (['Sa','Sf','Sp'].includes(id)) saved = structuredClone(tx)
    if (['Ra','Ea','Rf','Ep'].includes(id)) tx = structuredClone(saved)
    if (id === 'MS') { operation = uuidResult(rows); seedStamp = stamp }
    if (['H','MH','FB'].includes(id)) {
      proof = uuidResult(rows)
      requireStep(stamp && xid && !tx[1].some(row => row[0] === proof))
      const targets = id === 'FB' ? [{rowId:'v1:uuid:' + m3Keys[0], tableId:'synthetic_protected_rows', action:'INSERT'}]
        : id === 'MH' ? null : JSON.parse(params[0]).sort((a,b) => a.rowId < b.rowId ? -1 : 1)
      tx[1].push([proof,String(pid),xid,id === 'MH' ? operation : null,id === 'MH' ? 'MANAGEMENT_C' : 'ORDINARY',
        roles[step.login],roles.W,stamp,'1','1','1','1',targets && fixtureJson(targets)])
    }
    if (id === 'MU') { tx[0][0][10] = 'COMMITTED'; tx[0][0][17] = proof }
    if (id === 'P') {
      prepare(params)
      requireStep(same(rows,[[tx[2].at(-1)[1]]]))
    }
    if (id === 'S') requireStep(same(rows,[[proof]]))
    if (['MU','X','FA'].includes(id)) requireStep(same(rows,[['']]))
    if (id === 'FB' || id === 'FA') prepare(['synthetic_protected_rows','INSERT','v1:uuid:' + m3Keys[Number(id === 'FA')],'{}'])
    if (id === 'S' || id === 'FB') seal(stamp)
    if (id === 'X' || id === 'FB') execute(stamp)
  }
  function expected(direct, operationRows) {
    if (operation && !committed[0].length) {
      requireStep(direct && operationRows.length === 1 && seedStamp)
      const actor = uuidResult([[operationRows[0][1]]])
      requireStep(actor !== operation)
      committed[0].push([operation,actor,'{}','b3_2_fixture','1','0'.repeat(64),'{}','{}','{}',null,
        'READY_FOR_COMMIT',null,null,null,seedStamp,seedStamp,roles.M,null])
    }
    return m3Bytes(direct ? committed : tx)
  }
  return { advance, expected, operation: () => operation }
}

function m3Programs(scenario, build, schema, reader) {
  const defs = m3ManagementTemplates(scenario, build === 'event', schema, reader)
  const login = scenario === '5B-M' ? 'M' : 'O'
  function bind(step, params) {
    requireStep(sha(step.sql) === step.hash && step.types.length === params.length)
    const sql = (m2Catalog[step.id] ?? step.sql).replace(/\bs0\b/gu, schema).replace(/\br0\b/gu, reader)
    return Object.freeze({ ...step, stage:'M3', scenario, build, schema, sql, canonical:m2CatalogDigests[step.id] ?? step.hash,
      params:Object.freeze(params), hash:sha(sql) })
  }
  function admin(purpose, body = defs[purpose], user = 'L') {
    const tokens = [...admission.split(' '), ...body]
    let role = user, state = 'I'
    const program = tokens.map((token, i) => {
      const [id, target] = token.split(':')
      const spec = defs.templates.get(id)
      requireStep(spec && spec.states[0] === state && (spec.roles === 'ALL' || spec.roles.includes(role)))
      const params = id.startsWith('EDGE') ? [...edgeRow] : spec.types.length ? [target === 'reader' ? reader : schema] : []
      const step = bind({ ...spec, purpose, role, login:user, token, ordinal:i+1, before:state, after:spec.states[1],
        notices:Object.freeze([]), error:spec.terminal === '!42501' ? '42501/insufficient_privilege' : null,
        savepoint:null, next:tokens[i+1] ?? null }, params)
      state = step.after
      if (id === 'RT' || step.sql === 'SET LOCAL ROLE b3_2_table_owner;') role = 'T'
      if (id === 'RW' || step.sql === 'SET LOCAL ROLE b3_2_writer;') role = 'W'
      if (state === 'I' || step.sql === 'RESET ROLE;') role = user
      return step
    })
    requireStep(state === 'I')
    return Object.freeze(program)
  }
  function business(program, operation) {
    return Object.freeze(program.map(step => {
      if (['MH','MU'].includes(step.id)) return bind(step, [uuidResult([[operation]])])
      return bind(step, step.params)
    }))
  }
  const nine = name => A6_TABLES.map((_,i) => name + (i+1))
  return { admin, business, evidence:defs.evidence,
    denied: () => admin('deny',nine('DENY'),login),
    forbidden: () => admin('forbidden',['FD0','FD1','FH'],'O'),
    initial: () => admin('initial',[...nine('DENY'),...nine('D'),...scenario === 'F2' ? ['FD0','FD1','FH'] : []],login) }
}

export async function executeM3Instance({ instance, scenario, build, password, started, evidence, charge }) {
  m3Identity(instance, scenario, build)
  const schema = 'a6_' + randomUUID().replaceAll('-', '')
  const reader = 'r6_' + randomUUID().replaceAll('-', '')
  const programs = m3Programs(scenario,build,schema,reader)
  const controller = m3InstanceControl(instance,started)
  const model = m3Model(scenario), pids = new Set(), history = []
  const log = evidence.connections = [], snapshots = evidence.snapshots = [], catalogsSeen = evidence.catalogs = []
  const writerEnd = started + 300000, cleanupEnd = writerEnd + 120000
  const mirrorCase = scenario === 'F2'
  const stages = new Map()
  evidence.control = controller.evidence
  evidence.source = programs.evidence
  charge(evidence.source)
  let manifest, gate, unexpected = false, verification = 0
  async function run(program, deadline, callback, pause, unexpectedProgram) {
    const { login, purpose } = program[0]
    const writer = /^W\d+$/u.test(purpose)
    const direct = purpose === 'V'
    let stamp, xid, pending = []
    function accept(step,result,entry,record) {
      const { id } = step, { rows } = result
      if (id === 'ID') {
        requireStep(!pids.has(entry.pid) && same(rows,[[roles[login],roles[login],String(entry.pid)]]))
        pids.add(entry.pid)
      } else if (Object.hasOwn(settings,id)) requireStep(same(rows,[[settings[id]]]))
      else if (id === 'B' || id === 'RO') { stamp = undefined; xid = null }
      else if (id === 'BD' || id === 'VB') {
        requireStep(rows.length === 1 && rows[0].length === (id === 'VB' ? 7 : 6))
        const [session,current,pid,assigned,time,isolation,ro] = rows[0]
        requireStep(session === roles[login] && current === roles[step.role] && pid === String(entry.pid) &&
          time && isolation === 'read committed' && (!stamp || stamp === time) && (!xid || assigned === xid))
        if (direct) requireStep(ro === 'on' && assigned === null)
        stamp = time; xid = assigned
      } else if (id === 'XI') {
        requireStep(rows.length === 1 && rows[0].length === 1 && /^[1-9]\d*$/u.test(rows[0][0]))
        xid = rows[0][0]
      }
      if (entry.unexpectedPrepare) unexpected = true
      if (writer && !unexpected) model.advance(step,rows,{pid:entry.pid,stamp,xid})
      if ((writer && /^A[1-9]$/u.test(id)) || (direct && /^V[1-9]$/u.test(id))) {
        requireStep(Number(id[1]) === pending.length+1 && (direct ? step.role === 'T' : step.role === login))
        pending.push({table:A6_TABLES[pending.length].name,result:{...result,tag:record.terminal}})
      }
      if ((direct && id === 'V_FIXED_GATE') || (writer && id === 'A9')) {
        requireStep(stamp && pending.length === 9 && record.rfq === 'T')
        const view = adaptA6Snapshot(pending,manifest,direct ? {mode:'V0',gate:{...result,tag:record.terminal}} : undefined)
        if (direct) {
          if (gate) requireStep(same(gate,view.gate))
          gate = view.gate
        }
        const actual = roundTripA6Snapshot(view.tables)
        const expected = unexpected ? null : model.expected(direct,pending[0].result.rows)
        const label = direct ? (verification++ === writers.length - Number(scenario === '5B-M') ? 'V' : 'V0') : step.snapshot
        const item = { purpose, generation:entry.generation, pid:entry.pid, stamp, xid, ordinal:step.ordinal,
          snapshot:label, bytes:view.receivedBytes,
          gate:view.gate, gateOid:manifest.gateOid, gateHash:direct ? step.hash : null,
          gateChecked:direct && same(gate,view.gate), tag:record.terminal, rfq:record.rfq,
          actual:actual.toString('base64'), expected:expected?.toString('base64') ?? null }
        charge(item); snapshots.push(item)
        if (expected) {
          item.comparison = compareTables(expected,actual)
          charge(item.comparison)
          if (['@R','@R2'].includes(label)) item.restored = compareTables(stages.get('@S'),actual,'S_R')
          if (label === '@L1') {
            const anchor = scenario === 'C4' ? '@X1' : scenario === 'C3-release' ? '@KS' : '@S'
            item.retained = compareTables(stages.get(anchor),actual,'S_L1')
          }
          if (label === 'V' && !['A','C2','C3-release','E-positive-main','E-positive-alt','F1','F-extra'].includes(scenario)) {
            item.unchanged = compareTables(stages.get('V0'),actual)
          }
          for (const extra of [item.restored,item.retained,item.unchanged]) if (extra) charge(extra)
          stages.set(label,actual)
        }
        pending = []
      }
      callback?.(step,rows)
    }
    requireStep(controller.open() && !authorized.has(program))
    authorized.set(program,Object.freeze({stage:'M3',program,controller,instance,deadline,charge,unexpectedProgram}))
    try {
      await observeM3({program,password:password[login],deadline,log,accept,pause})
      requireStep(!pending.length)
    } finally { authorized.delete(program) }
  }
  async function manage(purpose,deadline = writerEnd) {
    const program = programs.admin(purpose), data = {}
    history.push(...program)
    let checks = 0, edgeReads = 0
    const cleaned = ['cleanup','mirrorCleanup'].includes(purpose)
    await run(program,deadline,(step,rows) => {
      const { id } = step
      if (id === 'EMPTY') requireStep(same(rows,[['t']]))
      if (id === 'ABSENT') requireStep(same(rows,[[null]]))
      if (id === 'V7' || id === 'V8') {
        requireStep(purpose === 'build' && scenario.startsWith('E-') && same(rows,edgeReads++ ? [edgeRow] : []))
      }
      if (catalogs.includes(id) || id.startsWith('acl.')) {
        if (Object.hasOwn(data,step.token)) {
          requireStep(['TR','CK'].includes(id) && edgeReads === 2)
          requireStep(data[id].every(row => rows.some(r => same(r,row))))
        }
        data[step.token] = rows
      }
      if (step.next !== 'C') return
      checks++
      let digest
      if (cleaned) digest = evidence.cleanupCatalog = catalogCheck(schema,reader,data,history,true)
      else {
        const found = catalogManifest(schema,reader,data,true,history)
        if (manifest) stableM3Catalog(manifest, found)
        else m3RelationIdentity(found)
        found.readerOrigins = A6_TABLES.map(t => t.columns.map(() => ({tableID:0,columnID:0})))
        manifest = found
        digest = found.expectedCatalog
      }
      const item = {purpose,digest,bindings:data.TR,functions:data.ACL?.map(r => [...r.slice(0,14),sha(r[14])]),
        reader:data['ACL:reader']?.map(r => [...r.slice(0,14),sha(r[14])]),acl:data['acl.function'],schemaAcl:data['acl.schema']}
      charge(item); catalogsSeen.push(item)
    })
    requireStep(checks === 1 && edgeReads === (purpose === 'build' && scenario.startsWith('E-') ? 2 : 0))
  }
  await manage('build')
  await run(programs.initial(),writerEnd)
  if (mirrorCase) await manage('mirrorGrant')
  await manage('grant')
  evidence.manifest = manifest
  charge(manifest)
  const oid = manifest.relations[1].relationOid
  const {writers,verifier} = plan(scenario,build,oid)
  let index = 0
  async function nextWriter() {
    if (index >= writers.length) return
    const writer = programs.business(writers[index++],model.operation())
    const alternate = scenario === 'F1' ? programs.business(unexpectedPrepare(oid).map(step => build === 'original'
      ? {...step,notices:Object.freeze([])} : step)) : undefined
    await run(writer,writerEnd,null,null,alternate)
  }
  if (scenario === '5B-M') await nextWriter()
  await run(programs.business(verifier),writerEnd+30000,null,nextWriter)
  requireStep(index === writers.length)
  await manage('revoke',cleanupEnd)
  await run(programs.denied(),cleanupEnd)
  if (mirrorCase) { await manage('mirrorRevoke',cleanupEnd); await run(programs.forbidden(),cleanupEnd) }
  await manage('cleanup',cleanupEnd)
  if (mirrorCase) await manage('mirrorCleanup',cleanupEnd)
  const overhead = mirrorCase ? 509 : scenario.startsWith('E-') ? 580 : 575
  requireStep(!unexpected && log.length === writers.length + (mirrorCase ? 11 : 7) && log.every(e => e.released && !e.failure) &&
    log.reduce((sum,e) => sum + e.cycles.length,0) === overhead + writers.flat().length + verifier.length &&
    snapshots.length === [...writers.flat(),...verifier].filter(s => ['A9','V_FIXED_GATE'].includes(s.id)).length)
  validateM3Ledger(log)
}

export function m3ScenarioControls() {
  const passed = []
  const schema = 'a6_' + 'a'.repeat(32), reader = 'r6_' + 'b'.repeat(32)
  const reject = (name, action) => {
    try { action() } catch (e) {
      requireStep(e.message === 'E_ASSERT'); passed.push('M3_' + name); return
    }
    throw new Error('E_ASSERT')
  }
  for (let i=0; i<36; i++) {
    const instance = String(i+1).padStart(2,'0'), scenario = m3Cases[Math.floor(i/2)], build = i%2 ? 'event' : 'original'
    m3Identity(instance,scenario,build)
    const p = m3Programs(scenario,build,schema,reader)
    const program = p.admin('build')
    const expected = catalogExpected(schema,reader,program,false)
    const isMirror = scenario === 'F2'
    requireStep(expected.tables.size === (isMirror ? 10 : 24) && expected.triggers.length === (isMirror ? 1 : 40) &&
      expected.triggers.some(t => t[1] === 'b32_proof_commit_gate'))
    for (const purpose of ['grant','revoke','cleanup',...scenario === 'F2' ? ['mirrorGrant','mirrorRevoke','mirrorCleanup'] : []]) p.admin(purpose)
    requireStep(p.denied().length === 22 && p.initial().length === (scenario === 'F2' ? 34 : 31) &&
      [p.denied(),p.initial()].every(x => x.slice(13).every(s => s.error)))
    if (scenario === 'F2') p.forbidden()
    const {writers,verifier} = plan(scenario,build,123)
    const model = m3Model(scenario)
    const stamp = '2026-01-01 00:00:00+00'
    const operation = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    let before = model.expected(true,[])
    p.business(verifier)
    for (const [j,writer] of writers.entries()) {
      const proof = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',operation][j]
      for (const step of p.business(writer,model.operation())) {
        const result = step.id === 'MS' ? operation : step.id === 'P' ? (step.token === 'P:b' ? '2' : '1')
          : ['MU','X','FA'].includes(step.id) ? '' : proof
        model.advance(step,[[result]],{pid:42+j,xid:String(45+j),stamp})
        if (step.id === 'A9') model.expected(false,[])
      }
      const after = model.expected(true,[[operation,m3Keys[1]]])
      if (j === writers.length-1) {
        const changes = ['A','C2','C3-release','E-positive-main','E-positive-alt','F1','F-extra'].includes(scenario)
        if (changes) reject('DELTA_' + instance,() => compareTables(before,after))
        else compareTables(before,after)
      }
      before = after
    }
    passed.push('M3_SCENARIO_' + instance)
  }
  const sample = { schema, gateOid: 21, state: { schema, name:'ManagementState', oid: 22, typtype:'e' },
    relations:[{ table:'egress_management_operations', attributes:[{ attname:'status', atttypid:22, formatted:'"ManagementState"' }] }] }
  const qualified = structuredClone(sample)
  qualified.relations[0].attributes[0].formatted = schema + '."ManagementState"'
  stableM3Catalog(sample, qualified)
  stableM3Catalog(qualified, sample)
  requireStep(qualified.relations[0].attributes[0].formatted === schema + '."ManagementState"')
  passed.push('M3_ENUM_QUALIFIED')
  for (const [field, value] of [['formatted','other."ManagementState"'],['atttypid',23],['attname','other'],['attacl','changed']]) {
    const changed = structuredClone(qualified)
    changed.relations[0].attributes[0][field] = value
    reject('ENUM_' + field, () => stableM3Catalog(sample, changed))
  }
  reject('WRONG_BUILD',() => m3Identity('01','A','event'))
  reject('WRONG_SCENARIO',() => m3Identity('01','B','original'))
  reject('EXTRA_INSTANCE',() => m3Identity('37','probe','original'))
  const baseline = m3Model('A').expected(true,[])
  for (const [label, change] of [['WRONG_TABLE','E-alt'],['UNEXPECTED_ROW','A']]) {
    const expected = m3Model('E-main').expected(true,[])
    reject(label,() => compareTables(expected,change === 'A' ? baseline : m3Model(change).expected(true,[])))
  }
  reject('BAD_ORDINAL',() => {
    const model = m3Model('A')
    model.advance({id:'B'},[],{})
    model.advance({id:'P',params:['synthetic_protected_rows','INSERT','v1:uuid:'+m3Keys[0],'{}']},[['2']],{})
  })
  reject('MISSING_SEED',() => m3Programs('5B-M','original',schema,reader).business(plan('5B-M','original',1).writers[1]))
  return passed
}

const issued = new Set()
function requireStep(ok) {
  if (!ok) throw new Error('E_ASSERT')
}

const mirror = ['B6-6', 'B15-19', 'B22-41', 'B227-236', 'B310-310', 'B311-311', 'B319-319']
const catalogs = ['CAT_attributes', 'CAT_labels', 'CAT_locale', 'CAT_mirrorRelations', 'CAT_mirrorFunctions',
  'CAT_mirrorTriggers', 'TR', 'CK', 'IX', 'ACL', 'PR']

// R04 replaces existing M2 query slots. Only the checked schema bindings can vary.
const columnScope = `FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON c.oid=a.attrelid
  WHERE c.relnamespace='s0'::pg_catalog.regnamespace AND c.relkind IN ('r','p','v','m','f')
  AND a.attnum>0 AND NOT a.attisdropped`
const m2Catalog = Object.freeze({
  'acl.table': `SELECT c.relname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
    FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(
      coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) x
    WHERE c.relnamespace='s0'::regnamespace AND c.relkind IN ('r','p','v','m','f')`,
  'acl.tableAccess': `SELECT c.relname,r.rolname,p.name,pg_catalog.has_table_privilege(r.oid,c.oid,p.name),
    pg_catalog.has_table_privilege(r.oid,c.oid,p.name || ' WITH GRANT OPTION')
    FROM pg_catalog.pg_class c CROSS JOIN pg_catalog.pg_roles r
    CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES'),('DELETE'),('TRUNCATE'),('TRIGGER')) p(name)
    WHERE c.relnamespace='s0'::regnamespace AND c.relkind IN ('r','p','v','m','f')
    AND r.rolname !~ '^pg_' AND NOT r.rolsuper`,
  'acl.column': `SELECT c.relname,c.attname,x.grantor::regrole,x.grantee::regrole,x.privilege_type,x.is_grantable
    FROM (SELECT c.relname,a.attname,a.attacl ${columnScope}) c
    CROSS JOIN LATERAL pg_catalog.aclexplode(c.attacl) x`,
  'acl.columnAccess': `SELECT c.relname,c.attname,r.rolname,p.name,
    pg_catalog.has_column_privilege(r.oid,c.oid,c.attnum,p.name),
    pg_catalog.has_column_privilege(r.oid,c.oid,c.attnum,p.name || ' WITH GRANT OPTION')
    FROM (SELECT c.oid,c.relname,a.attname,a.attnum ${columnScope}) c
    CROSS JOIN pg_catalog.pg_roles r CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) p(name)
    WHERE r.rolname !~ '^pg_' AND NOT r.rolsuper`,
  CK: `SELECT c.oid,c.conname,c.conrelid,c.confrelid,c.contype,c.conkey,c.confkey,c.condeferrable,
    c.condeferred,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid),c.confupdtype,c.confdeltype,c.confmatchtype
    FROM pg_catalog.pg_constraint c WHERE c.connamespace=$1::regnamespace ORDER BY c.oid`,
  TR: `SELECT t.oid,t.tgname,t.tgfoid,t.tgrelid,t.tgtype,t.tgenabled,t.tgisinternal,t.tgconstraint,
    t.tgdeferrable,t.tginitdeferred,t.tgnargs,t.tgargs,t.tgattr::text,t.tgqual IS NOT NULL,
    f.proname,n.nspname,t.tgconstrrelid
    FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
    JOIN pg_catalog.pg_proc f ON f.oid=t.tgfoid JOIN pg_catalog.pg_namespace n ON n.oid=f.pronamespace
    WHERE c.relnamespace=$1::regnamespace ORDER BY t.oid`,
})
export const m2CatalogDigests = Object.freeze(Object.fromEntries(Object.entries(m2Catalog).map(([id, sql]) => [id, sha(sql)])))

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
      const template = m2Catalog[id] ?? spec.sql
      const sql = template.replace(/\bs0\b/gu, schema).replace(/\br0\b/gu, reader)
      const params = spec.types.length ? [target === 'reader' ? reader : schema] : []
      const step = Object.freeze({ ...spec, canonical: m2CatalogDigests[id] ?? spec.hash, hash: sha(sql), sql, schema,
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


function compareRows(kind, actual, expected) {
  const rows = input => input.map(row => JSON.stringify(row)).sort()
  const a = rows(actual), e = rows(expected)
  if (new Set(a).size !== a.length || new Set(e).size !== e.length || !same(a, e)) {
    const difference = { kind, extra: a.filter(row => !e.includes(row)), missing: e.filter(row => !a.includes(row)),
      duplicate: a.length !== new Set(a).size }
    throw Object.assign(new Error('E_ASSERT'), { difference })
  }
}

const unquote = name => name.replace(/"/gu, '')
const names = text => text.split(/\s*,\s*/u).map(unquote)
const bool = value => value ? 't' : 'f'
const m2Roles = [roles.T, roles.W, roles.L, roles.O, roles.M,
  ...['web', 'worker', 'adapter', 'verifier', 'fake_gateway'].map(s => 'b3_2_' + s)]
const columnPermissions = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']
const tablePermissions = [...columnPermissions, 'DELETE', 'TRUNCATE', 'TRIGGER']

// CHECK expressions in the frozen DDL use this subset. Compare expressions as
// trees because PostgreSQL adds parentheses and deparses IN as = ANY (ARRAY).
export function checkExpression(source, schema) {
  const tokens = source.match(/'(?:''|[^'])*'|"(?:""|[^"])*"|::|<>|<=|>=|[\w]+|[^\s]/gu).map(t =>
    t.startsWith("'") ? t : t.startsWith('"') ? t.slice(1,-1) : t.toLowerCase())
  let i = 0
  const peek = () => tokens[i]
  const take = want => {
    const token = tokens[i++]
    requireStep(token !== undefined && (want === undefined || token === want))
    return token
  }
  function list(end) {
    const all = [expr(0)]
    while (peek() === ',') { take(','); all.push(expr(0)) }
    take(end)
    return all
  }
  function name() {
    const parts = [take()]
    while (peek() === '.') { take('.'); parts.push(take()) }
    return parts[0] === 'pg_catalog' || parts[0] === schema ? parts.slice(1).join('.') : parts.join('.')
  }
  function term() {
    let value
    if (peek() === '(') { take('('); value = expr(0); take(')') }
    else if (peek() === 'array') { take('array'); take('['); value = ['array', ...list(']')] }
    else if (peek() === 'case') {
      take('case')
      value = ['case']
      while (peek() === 'when') {
        take('when')
        const when = expr(0)
        take('then')
        value.push([when, expr(0)])
      }
      take('else'); value.push(expr(0)); take('end')
    } else {
      value = name()
      if (peek() === '(') { take('('); value = ['call', value, ...list(')')] }
    }
    while (peek() === '::' || peek() === 'collate') {
      const op = take(), target = name()
      // Implicit text casts on string constants leave their value unchanged.
      if (op !== '::' || target !== 'text' || typeof value !== 'string' || !value.startsWith("'")) value = [op, value, target]
    }
    return value
  }
  const precedence = { or: 1, and: 2, is: 3, between: 3, in: 3, '=': 3, '>': 3,
    '<': 3, '<>': 3, '>=': 3, '<=': 3, '~': 3, '+': 4, '-': 4 }
  function combine(op, left, right) {
    return (op === 'or' || op === 'and') ? [op, ...[left,right].flatMap(x => Array.isArray(x) && x[0] === op ? x.slice(1) : [x])] :
      [op,left,right]
  }
  function expr(min) {
    let left
    if (peek() === 'not') { take(); left = ['not', expr(3)] }
    else left = term()
    for (;;) {
      const op = peek(), prec = precedence[op]
      if (prec === undefined || prec < min) return left
      take()
      if (op === 'is') {
        const not = peek() === 'not'
        if (not) take()
        if (peek() === 'distinct') { take(); take('from'); left = ['distinct', not, left, expr(4)] }
        else left = ['is',not,left,take()]
      } else if (op === 'between') {
        const start = expr(4)
        take('and')
        left = combine('and', ['>=',left,start], ['<=',left,expr(4)])
      } else if (op === 'in') {
        take('(')
        const elements = list(')')
        left = ['in',left,...(left === 'state' && elements.every(x => /^'(?:RESERVED|OPEN|FROZEN|CLOSED)'$/u.test(x)) ?
          elements.map(x => ['::',x,'EpochState']) : elements)]
      } else {
        const right = expr(prec+1)
        if (op === '=' && Array.isArray(right) && right[0] === 'call' && right[1] === 'any') {
          requireStep(Array.isArray(right[2]) && right[2][0] === 'array')
          left = ['in',left,...right[2].slice(1)]
        } else left = combine(op,left,right)
      }
    }
  }
  take('check')
  const result = expr(0)
  requireStep(i === tokens.length)
  return result
}

// DDL tokens in the approved source use only qualified, unescaped identifiers.
function ddlItems(body) {
  let depth = 0, quote = '', start = 0
  const items = []
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (quote) {
      if (c === quote && body[i + 1] === quote) i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) {
      items.push(body.slice(start, i).trim())
      start = i + 1
    }
    requireStep(depth >= 0)
  }
  requireStep(!depth && !quote)
  return items.concat(body.slice(start).trim())
}

export function catalogExpected(schema, reader, build, cleaned) {
  const tables = new Map(), constraints = [], indexes = [], triggers = [], columns = [], tableAcl = new Map()
  const functions = new Map()
  const schemaAcl = [[schema, roles.T, roles.T, 'CREATE', 'f'], [schema, roles.T, roles.T, 'USAGE', 'f'],
    ...[roles.O, roles.L, roles.M].map(role => [schema, roles.T, role, 'USAGE', 'f'])]
  if (!cleaned) schemaAcl.push([reader, roles.T, roles.T, 'CREATE', 'f'], [reader, roles.T, roles.T, 'USAGE', 'f'])
  function relation(table) {
    requireStep(tables.has(table))
    return tables.get(table)
  }
  function addConstraint(table, name, expression) {
    const matched = /^(PRIMARY KEY|UNIQUE|FOREIGN KEY)\s*\(([^)]+)\)/u.exec(expression)
    const type = matched ? { 'PRIMARY KEY': 'p', UNIQUE: 'u', 'FOREIGN KEY': 'f' }[matched[1]] : 'c'
    const cols = matched ? names(matched[2]) : null
    requireStep(type !== 'c' || /^CHECK\s*\(/u.test(expression))
    let target = null, targetCols = null, actions = null
    if (type === 'f') {
      const fk = /REFERENCES\s+\w+\.([\w"]+)\s*\(([^)]+)\)/u.exec(expression)
      requireStep(fk)
      target = unquote(fk[1]); targetCols = names(fk[2])
      actions = ['UPDATE', 'DELETE'].map(action =>
        ({ RESTRICT: 'r', CASCADE: 'c', 'SET NULL': 'n', 'SET DEFAULT': 'd' }[
          new RegExp('ON ' + action + ' (RESTRICT|CASCADE|SET NULL|SET DEFAULT)', 'u').exec(expression)?.[1]
        ] ?? 'a'))
    }
    if (type === 'p' || type === 'u') indexes.push([table, name, 't', cols, null])
    constraints.push({ table, name, type, cols, target, targetCols, actions,
      expression: type === 'c' ? checkExpression(expression, schema) : null })
  }
  function addTrigger(text, loopTable) {
    const match = /^CREATE (CONSTRAINT )?TRIGGER ([\w"]+) (BEFORE|AFTER) (.+?) ON \w+\.([\w"%]+)(.*) FOR EACH (ROW|STATEMENT) EXECUTE FUNCTION \w+\.([\w"]+)\(\)/u.exec(text)
    requireStep(match)
    const [, constraint, name, timing, events, table, delay, level, routine] = match
    const bits = events.split(' OR ').map(event => ({ INSERT: 4, DELETE: 8, UPDATE: 16, TRUNCATE: 32 })[event])
    requireStep(bits.every(Boolean))
    const relationName = loopTable ?? unquote(table)
    triggers.push([relationName, unquote(name), unquote(routine),
      String(bits.reduce((a,b) => a+b, (timing === 'BEFORE' ? 2 : 0) + (level === 'ROW' ? 1 : 0))),
      bool(!!constraint), bool(/INITIALLY DEFERRED/u.test(delay))])
    if (constraint) constraints.push({ table: relationName, name: unquote(name), type: 't',
      cols: null, target: null, targetCols: null, actions: null, deferred: /INITIALLY DEFERRED/u.test(delay) })
  }
  for (const step of build) {
    const sql = step.sql.trim()
    const flat = sql.replace(/\s+/gu, ' ')
    const create = /^CREATE TABLE \w+\.([\w"]+)\s*\(([\s\S]*)\);$/u.exec(sql)
    const alter = /^ALTER TABLE \w+\.([\w"]+)\s+([\s\S]+);$/u.exec(sql)
    const index = /^CREATE (UNIQUE )?INDEX ([\w"]+) ON \w+\.([\w"]+)\s*\(([^)]+)\)(?: WHERE (\w+))?;$/u.exec(flat)
    if (create) {
      const table = unquote(create[1])
      const attributes = []
      tables.set(table, attributes)
      tableAcl.set(table, [
        ...tablePermissions.map(permission => [table, roles.T, roles.T, permission, 'f']),
        [table, roles.T, roles.L, 'SELECT', 'f'],
      ])
      for (const field of ddlItems(create[2])) {
        const named = /^CONSTRAINT ([\w"]+)\s+([\s\S]+)$/u.exec(field)
        if (named) addConstraint(table, unquote(named[1]), named[2])
        else {
          const col = /^([\w"]+)\s+/u.exec(field)
          requireStep(col)
          attributes.push(unquote(col[1]))
        }
      }
    } else if (alter) {
      const table = unquote(alter[1]), actions = ddlItems(alter[2])
      for (const action of actions) {
        const addCol = /^ADD COLUMN ([\w"]+)\s/u.exec(action)
        const dropCol = /^DROP COLUMN ([\w"]+)$/u.exec(action)
        const constraint = /^ADD CONSTRAINT ([\w"]+)\s+([\s\S]+)$/u.exec(action)
        if (addCol) relation(table).push(unquote(addCol[1]))
        if (dropCol) {
          const i = relation(table).indexOf(unquote(dropCol[1]))
          requireStep(i >= 0)
          relation(table)[i] = null
        }
        if (constraint) addConstraint(table, unquote(constraint[1]), constraint[2])
        else if (/^ADD CHECK\b/u.test(action)) addConstraint(table, null, action.slice(4))
      }
    } else if (index) indexes.push([unquote(index[3]), unquote(index[2]), bool(!!index[1]), names(index[4]), index[5] ?? null])
    if (/^CREATE (?:CONSTRAINT )?TRIGGER /u.test(flat)) addTrigger(flat)
    if (['B332-339','B381-389'].includes(step.id)) {
      const loop = /FOREACH name IN ARRAY ARRAY\[([\s\S]+?)\] LOOP/u.exec(sql)
      requireStep(loop)
      for (const [, text] of sql.matchAll(/format\('(CREATE TRIGGER [^']+)', name\)/gu)) {
        for (const [, table] of loop[1].matchAll(/'(\w+)'/gu)) addTrigger(text, table)
      }
    }
    const grant = /^GRANT (SELECT|INSERT|UPDATE|REFERENCES) \(([^)]+)\) ON (?:TABLE )?\w+\.([\w"]+) TO (\w+);?$/u.exec(flat)
    if (grant) {
      for (const column of names(grant[2].trim())) columns.push([unquote(grant[3]), column, roles.T, grant[4], grant[1], 'f'])
    }
    const revokeRead = /^REVOKE SELECT ON TABLE \w+\.([\w"]+) FROM (\w+);$/u.exec(flat)
    if (revokeRead) tableAcl.set(unquote(revokeRead[1]), tableAcl.get(unquote(revokeRead[1])).filter(r => r[2] !== revokeRead[2] || r[3] !== 'SELECT'))
    const grantDelete = /^GRANT DELETE ON TABLE \w+\.([\w"]+) TO (\w+);$/u.exec(flat)
    if (grantDelete) tableAcl.get(unquote(grantDelete[1])).push([unquote(grantDelete[1]), roles.T, grantDelete[2], 'DELETE', 'f'])
    const createFn = /^CREATE FUNCTION (\w+)\.(\w+)\(/u.exec(flat)
    if (createFn && (createFn[1] !== reader || !cleaned)) {
      const owner = roles[step.role]
      functions.set(createFn[1] + '.' + createFn[2], [[createFn[1], createFn[2], owner, owner, 'EXECUTE', 'f']])
    }
    const ownerFn = /^ALTER FUNCTION (\w+)\.(\w+)\([\s\S]*?\) OWNER TO (\w+);$/u.exec(flat)
    if (ownerFn) {
      const [, n, fn, owner] = ownerFn, rows = functions.get(n + '.' + fn)
      if (rows.length) {
        const prev = rows[0][2]
        for (const row of rows) {
          if (row[2] === prev) row[2] = owner
          if (row[3] === prev) row[3] = owner
        }
      }
    }
    const aclFn = /^(GRANT EXECUTE|REVOKE ALL(?: PRIVILEGES)?|REVOKE EXECUTE) ON FUNCTION (\w+)\.(\w+)\([^)]*\) (?:TO|FROM) ([\w ,]+);?$/u.exec(flat)
    if (aclFn) {
      const [, action, n, fn, targets] = aclFn
      const key = n + '.' + fn, rows = functions.get(key)
      if (n === reader && cleaned) continue
      requireStep(rows)
      for (const target of names(targets)) {
        if (action === 'GRANT EXECUTE') rows.push([n, fn, roles[step.role], target, 'EXECUTE', 'f'])
        else functions.set(key, functions.get(key).filter(row => row[3] !== target))
      }
    }
  }
  for (const row of columns) requireStep(relation(row[0]).includes(row[1]))
  return { tables, constraints, indexes, triggers, columns, tableAcl, schemaAcl, functions }
}


export function catalogCheck(schema, reader, data, build, cleaned = false) {
  const expected = catalogExpected(schema, reader, build, cleaned)
  const full = build[13].scenario === '001' || build[13].stage === 'M3'
  if (full) expected.schemaAcl.push([schema, roles.T, roles.W, 'USAGE', 'f'])
  if (build[13].stage === 'M3') {
    const ids = new Set(build.map(step => step.id))
    if (build[13].scenario === 'F2') {
      expected.schemaAcl = expected.schemaAcl.filter(r => ![roles.M, roles.L].includes(r[2]))
      requireStep(ids.has('RL'))
      for (const [table, acl] of expected.tableAcl) expected.tableAcl.set(table, acl.filter(r => r[2] !== roles.L))
    }
    for (const login of ['O', 'M']) {
      if (!cleaned && ids.has('UG' + login) && !ids.has('UR' + login)) {
        expected.schemaAcl.push([reader, roles.T, roles[login], 'USAGE', 'f'])
      }
    }
    if (ids.has('FS')) {
      requireStep(cleaned && build[13].scenario === 'F2' && ids.has('WS') && ids.has('DF') && ids.has('DG'))
      expected.schemaAcl = expected.schemaAcl.filter(r => ![roles.O, roles.W].includes(r[2]))
      expected.functions.clear()
      expected.columns = expected.columns.filter(r => r[3] !== roles.W)
    }
  }
  compareRows('roles', data['acl.roles'].map(([name, , ...attrs]) => [name, ...attrs]),
    m2Roles.map(name => [name, bool(name !== roles.T && name !== roles.W), 'f', 'f', 'f', 'f', 'f', 'f',
      bool(name === roles.L || name === roles.T), bool([roles.L, roles.T, roles.W].includes(name))]))
  compareRows('membership', data['acl.members'], [[roles.L, roles.T, 'postgres', 'f', 'f', 't'],
    [roles.T, roles.W, 'postgres', 'f', 'f', 't']])
  compareRows('schemaAcl', data['acl.schema'], expected.schemaAcl)
  compareRows('schemaAccess', data['acl.schemaAccess'], [schema, ...cleaned ? [] : [reader]].flatMap(n =>
    m2Roles.map(role => [n, role, bool(expected.schemaAcl.some(a => a[0] === n && a[2] === role && a[3] === 'USAGE')),
      bool(role === roles.T)])))
  compareRows('functionAcl', data['acl.function'], [...expected.functions.values()].flat())
  compareRows('functionAccess', data['acl.functionAccess'], [...expected.functions].flatMap(([key, rows]) => {
    const [n, fn] = key.split('.')
    return m2Roles.map(role => [n, fn, role, bool(rows.some(row => row[3] === role))])
  }))
  compareRows('columnAcl', data['acl.column'], expected.columns)
  const tableAcl = [...expected.tableAcl.values()].flat()
  compareRows('tableAcl', data['acl.table'], tableAcl)
  compareRows('tableAccess', data['acl.tableAccess'], [...expected.tables.keys()].flatMap(table =>
    m2Roles.flatMap(role => tablePermissions.map(privilege => [
      table, role, privilege, bool(tableAcl.some(r => r[0] === table && r[2] === role && r[3] === privilege)),
      bool(role === roles.T),
    ]))))
  compareRows('columnAccess', data['acl.columnAccess'], [...expected.tables].flatMap(([table, cols]) => cols.filter(Boolean)
    .flatMap(column => m2Roles.flatMap(role => columnPermissions.map(permission => [
      table, column, role, permission, bool(expected.columns.some(r =>
        r[0] === table && r[1] === column && r[3] === role && r[4] === permission) ||
        tableAcl.some(r => r[0] === table && r[2] === role && r[3] === permission)), bool(role === roles.T),
    ])))))
  if (cleaned) return sha(JSON.stringify([expected.schemaAcl, expected.columns, tableAcl, [...expected.functions]]))

  const owner = unique(data['acl.roles'], row => row[0] === roles.T)[1]
  const byOid = new Map()
  const tableNames = [...expected.tables.keys()]
  for (const [oid, name, kind, rowOwner] of data.CAT_mirrorRelations) {
    requireStep(!byOid.has(oid) && rowOwner === owner)
    byOid.set(oid, [name, kind])
  }
  compareRows('relations', [...byOid.values()], [...tableNames.map(name => [name, 'r']),
    ...expected.indexes.map(([, name]) => [name, 'i'])])
  const relation = oid => {
    const row = byOid.get(oid)
    requireStep(row?.[1] === 'r')
    return row[0]
  }
  compareRows('indexes', data.IX.map(([tableOid, oid, definition, valid, ready]) => {
    const match = /^CREATE (UNIQUE )?INDEX ([\w"]+) ON \w+\.([\w"]+) USING btree \(([^)]+)\)(?: WHERE \(?(\w+)\)?)?$/u.exec(definition)
    requireStep(match && valid === 't' && ready === 't' && relation(tableOid) === unquote(match[3]) &&
      same(byOid.get(oid), [unquote(match[2]), 'i']))
    return [relation(tableOid), unquote(match[2]), bool(!!match[1]), names(match[4]), match[5] ?? null]
  }), expected.indexes)
  const byConstraint = new Map()
  const named = new Set(expected.constraints.filter(c => c.name).map(c => c.name))
  const ordinals = (table, cols) => '{' + cols.map(name => {
    const ordinal = expected.tables.get(table)?.indexOf(name) + 1
    requireStep(ordinal > 0)
    return ordinal
  }).join(',') + '}'
  const unnamed = expected.constraints.filter(c => !c.name).map(c => [c.table, c.expression])
  const discovered = []
  const actual = []
  for (const [oid, name, tableOid, targetOid, type, cols, targetCols, delay, deferred, valid, def, onUpdate, onDelete, matchType] of data.CK) {
    const table = relation(tableOid), target = targetOid === '0' ? null : relation(targetOid)
    requireStep(!byConstraint.has(oid) && valid === 't' &&
      same([delay, deferred], type === 't' ? ['t','t'] : ['f','f']))
    byConstraint.set(oid, { table, name, type, target })
    if (type === 'f') requireStep(matchType === 's')
    if (type === 'c') {
      const expression = checkExpression(def, schema)
      const atoms = expression.flat(Infinity)
      const expectedOrdinals = expected.tables.get(table).flatMap((col, i) => col && atoms.includes(col) ? [i+1] : [])
      requireStep(/^\{\d+(?:,\d+)*\}$/u.test(cols))
      compareRows('check columns', cols.slice(1,-1).split(',').map(Number), expectedOrdinals)
    }
    if (!named.has(name) && type === 'c') {
      requireStep(name.startsWith(table + '_'))
      discovered.push([table, checkExpression(def, schema)])
    } else actual.push([table, name, type, type === 'c' ? null : cols, target, targetCols,
      type === 'f' ? [onUpdate,onDelete] : null, type === 'c' ? checkExpression(def, schema) : null])
  }
  requireStep(new Set(data.CK.map(r => JSON.stringify([r[2],r[1]]))).size === data.CK.length)
  compareRows('unnamed checks', discovered, unnamed)
  compareRows('constraints', actual, expected.constraints.filter(c => c.name).map(c => [c.table, c.name, c.type,
    c.cols ? ordinals(c.table, c.cols) : null, c.target, c.targetCols ? ordinals(c.target, c.targetCols) : null,
    c.actions ?? null, c.expression ?? null]))
  compareRows('trigger rows', data.TR.map(r => [r[0], r[2], r[3], r[1], r[6]]), data.CAT_mirrorTriggers)
  const external = [], internal = []
  for (const r of data.TR) {
    const [, name, fn, tableOid, type, enabled, isInternal, con, delay, deferred, argc, args, updateOf, conditional,
      routine, namespace, constraintRel] = r
    const table = relation(tableOid)
    requireStep(enabled === 'O' && argc === '0' && args === '\\x' && updateOf === '' && conditional === 'f')
    if (isInternal === 't') {
      const c = byConstraint.get(con)
      requireStep(c?.type === 'f' && namespace === 'pg_catalog' && /^RI_ConstraintTrigger_[ac]_\d+$/u.test(name) &&
        delay === 'f' && deferred === 'f')
      internal.push([c.name, table, relation(constraintRel), type, routine])
    } else {
      const bound = unique(data.ACL, row => row[0] === fn)
      requireStep(namespace === schema && bound[2] === routine && constraintRel === '0' &&
        (name === 'b32_proof_commit_gate' ? byConstraint.get(con)?.name === name &&
          byConstraint.get(con)?.table === table && delay === 't' : con === '0' && delay === 'f'))
      external.push([table, name, routine, type, bool(con !== '0'), deferred])
    }
  }
  compareRows('triggers', external, expected.triggers)
  const fkAction = { a: 'noaction', r: 'restrict', c: 'cascade', n: 'setnull', d: 'setdefault' }
  compareRows('internal triggers', internal, expected.constraints.filter(c => c.type === 'f').flatMap(c => [
    [c.name, c.table, c.target, '5', 'RI_FKey_check_ins'], [c.name, c.table, c.target, '17', 'RI_FKey_check_upd'],
    [c.name, c.target, c.table, '17', 'RI_FKey_' + fkAction[c.actions[0]] + '_upd'],
    [c.name, c.target, c.table, '9', 'RI_FKey_' + fkAction[c.actions[1]] + '_del'],
  ]))
  return sha(JSON.stringify({ tables: [...expected.tables], constraints: expected.constraints,
    indexes: expected.indexes, triggers: expected.triggers, columns: expected.columns, tableAcl,
    schemaAcl: expected.schemaAcl, functions: [...expected.functions] }))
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
        if (suffix && name !== roles.T) {
          const login = name === roles.O ? 'O' : name === roles.M ? 'M' : null
          const usage = login && build.some(s => s.id === 'UG' + login)
          const execute = usage && build.some(s => s.id === 'G' + login + '1') && !build.some(s => s.id === 'U' + login + '1')
          requireStep(privilege[2] === bool(usage) && privilege[3] === bool(execute))
        }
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
  const expectedCatalog = catalogCheck(schema, reader, data, build)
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
  requireStep(access.length === functions.length * 10)
  if (build[13].stage !== 'M3') {
    requireStep(access.every(r => r[3] === 'f'))
    requireStep(data['acl.schemaAccess'].filter(r => r[0] === reader && r[1] !== roles.T).every(r => r[2] === 'f' && r[3] === 'f'))
  }
  return { schema, relations, directory, expectedCatalog, gateOid: positive(gate[3]),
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

function compareTables(left, right, comparisonId = 'V0_V') {
  const modes = compareA6Snapshots(comparisonId, left, right)
  requireStep([modes.BYTE, modes.SEMANTIC].every(t => t.length === 9 && t.every(r => r.equal)))
  return modes
}

const settings = { TIME: '20s', PATH: 'pg_catalog', Q0: 'UTF8', Q1: 'UTC', Q2: 'ISO, YMD', Q3: 'hex', Q4: 'notice' }
export async function executeInstance({ instance, password, started, evidence, charge }) {
  const schema = 'a6_' + randomUUID().replaceAll('-', '')
  const reader = 'r6_' + randomUUID().replaceAll('-', '')
  const programs = managementPrograms(instance, schema, reader)
  const log = evidence.connections = [], snapshots = evidence.snapshots = [], pids = new Set()
  const writerEnd = started + 300000
  const controller = instanceControl(instance, started)
  evidence.control = controller.evidence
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
        const snapshot = { generation: entry.generation, pid: entry.pid, purpose: step.purpose, ordinal: step.ordinal,
          stamp, xid, gate: view.gate, gateOid: manifest.gateOid, gateHash: step.hash, comparison,
          actual: actual.toString('base64'), expected: expected.toString('base64'), bytes: view.receivedBytes }
        charge(snapshot)
        snapshots.push(snapshot)
        pending = []
      }
      onResult?.(step, result)
    }
    requireStep(controller.open() && !authorized.has(program))
    const permit = Object.freeze({ controller, instance, deadline, program, charge })
    authorized.set(program, permit)
    try {
      await observeM2({ program, password, deadline, log, accept, pause })
      requireStep(!pending.length)
    } finally {
      authorized.delete(program)
    }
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
        charge(found)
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
  const afterCleanup = {}
  await run(programs.cleanup, writerEnd + 120000, (step, { rows }) => {
    if (step.id === 'ABSENT') requireStep(same(rows, [[null]]))
    if (step.id.startsWith('acl.')) afterCleanup[step.id] = rows
    if (step.next === 'C') evidence.cleanupCatalog = catalogCheck(schema, reader, afterCleanup, programs.build, true)
  })
  requireStep(log.length === (instance === '004' ? 5 : 4) && log.every(e => e.released) &&
    log.reduce((sum, e) => sum + e.cycles.length, 0) === ({ '001': 690, '002': 245, '003': 258, '004': 306 })[instance])
  evidence.manifest = manifest
}

export function m2ScenarioControls() {
  const passed = []
  function rejects(id, fn) {
    try { fn() } catch (err) {
      requireStep(err.message === 'E_ASSERT')
      passed.push(id)
      return
    }
    requireStep(false)
  }
  const schema = 'a6_' + '1'.repeat(32), reader = 'r6_' + '2'.repeat(32)
  for (const [i, instance] of ['001', '002', '003', '004'].entries()) {
    const programs = managementPrograms(instance, schema, reader)
    const expected = catalogExpected(schema, reader, programs.build, false)
    const slots = [programs.build, programs.cleanup]
    if (programs.catalog) slots.push(programs.catalog, goldenProgram())
    else {
      const p = probePrograms(instance, schema, 1)
      slots.push(...p.writers, p.verifier)
    }
    requireStep(slots.length === (instance === '004' ? 5 : 4) &&
      slots.reduce((sum,p) => sum + p.length, 0) === [690,245,258,306][i])
    requireStep(expected.tables.size === (i ? 10 : 24) && expected.constraints.length === (i ? 58 : 95) &&
      expected.indexes.length === (i ? 14 : 42) && expected.triggers.length === (i ? 0 : 40))
    for (const id of Object.keys(m2Catalog)) requireStep(programs.build.filter(s => s.id === id &&
      s.canonical === m2CatalogDigests[id]).length === 1)
    requireStep(m2ProgramOwner(programs.build) === undefined && m2ProgramOwner(Object.freeze([...programs.build])) === undefined)
    passed.push('cycles-' + instance)
  }
  for (const [name, expected] of Object.entries({
    index: [['table','primary','t']], constraint: [['table','primary','p']],
    trigger: [['table','trigger','f']], relation: [['table','r']],
    role: [['role','f']], membership: [['member','role','grantor','f']],
    acl: [['table','column','grantor','reader','SELECT','f']],
  })) {
    const second = ['another','object','r']
    compareRows(name, [...expected, second].reverse(), [...expected, second])
    rejects(name + '-extra', () => compareRows(name, [...expected, second], expected))
    rejects(name + '-missing', () => compareRows(name, [], expected))
    rejects(name + '-duplicate', () => compareRows(name, [...expected,...expected], expected))
    rejects(name + '-field-drift', () => compareRows(name, [expected[0].slice(0,-1).concat('changed')], expected))
  }
  const a = ['table','column','grantor','reader','SELECT','f']
  rejects('acl-wrong-grantor', () => compareRows('acl', [[...a.slice(0,2),'othergrantor',...a.slice(3)]], [a]))
  rejects('acl-wrong-grant-option', () => compareRows('acl', [[...a.slice(0,-1),'t']], [a]))
  const predicate = checkExpression("CHECK (x IN ('a','b') AND (y IS NULL OR z > 0))", schema)
  requireStep(same(predicate, checkExpression("CHECK (((x = ANY (ARRAY['a'::text,'b'::text])) AND ((y IS NULL) OR (z > 0))))", schema)))
  requireStep(!same(predicate, checkExpression("CHECK ((x IN ('a','b') AND y IS NULL) OR z > 0)", schema)))
  passed.push('constraint-precedence')
  for (const fault of ['E_UNKNOWN','E_TIMEOUT','E_PROTOCOL']) {
    const controller = instanceControl('004', 0)
    const sent = [0,0], replies = []
    controller.attach(() => { replies.push(1); return { generation: 1, sent: sent[0] } })
    controller.attach(() => { replies.push(2); return { generation: 2, sent: sent[1] } })
    requireStep(controller.open())
    controller.stop({ code: fault, generation: 1, ordinal: null, at: 1 })
    if (controller.open()) sent[1]++
    controller.stop({ code: 'E_ASSERT', generation: 2, ordinal: 5, at: 2 })
    requireStep(same(replies,[1,2]) && same(sent,[0,0]) && !controller.open() &&
      controller.evidence.stops.length === 1 && controller.evidence.stops[0].code === fault)
    rejects('control-late-' + fault, () => controller.attach(() => null))
  }
  return passed
}
