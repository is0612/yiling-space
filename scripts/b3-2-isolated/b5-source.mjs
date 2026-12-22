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
