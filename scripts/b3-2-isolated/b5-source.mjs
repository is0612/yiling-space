// M0 §10. Use only the indexed single statements, never execute a document block.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const inputs = {
  B: ['prisma/b3-2-isolated/migrations/20261208231500_coordination_foundation/migration.sql', 'd01a9d56f101cee64fa66480e2f4eca4cac1fb45'],
  D: ['docs/reviews/2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md', 'ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87'],
  R: ['docs/reviews/B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md', '2887c9a25b6abd5394c86e67155bc286b9dd3db5'],
  M0: ['docs/reviews/2026-12-21-B3-2-第二阶段第五批5B-4-M0静态核对与收尾记录.md', 'fabe8dbf2aad83c459930b13d5235f1f78146f8a'],
}
const hash = text => createHash('sha256').update(text).digest('hex')
export const frozenFiles = Object.freeze(Object.fromEntries(Object.values(inputs)))
function verify(ok, id) {
  if (!ok) throw new Error('E_SOURCE_' + id)
}
function sources() {
  const files = {}
  for (const [key, [file, blob]] of Object.entries(inputs)) {
    const raw = readFileSync(new URL('../../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    verify(createHash('sha1').update('blob ' + Buffer.byteLength(raw) + '\0').update(raw).digest('hex') === blob, key)
    files[key] = ['', ...raw.split('\n')]
  }
  return files
}
const normalize = sql => sql.replaceAll('public.', 's0.').replaceAll('ON SCHEMA public ', 'ON SCHEMA s0 ')
  .replace("TG_TABLE_SCHEMA IS DISTINCT FROM 'public'", "TG_TABLE_SCHEMA IS DISTINCT FROM 's0'")
function body(sql) {
  const match = /\bAS\s+(\$\w*\$)([\s\S]*?)\1/iu.exec(sql)
  return match ? hash(match[2]) : '-'
}

// M2 management commands use the same frozen dictionary as the M1 registry.
// Read the indexed data, never import an executable test entry point.
export function managementTemplates() {
  const { M0 } = sources()
  const index = new Map()
  for (const row of M0.slice(253, 471)) {
    const [id, roles, states, terminal, count, params, digest, text] = row.split('\t')
    const sql = text.replaceAll('\\n', '\n')
    const types = Object.freeze(params === '-' ? [] : params.split(','))
    verify(!index.has(id) && hash(sql) === digest && types.length === Number(count) && !sql.includes(';'), 'DICTIONARY')
    index.set(id, Object.freeze({ id, roles, states, terminal, types, sql, hash: digest }))
  }
  verify(index.size === 218, 'DICTIONARY')
  return index
}

export function frozenStatements() {
  const files = sources()
  const index = new Map()
  for (const row of files.M0) {
    const [id, role, tag, digest, fn] = row.split('\t')
    const range = /^([BDR])(\d+)-(\d+)$/u.exec(id)
    if (!range || !fn) continue
    const [, file, first, last] = range
    const raw = files[file].slice(+first, +last + 1).join('\n')
    const sql = normalize(raw)
    verify(!index.has(id) && hash(sql) === digest, id)
    verify(fn === '-' || body(raw) === fn, id + '_BODY')
    index.set(id, { id, role, tag, sql, digest, fn, source: hash(raw), normalizedBody: body(sql) })
  }
  verify(index.size === 257, 'COUNT')
  return index
}


// M0 §10 pins the constructor expansion to A6 lines 17–34 and 102–161.
const T = 'b3_2_table_owner', W = 'b3_2_writer', O = 'b3_2_stage2_ordinary_fixture'
const mainId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const key = `v1:uuid:${mainId}`
const second = 'v1:uuid:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const logical = 'synthetic_protected_rows'
const targetsText = `[{"rowId": "${key}", "action": "INSERT", "tableId": "${logical}"}]`
const proof = 'egress_private_transaction_proofs'
const plan = 'egress_private_write_set_items'
const seal = 'egress_private_write_set_seals'
const consumption = 'egress_private_write_consumptions'
const finalization = 'egress_private_write_finalizations'
const operations = 'egress_management_operations'
const main = 'b32_synthetic_protected_rows'
const registry = 'b3_2_version_registry'
const quoted = names => names.map(name => `"${name}"`).join(', ')
function constructors({ take }, columns, seed) {
  const reject = "RAISE EXCEPTION USING ERRCODE='PZ002', MESSAGE='plan_state';"
  const check = condition => `IF ${condition} THEN ${reject} END IF;`
  const one = `GET DIAGNOSTICS affected = ROW_COUNT; ${check('affected <> 1')}`
  const header = (name, type) => `CREATE FUNCTION public.${name}() RETURNS pg_catalog.${type}
LANGUAGE plpgsql SECURITY DEFINER VOLATILE PARALLEL UNSAFE CALLED ON NULL INPUT
SET search_path = pg_catalog, pg_temp AS $function$
DECLARE
  v_proof_id uuid; affected bigint; v_plan_items jsonb; v_plan_digest bytea; v_seal_input jsonb;
  v_phase text := 'ORDINARY'; v_operation_id uuid := NULL; v_backend_pid int; v_transaction_id xid8;
  v_session_role text := session_user; v_writer_role text := '${W}'; v_proof_schema_version int := 1;
  v_row_id_encoding_version int := 1; v_seal_digest_algorithm_version int := 1; v_plan_count bigint := 1;
  stamp timestamptz; v_targets jsonb := '${targetsText}';
BEGIN
  IF current_user <> '${T}' THEN RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='identity_context'; END IF;
  IF session_user <> '${O}' THEN RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='session_not_allowed'; END IF;
  IF pg_catalog.pg_trigger_depth() <> 0 THEN RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='identity_context'; END IF;
  v_backend_pid := pg_catalog.pg_backend_pid(); v_transaction_id := pg_catalog.pg_current_xact_id();
  stamp := pg_catalog.transaction_timestamp();`
  const footer = name => `END;
$function$;
REVOKE ALL ON FUNCTION public.${name}() FROM PUBLIC, ${T};`
  const fixed = check(`(SELECT count(*) FROM public.egress_fixed_gate WHERE id=1) <> 1
    OR (SELECT count(*) FROM public.${registry}) <> 6
    OR EXISTS (SELECT * FROM public.${registry} EXCEPT ${seed.slice(seed.indexOf('VALUES'), -1)})`)
  const digest = id => `pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_object(
    'tableId','${logical}','rowId','${id}','payload','{}'::jsonb)::text,'UTF8'))`
  const item = (ordinal, id) => ['v_proof_id', ordinal, `'${logical}'`, "'INSERT'", `'${id}'`, 'NULL', 'false', 1,
    'NULL', 'NULL', `'${id}'`, digest(id), 1, 1, 1, "'{}'::jsonb"]
  const rows = {
    [proof]: ['v_proof_id', 'v_backend_pid', 'v_transaction_id', 'NULL', 'v_phase', 'v_session_role', 'v_writer_role', 'stamp', 1, 1, 1, 1, 'v_targets'],
    [plan]: item(1, key),
    [seal]: ['v_proof_id', 1, 'v_plan_digest', 1, 1, 'stamp'],
    [main]: [`'${mainId}'`, "'{}'::jsonb", 1],
    [consumption]: ['v_proof_id', 1, `'${logical}'`, `'${key}'`, "'INSERT'", 'NULL', 'NULL', digest(key), 1, 1, 'stamp'],
    [finalization]: ['v_proof_id', 1, `'${logical}'`, `'${key}'`, "'INSERT'", digest(key), 'true', 1, 1, 'stamp'],
  }
  function insert(name, values = rows[name]) {
    verify(columns[name].length === values.length, 'COLUMNS')
    return `INSERT INTO public.${name} (${quoted(columns[name])}) VALUES (${values.join(', ')});\n${one}`
  }
  const empty = name => `EXISTS (SELECT FROM public.${name})`
  const checks = Object.entries(rows).map(([name, values]) => {
    const equal = columns[name].map((col, i) => `p."${col}" IS NOT DISTINCT FROM ${values[i]}`).join(' AND ')
    return check(`(SELECT count(*) FROM public.${name}) <> 1 OR NOT EXISTS (SELECT FROM public.${name} p WHERE ${equal})`)
  }).join('\n')
  const hashPlan = take('r2', 2734, 2784)
  const mirror = sql => sql.replaceAll('b32_a5_probe.', 'public.')
  const head = mirror(take('r2', 9694, 9703)).replace('$1', 'v_operation_id').replace('$2', 'v_phase')
    .replace('$3', 'v_targets').replace('RETURNING "id";', 'RETURNING "id" INTO v_proof_id;')
  return [header('build_ordinary_gate_fixture', 'uuid'), mirror(take('r2', 9677, 9684)),
    check(Object.keys(columns).filter(name => name !== registry).map(empty).join(' OR ')), fixed,
    head, one, insert(plan), hashPlan, insert(seal), insert(main), insert(consumption), insert(finalization),
    checks, 'RETURN v_proof_id;', footer('build_ordinary_gate_fixture'),
    header('append_extra_plan', 'void'),
    `SELECT p.id INTO v_proof_id FROM public.${proof} p WHERE p."backendPid"=v_backend_pid AND p."transactionId"=v_transaction_id;`,
    check(`NOT FOUND OR ${empty(operations)} OR ${empty(main + '_alt')}`), fixed, hashPlan, checks,
    insert(plan, item(2, second)), "RAISE NOTICE 'mirror_append_one';", footer('append_extra_plan'),
  ].join('\n')
}

function mirrorSources(files) {
  const take = (file, a, b) => files[file === 'r2' ? 'R' : file].slice(a, b + 1).join('\n')
  const columns = Object.fromEntries(take('R', 7864, 7872).split('\n').map(line => {
    const [, name, fields] = line.split('|').map(s => s.trim())
    return [name, fields.split(', ')]
  }))
  columns[operations] = [...take('B', 23, 38).matchAll(/^ +"(\w+)"/gmu)].map(m => m[1]).concat('initiatorLoginRole', 'commitProofId')
  verify(Object.values(columns).map(c => c.length).join() === '18,13,16,6,11,10,3,3,3', 'WIDTH')
  const raw = normalize(constructors({ take }, columns, take('D', 406, 414)))
  const [Build, acl, AppendEvent, AppendACL] = raw.split(/\n(?=REVOKE ALL ON FUNCTION|CREATE FUNCTION)/u)
  const marker = "RAISE NOTICE 'mirror_append_one';\n"
  const Append = AppendEvent.replace(marker, '')
  const result = { Build, BuildACL: acl, Append, AppendACL, AppendEvent }
  for (const [name, sql] of Object.entries(result)) {
    const expected = name.endsWith('ACL') ? 'REVOKE ' + hash(sql)
      : 'CREATE FUNCTION ' + Buffer.byteLength(sql) + ' ' + hash(sql) + ' ' + body(sql)
    verify(files.M0.includes(name + ' ' + expected), name)
  }
  return result
}

function eventLine(name, format) {
  if (format === 'H') return "  RAISE NOTICE '" + name + " read % %', current_user = '" + T + "', session_user = '" + O + "';"
  if (format === 'G') return "  RAISE NOTICE '" + name + " % % % % %', TG_RELID, (TG_RELID = 's0.egress_private_transaction_proofs'::pg_catalog.regclass AND TG_NAME = 'b32_proof_commit_gate' AND TG_OP = 'INSERT' AND TG_WHEN = 'AFTER' AND TG_LEVEL = 'ROW' AND TG_NARGS = 0 AND pg_catalog.pg_trigger_depth() = 1), current_user = 'b3_2_writer', session_user = 'b3_2_stage2_ordinary_fixture', session_user = 'b3_2_stage2_fixture';"
  if (format === 'N') return "  RAISE NOTICE '" + name + "';"
  verify(format === 'E', 'FORMAT')
  const execute = name.startsWith('execute_')
  const table = execute ? 'v_plan."tableId"' : 'TG_TABLE_NAME'
  const prefix = execute ? '' : 'b32_'
  const result = name === 'execute_row_count' ? "CASE v_affected_rows WHEN 1 THEN 'one' WHEN 0 THEN 'zero' ELSE 'unexpected' END" : "'one'"
  return "  RAISE NOTICE '" + name + " % % %', " + (execute ? 'v_plan."ordinal"' : '1') + ', ' + result +
    ', CASE ' + table + " WHEN '" + prefix + logical + "' THEN 'main' WHEN '" + prefix + logical + "_alt' THEN 'alt' ELSE 'unexpected' END;"
}

export function auditLayers() {
  const files = sources()
  const index = frozenStatements()
  const events = []
  for (const row of files.M0) {
    const [n, name, at, format, digest] = row.split('\t')
    if (!/^\d+$/u.test(n) || !/^[<+=]\d+$/u.test(at)) continue
    const line = Number(at.slice(1))
    verify(hash(files.R[line]) === digest, 'ANCHOR_' + n)
    if (at.startsWith('=')) continue
    events.push({ number: +n, name, at, line: line + Number(at.startsWith('+')), addition: eventLine(name, format) })
  }
  verify(events.length === 32 && new Set(events.map(e => e.line)).size === 32, 'EVENTS')
  const gate = index.get('R5664-6454').sql
  const removed = files.R.slice(6257, 6259).join('\n')
  const replacement = '    WHERE scope.proof_xmin IS DISTINCT FROM scope.proof_xmin'
  const c5 = gate.replace(removed, replacement)
  verify(hash(c5) === 'e45c0592ce04c8a2603897aba829b6bffc029029dcdd0b514e004da7d0210ebd' &&
    c5.replace(replacement, removed) === gate, 'C5')
  const edge = normalize(files.R.slice(4615, 4626).join('\n'))
  verify(files.M0.includes('E-parent ' + hash(edge)), 'EDGE')
  const fixtures = ['EDGE0', 'EDGE1'].map(id => {
    const sql = files.M0.find(line => line.startsWith(id + '\t')).split('\t').at(-1)
    const child = sql + '\n' + edge
    verify(files.M0.includes(id + ' ' + hash(child)), id)
    return { id, at: 4615, sql, parent: hash(edge), digest: hash(child) }
  })
  function derive(group, parentC5 = false) {
    const changes = []
    for (const { id, sql } of index.values()) {
      if (!id.startsWith('R')) continue
      const [a, b] = id.slice(1).split('-').map(Number)
      const edits = group.filter(e => e.line >= a && e.line <= b)
      if (!edits.length) continue
      const parent = parentC5 && sql === gate ? c5 : sql
      const lines = parent.split('\n')
      for (const edit of edits.toSorted((x, y) => y.line - x.line)) {
        const offset = edit.line - a - Number(parentC5 && sql === gate && edit.line > 6258)
        lines.splice(offset, 0, edit.addition)
      }
      const child = lines.join('\n')
      const restored = edits.reduce((s, e) => s.replace(e.addition + '\n', ''), child)
      verify(restored === parent && body(child) !== '-', id)
      changes.push({ id, parent: hash(parent), digest: hash(child), before: body(parent), after: body(child), edits, child })
    }
    verify(changes.flatMap(c => c.edits).length === group.length, 'LAYER')
    return changes
  }
  const common = derive(events.slice(0, 22))
  const special = derive(events.slice(26))
  const combined = derive([...events.slice(0, 22), ...events.slice(26)])
  verify(combined.length === common.length + special.length &&
    combined.every(c => [...common, ...special].some(s => s.id === c.id && s.child === c.child)), 'UNION')
  return { common, special, combined, fixtures, prepare: derive(events.slice(22, 26)),
    c5: { removed, replacement, parent: hash(gate), digest: hash(c5), after: body(c5), event: derive(events.slice(0, 22), true) },
    mirror: mirrorSources(files) }
}

const m3Names = 'A B C1 C2 C3-rollback C3-release C4 C5 D-rollback D-no-rollback E-main E-alt E-positive-main E-positive-alt F1 F2 F-extra 5B-M'.split(' ')
const gateId = 'R5664-6454'
const mirrorIds = 'B6-6 B15-19 B22-41 B227-236 B310-310 B311-311 B319-319'.split(' ')
const constructorsIds = ['Build', 'BuildACL', 'Append', 'AppendACL']
const nine = Array.from({ length: 9 }, (_, i) => i + 1)
const series = prefix => nine.map(i => prefix + i)
const catalogIds = 'CAT_attributes CAT_labels CAT_locale CAT_mirrorRelations CAT_mirrorFunctions CAT_mirrorTriggers TR CK IX ACL PR ACL:reader PR:reader'.split(' ')

// Independent LF child digests pin the output, including whitespace and notice payloads.
const eventDigests = {
  'R329-413': '6bf95bf8226b5e4f920e41eb2b547419490bb8464f756823e2e1ee7117001d99',
  [gateId]: '26f314a72acfc2c3eb1b6302a454b005695ec50d56268c84c727bb5a36052227',
  C5: 'ef0f5229519be2058e215af975a88f1ecd003072e899713deb5bb39cd3da131b',
  'R3347-3883': '1b135172e2b11cffa8201c59f5fca1eba054f40a7912a233701050f2df48fb2a',
  'R3960-4307': '5d80e0f127e8687353414b7503aea6902f47c968f32addee31f607c8f3b97b1e',
  'R4707-5167': '21295568ace07ea6730c094df37ba95070ef22fccb1591b995868787d6bfe84d',
  'R834-1498': '6b38a265291a2840d1f44fa38444796695a289e55c63bda06d0af556f37839b0',
}

function m3Plan(scenario, index) {
  verify(m3Names.includes(scenario), 'SCENARIO')
  const ids = [...index.keys()], isMirror = scenario === 'F2'
  const edge = scenario.startsWith('E-') ? Number(scenario.endsWith('-alt')) : null
  const login = scenario === '5B-M' ? 'M' : 'O'
  const bounded = list => list.flatMap(id => ['SET', 'RESET'].includes(index.get(id).tag) ? ['BD', id, 'BD'] : [id])
  const grantWriter = bounded(ids.slice(253, 255)), revokeCreate = bounded(ids.slice(255))
  const setup = ['B', 'BD', 'NS', 'NR', 'BD', 'RT', 'BD', 'PATH0', 'PUB']
  const common = ['D39-42', 'EMPTY', ...isMirror ? [] : grantWriter, ...ids.slice(66, 100)]
  const ddl = isMirror ? ['GSO', ...mirrorIds, ...common, 'RL', ...series('WG'), 'D406-414',
    ...ids.slice(122, 126), ...constructorsIds, gateId, ...grantWriter, 'R6462-6463', ...bounded(ids.slice(243, 253))]
    : ['GSL', ...ids.slice(0, 65), ...common, ...ids.slice(100, 122), ...bounded(ids.slice(122, 253))]
  if (edge !== null) {
    const position = ddl.indexOf('R4615-4617'), read = 'V' + (edge + 7)
    verify(position > 0, 'ANCHOR_EDGE')
    ddl.splice(position, 0, 'TR', 'CK', read, 'EDGE' + edge, read)
  }
  const acl = [...managementTemplates().keys()].filter(id => id.startsWith('acl.'))
  const directory = [...catalogIds, ...acl], start = ['B', 'BD', 'RT', 'BD']
  const access = commands => [...start, ...commands, ...directory, 'C']
  const programs = {
    build: [...setup, ...ddl, ...revokeCreate, ...nine.flatMap(i => ['F' + i, 'N' + i]), 'UG' + login, ...directory, 'C'],
    grant: access(series('G' + login)), revoke: access(series('U' + login)),
    cleanup: [...start, 'UR' + login, ...series('Y'), 'DR', 'ABSENT', ...acl, 'C'],
    mirrorGrant: isMirror ? access(['FG0', 'FG1']) : null,
    mirrorRevoke: isMirror ? access(['FU0', 'FU1']) : null,
    mirrorCleanup: isMirror ? [...start, 'FS', ...series('WU'), 'HF', 'DT', 'BD', 'RW', 'BD', 'DG', 'BD', 'RT', 'BD', 'WS', 'DF', ...acl, 'C'] : null,
  }
  verify(programs.build.length === (isMirror ? 149 : edge === null ? 369 : 374) && directory.length === 23, 'PLAN')
  for (const list of Object.values(programs)) if (list) Object.freeze(list)
  return { programs, edge, isMirror }
}

// Replay the registered coordinates forward from the immutable R2 index, independently
// of auditLayers' descending splice algorithm. Check the entire statement, not just AS.
function checkM3Diff(scenario, event, result, index, files, plan) {
  const { statements, fixture, mirror } = result
  const ids = plan.programs.build.filter(id => index.has(id) || constructorsIds.includes(id))
  verify([...statements.keys()].join() === ids.join() && !!mirror === plan.isMirror, 'M3_INDEX')
  const fixtureId = plan.edge === null ? null : 'EDGE' + plan.edge
  verify(fixtureId === null ? fixture === null : fixture?.id === fixtureId && fixture.at === 4615 &&
    fixture.sql === managementTemplates().get(fixtureId).sql && files.M0.includes(fixtureId + ' ' + fixture.digest) &&
    fixture.digest === hash(fixture.sql + '\n' + normalize(files.R.slice(4615, 4626).join('\n'))), 'M3_EDGE')
  const insertions = new Map(), diffs = []
  if (event) for (const row of files.M0.slice(479, 512)) {
    const [n, name, at, format] = row.split('\t')
    if (!(+n <= 22 || (+n >= 23 && +n <= 26 && scenario === 'F1') || (+n >= 28 && +n <= 33 && fixture))) continue
    const line = Number(at.slice(1)) + Number(at.startsWith('+'))
    insertions.set(line, { number: +n, at, addition: eventLine(name, format) })
  }
  for (const [id, item] of statements) {
    const parent = index.get(id)
    verify(item.id === id && item.digest === hash(item.sql) && item.normalizedBody === body(item.sql), 'M3_HASH')
    if (!parent) {
      const key = event && id === 'Append' ? 'AppendEvent' : id
      const label = id.endsWith('ACL') ? 'REVOKE' : 'CREATE FUNCTION'
      const summary = label === 'REVOKE' ? item.digest : `${Buffer.byteLength(item.sql)} ${item.digest} ${item.normalizedBody}`
      verify(item.role === 'T' && item.tag === label && item.sql === mirror[key] && files.M0.includes(`${key} ${label} ${summary}`), 'M3_MIRROR')
      if (key === 'AppendEvent') {
        const plain = item.sql.replace("RAISE NOTICE 'mirror_append_one';\n", '')
        verify(plain === mirror.Append && files.M0.includes(`Append CREATE FUNCTION ${Buffer.byteLength(plain)} ${hash(plain)} ${body(plain)}`), 'M3_APPEND')
        diffs.push({ id, layer: 'mirror-event', parent: hash(plain), digest: item.digest, before: body(plain), after: item.normalizedBody,
          edits: [{ number: 27, at: 'A159', addition: "RAISE NOTICE 'mirror_append_one';" }] })
      }
      continue
    }
    verify(item.role === parent.role && item.tag === parent.tag && item.source === parent.source && item.fn === parent.fn, 'M3_META')
    if (!id.startsWith('R')) { verify(item.sql === parent.sql, 'M3_DDL'); continue }
    const [first, last] = id.slice(1).split('-').map(Number)
    const c5 = scenario === 'C5' && id === gateId
    const output = [], base = [], edits = []
    for (let line = first; line <= last; line++) {
      if (insertions.has(line)) {
        const edit = insertions.get(line)
        output.push(edit.addition); edits.push(edit); insertions.delete(line)
      }
      if (c5 && line === 6258) continue
      const value = c5 && line === 6257 ? '    WHERE scope.proof_xmin IS DISTINCT FROM scope.proof_xmin' : files.R[line]
      output.push(value); base.push(value)
    }
    const plain = normalize(base.join('\n'))
    verify(item.sql === normalize(output.join('\n')), 'M3_DIFF')
    if (c5) diffs.push({ id, layer: 'C5', parent: parent.digest, digest: hash(plain), before: parent.normalizedBody, after: body(plain),
      edits: [{ at: 'R6257-6258', removed: files.R.slice(6257, 6259).join('\n'), addition: base[6257 - first] }] })
    if (edits.length) {
      verify(eventDigests[c5 ? 'C5' : id] === item.digest, 'M3_EVENT')
      diffs.push({ id, layer: edits[0].number <= 22 ? 'common' : scenario === 'F1' ? 'prepare' : 'E',
        parent: hash(plain), digest: item.digest, before: body(plain), after: item.normalizedBody, edits })
    }
  }
  verify(!insertions.size, 'M3_UNUSED')
  return diffs
}

function assembleM3(scenario, event, files, index, layers) {
  verify(typeof event === 'boolean', 'BUILD')
  const plan = m3Plan(scenario, index)
  const mirror = plan.isMirror ? layers.mirror : null
  const fixture = plan.edge === null ? null : layers.fixtures[plan.edge]
  const changes = scenario === 'C5' ? layers.c5.event : fixture ? layers.combined
    : scenario === 'F1' ? [...layers.common, ...layers.prepare] : layers.common
  const statements = new Map()
  for (const id of plan.programs.build) {
    let parent = index.get(id)
    if (mirror && constructorsIds.includes(id)) {
      const sql = mirror[id]
      parent = { id, sql, role: 'T', tag: id.endsWith('ACL') ? 'REVOKE' : 'CREATE FUNCTION', source: hash(sql), fn: body(sql) }
    }
    if (!parent) continue
    let sql = parent.sql
    if (scenario === 'C5' && id === gateId) sql = sql.replace(layers.c5.removed, layers.c5.replacement)
    if (event) sql = id === 'Append' ? mirror.AppendEvent : changes.find(change => change.id === id)?.child ?? sql
    statements.set(id, Object.freeze({ ...parent, sql, digest: hash(sql), normalizedBody: body(sql) }))
  }
  const result = { statements, fixture, mirror }
  const diffs = checkM3Diff(scenario, event, result, index, files, plan)
  const ledger = [...statements.values()].map(({ id, source, digest, normalizedBody }) => [id, source, digest, normalizedBody])
  const evidence = { scenario, event, fixture, diffs, ledger, programDigest: hash(JSON.stringify(plan.programs)) }
  return { ...result, evidence, ...plan.programs }
}

export function buildM3Sources(scenario, event = false) {
  return assembleM3(scenario, event, sources(), frozenStatements(), auditLayers())
}

export function m3ManagementTemplates(scenario, event, schema, reader) {
  verify(typeof schema === 'string' && /^a6_[a-f0-9]{32}$/u.test(schema) &&
    typeof reader === 'string' && /^r6_[a-f0-9]{32}$/u.test(reader), 'SCHEMA')
  const { statements, ...programs } = buildM3Sources(scenario, event)
  const templates = managementTemplates()
  for (const { id, sql, digest, role, tag } of statements.values()) {
    verify(!templates.has(id), 'COLLISION')
    templates.set(id, Object.freeze({ id, sql, hash: digest, roles: role, states: 'TT', terminal: tag, types: Object.freeze([]) }))
  }
  return { ...programs, templates }
}

// No sockets or database commands. Mutate the candidate and recompute its own
// hashes so only the independent coordinate/parent checks can reject the change.
export function auditM3Sources() {
  const files = sources(), index = frozenStatements(), layers = auditLayers()
  const records = [], rejected = []
  function reject(code, run) {
    try { run() } catch (error) {
      verify(error.message === 'E_SOURCE_' + code, 'UNEXPECTED_REJECTION')
      rejected.push(code)
      return
    }
    throw new Error('E_SOURCE_ACCEPTED_' + code)
  }
  for (const scenario of m3Names) {
    const plan = m3Plan(scenario, index)
    const original = assembleM3(scenario, false, files, index, layers)
    const observed = assembleM3(scenario, true, files, index, layers)
    verify(original.evidence.programDigest === observed.evidence.programDigest, 'PAIR')
    const diffs = observed.evidence.diffs.filter(diff => diff.layer !== 'C5')
    const count = scenario.startsWith('E-') ? 28 : scenario === 'F1' ? 26 : scenario === 'F2' ? 23 : 22
    verify(diffs.flatMap(d => d.edits).length === count, 'M3_COORDINATES')
    for (const [id, source] of observed.statements) {
      const base = original.statements.get(id), diff = diffs.find(d => d.id === id)
      verify(diff ? base.digest === diff.parent && source.digest === diff.digest : base.sql === source.sql, 'PAIR_DIFF')
    }
    records.push(original.evidence, observed.evidence)
    function mutation(id, sql, code = 'M3_DIFF') {
      const statements = new Map(observed.statements)
      const item = statements.get(id)
      verify(item && item.sql !== sql, 'INERT_MUTATION')
      statements.set(id, { ...item, sql, digest: hash(sql), normalizedBody: body(sql) })
      reject(code, () => checkM3Diff(scenario, true, { ...observed, statements }, index, files, plan))
    }
    mutation(gateId, original.statements.get(gateId).sql)
    if (scenario === 'C5') mutation(gateId, layers.common.find(d => d.id === gateId).child)
    if (scenario === 'C1') mutation(gateId, layers.c5.event.find(d => d.id === gateId).child)
    if (scenario === 'F1') mutation('R834-1498', index.get('R834-1498').sql)
    if (observed.fixture) {
      const fixture = layers.fixtures[1 - plan.edge]
      reject('M3_EDGE', () => checkM3Diff(scenario, true, { ...observed, fixture }, index, files, plan))
      for (const change of layers.special) mutation(change.id, index.get(change.id).sql)
    }
    if (scenario === 'F2') {
      mutation('Append', layers.mirror.Append, 'M3_MIRROR')
      const statements = new Map(observed.statements)
      statements.set('R834-1498', index.get('R834-1498'))
      reject('M3_INDEX', () => checkM3Diff(scenario, true, { ...observed, statements }, index, files, plan))
    }
  }
  reject('SCENARIO', () => m3Plan('probe1', index))
  reject('BUILD', () => assembleM3('A', 'false', files, index, layers))
  reject('SCHEMA', () => m3ManagementTemplates('A', false, 'public', 'r0'))
  return { instances: records.length, controls: rejected.length, digest: hash(JSON.stringify(records)) }
}
