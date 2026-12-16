// A6 isolated SQL assembly. R2 §2.2.1 explicitly incorporates the exact DDL appendix.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const reviews = 'docs/reviews/'
const inputs = {
  plan: [reviews + '2026-12-16-B3-2-第二阶段第五批5B-2-A6九表Reader实施方案-v0.3.md', '29d6c6c3e7c2a7e9ad41218e52e303a03542f64c'],
  contract: [reviews + '2026-12-15-B3-2-第二阶段第五批5B-SAVEPOINT-RELEASE实施方案-v0.4.md', '78803f4c9615d418727ed921a71c0126291dc762'],
  r2: [reviews + 'B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md', '2887c9a25b6abd5394c86e67155bc286b9dd3db5'],
  design: [reviews + '2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md', '973999955df053b02ecc261135ed951fcd015fd7'],
  ddl: [reviews + '2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md', 'ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87'],
  base: ['prisma/b3-2-isolated/migrations/20261208231500_coordination_foundation/migration.sql', 'd01a9d56f101cee64fa66480e2f4eca4cac1fb45'],
  probe: ['scripts/test-b32-5b-runtime.mjs', '464e2bef0117361a681791c043cae042383e34e3'],
}
const sha = text => createHash('sha256').update(text).digest('hex')
const roles = { T: 'b3_2_table_owner', W: 'b3_2_writer', L: 'b3_2_migrator', O: 'b3_2_stage2_ordinary_fixture', M: 'b3_2_stage2_fixture' }
const { T, W, L, O, M } = roles
const helper = 'b3_2_ordinary_scope_helper'
const gate = 'b32_proof_commit_gate'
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

function frozen(manifest) {
  const lines = {}
  for (const [source, [path, blob]] of Object.entries(inputs)) {
    const text = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
    assert.equal(createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex'), blob, path)
    manifest.sources[source] = { path, blob, sha256: sha(text) }
    lines[source] = ['', ...text.split('\n')]
  }
  function take(source, start, end = start) {
    const sql = lines[source].slice(start, end + 1).join('\n')
    assert.ok(sql && !sql.includes('~~~'))
    manifest.fragments.push({ source, start, end, sha256: sha(sql) })
    return sql
  }
  function block(source, fence) {
    assert.equal(lines[source][fence], '~~~sql')
    const end = lines[source].indexOf('~~~', fence + 1)
    assert.ok(end > fence)
    return take(source, fence + 1, end - 1)
  }
  return { take, r: n => block('r2', n), d: n => block('ddl', n) }
}

// v0.4 §9.1. Insert before the specified original R2 line, without adding a SELECT.
const events = {
  383: 'scope_read_enter', 412: 'scope_read_done', 5730: 'gate_enter', 5894: 'gate_head_source_ok',
  5908: 'gate_3_empty', 5911: 'gate_4_phase_check', 5915: 'gate_5_seal_read', 6014: 'gate_5_decl_count_mismatch',
  6158: 'gate_6_enter', 6192: 'gate_6_evidence_missing', 6254: 'gate_6_scope_check',
  6260: 'gate_6_scope_mismatch', 6262: 'gate_6_scope_pass', 6348: 'gate_7_enter',
  6363: 'gate_7_read_finalization', 6378: 'gate_7_count_main', 6383: 'gate_7_count_alt',
  6394: 'gate_7_read_main', 6399: 'gate_7_read_alt', 6433: 'gate_7_count_deleted_main',
  6438: 'gate_7_count_deleted_alt', 6452: 'gate_done',
}
export function notices(proofOid) {
  return [5730, 5894, 5911, 5915, 6158, 6254, 383, 412, 6262, 6348, 6363, 6378, 6394, 6452]
    .map(n => n < 500 ? `${events[n]} read t t` : `${events[n]} ${proofOid} t t t f`)
}
function instrument(text, start, manifest) {
  const inserted = []
  const sql = text.split('\n').map((line, i) => {
    const n = start + i
    const tag = events[n]
    if (!tag) return line
    const notice = n < 500
      ? `  RAISE NOTICE '${tag} read % %', current_user = '${T}', session_user = '${O}';\n`
      : `  RAISE NOTICE '${tag} % % % % %', TG_RELID, (TG_RELID = 'public.${proof}'::pg_catalog.regclass AND TG_NAME = '${gate}' AND TG_OP = 'INSERT' AND TG_WHEN = 'AFTER' AND TG_LEVEL = 'ROW' AND TG_NARGS = 0 AND pg_catalog.pg_trigger_depth() = 1), current_user = '${W}', session_user = '${O}', session_user = '${M}';\n`
    inserted.push(notice)
    manifest.events.push({ n, tag, notice })
    return notice + line
  }).join('\n')
  assert.equal(inserted.reduce((s, notice) => s.replace(notice, ''), sql), text)
  return sql
}

function formal({ r, take }) {
  const range = (a, b) => take('r2', a, b)
  return [
    r(328), r(430), ...[491, 833, 2411, 3346, 5663, 6945, 7049, 7121, 7319, 7454].map(r),
    ...[1621, 1840, 2857, 3959, 4314, 4706, 5174].map(r), range(6635, 6673), r(6714),
    r(749), r(1505), range(2822, 2823), range(3891, 3892), range(6462, 6463), range(7580, 7584),
    r(756), r(1520), range(2825, 2848), range(3894, 3917), range(7551, 7577), range(7586, 7618),
    ...[1780, 1790, 2330, 2340, 3262, 3272, 4614, 5540].map(r),
    range(6675, 6693), r(6907), range(6465, 6495),
  ].join('\n')
}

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
    assert.equal(columns[name].length, values.length)
    return `INSERT INTO public.${name} (${quoted(columns[name])}) VALUES (${values.join(', ')});\n${one}`
  }
  const empty = name => `EXISTS (SELECT FROM public.${name})`
  const verify = Object.entries(rows).map(([name, values]) => {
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
    verify, 'RETURN v_proof_id;', footer('build_ordinary_gate_fixture'),
    header('append_extra_plan', 'void'),
    `SELECT p.id INTO v_proof_id FROM public.${proof} p WHERE p."backendPid"=v_backend_pid AND p."transactionId"=v_transaction_id;`,
    check(`NOT FOUND OR ${empty(operations)} OR ${empty(main + '_alt')}`), fixed, hashPlan, verify,
    insert(plan, item(2, second)), "RAISE NOTICE 'mirror_append_one';", footer('append_extra_plan'),
  ].join('\n')
}

export function buildA6Source({ scenario, schema, readerSchema }) {
  assert.ok(['O', 'M', 'F2'].includes(scenario))
  for (const id of [schema, readerSchema]) {
    assert.match(id, /^(?!pg_)[a-z][a-z0-9_]{7,62}$/)
  }
  assert.notEqual(schema, readerSchema)
  const mirror = scenario === 'F2'
  const manifest = { scenario, schema, readerSchema, sources: {}, fragments: [], events: [], mapping: {}, differences: [] }
  const src = frozen(manifest)
  const { take, d, r } = src
  const base = (a, b) => take('base', a, b)
  const foundation = mirror
    ? [base(6), base(15, 41), base(227, 236), base(310, 311), base(319)].join('\n')
    : [base(6, 236), base(239, 324), base(326, 390)].join('\n')
  const wSelect = Object.fromEntries(take('r2', 7864, 7872).split('\n').map(line => {
    const [, name, fields] = line.split('|').map(s => s.trim())
    return [name, fields.split(', ')]
  }))
  const columns = { ...wSelect, [operations]: [...base(23, 38).matchAll(/^ +"(\w+)"/gm)].map(m => m[1]).concat('initiatorLoginRole', 'commitProofId') }
  assert.deepEqual(Object.values(columns).map(a => a.length), [18, 13, 16, 6, 11, 10, 3, 3, 3])
  const seed = d(405)
  const sql = [
    `CREATE SCHEMA ${schema} AUTHORIZATION ${T}; CREATE SCHEMA ${readerSchema} AUTHORIZATION ${T};`,
    `SET LOCAL ROLE ${T}; SET LOCAL search_path = pg_catalog, ${schema};`,
    `REVOKE ALL ON SCHEMA ${schema}, ${readerSchema} FROM PUBLIC;`,
    `GRANT USAGE ON SCHEMA ${schema} TO ${mirror ? O : `${L}, ${O}, ${M}`};`,
    foundation, take('ddl', 39, 42),
    `DO $empty$ BEGIN IF EXISTS (SELECT FROM public.${operations}) OR EXISTS (SELECT FROM public.${proof}) THEN RAISE EXCEPTION 'A6 nonempty foundation'; END IF; END $empty$;`,
    ...(mirror ? [] : [r(247)]), d(63), d(95),
  ]
  for (const [i, fence] of [117, 245, 272, 323, 366, 421, 437].entries()) {
    sql.push(d(fence), take('ddl', 624 + i * 2, 625 + i * 2))
  }
  sql.push(d(459), d(530))
  const revoke = []
  const originals = {}
  if (mirror) {
    sql.push(`REVOKE SELECT ON public.${proof}, public.${operations}, public.egress_fixed_gate FROM ${L};`)
    originals[helper] = r(328)
    const gateSql = originals[gate] = r(5663)
    // Derive only columns actually referenced by the gate for each static alias.
    for (const [name, alias] of Object.entries({ [operations]: 'operation', [proof]: 'proof', [plan]: 'plan', [seal]: 'seal', [consumption]: 'consumption', [finalization]: 'finalization', [registry]: 'registry', [main]: 'target', [main + '_alt']: 'target' })) {
      wSelect[name] = columns[name].filter(col => gateSql.includes(`${alias}."${col}"`))
      assert.ok(wSelect[name].length)
      const privilege = `SELECT (${quoted(wSelect[name])}) ON public.${name}`
      sql.push(`GRANT ${privilege} TO ${W};`)
      revoke.push(`REVOKE ${privilege} FROM ${W};`)
    }
    sql.push(seed, instrument(originals[helper], 329, manifest), r(430), constructors(src, columns, seed),
      instrument(gateSql, 5664, manifest), r(247), take('r2', 6462, 6463),
      `DO $owner$ BEGIN IF (SELECT proowner FROM pg_catalog.pg_proc WHERE oid='public.${gate}()'::pg_catalog.regprocedure) IS DISTINCT FROM '${W}'::pg_catalog.regrole::oid THEN RAISE EXCEPTION 'gate owner'; END IF; END $owner$;`,
      take('r2', 6465, 6495))
    revoke.push(`REVOKE EXECUTE ON FUNCTION public.${helper}(uuid) FROM ${W};`)
    manifest.differences.push('v0.4 §7 gate-only mirror, T constructors, W read columns', 'v0.4 §9.1 fixed NOTICE insertions')
  } else {
    sql.push(d(644), d(693), d(761), seed, formal(src))
  }
  sql.push(take('r2', 256, 257), 'RESET ROLE;')
  const map = text => text.replaceAll('public.', `${schema}.`).replaceAll('ON SCHEMA public ', `ON SCHEMA ${schema} `)
  const token = "TG_TABLE_SCHEMA IS DISTINCT FROM 'public'"
  const replacement = `TG_TABLE_SCHEMA IS DISTINCT FROM '${schema}'`
  const raw = sql.join('\n')
  assert.equal(raw.split(token).length - 1, mirror ? 0 : 1)
  if (!mirror) manifest.differences.push({ token, replacement, count: 1 })
  const setup = map(raw.replace(token, replacement))
  assert.doesNotMatch(setup, /\bpublic\.|ON SCHEMA public\b/)
  manifest.schemaTokens = [
    { token: 'public.', replacement: `${schema}.`, count: raw.split('public.').length - 1 },
    { token: 'ON SCHEMA public ', replacement: `ON SCHEMA ${schema} `, count: raw.split('ON SCHEMA public ').length - 1 },
  ]
  assert.equal((setup.match(/^CREATE FUNCTION /gm) ?? []).length, mirror ? 4 : 24)
  assert.equal((setup.match(/^ALTER FUNCTION /gm) ?? []).length, mirror ? 1 : 9)
  assert.equal((setup.match(/^CREATE (?:CONSTRAINT )?TRIGGER /gm) ?? []).length, mirror ? 1 : 16)
  for (const [, name] of raw.matchAll(/public\."?(\w+)/g)) manifest.mapping[`public.${name}`] = `${schema}.${name}`
  const bodies = Object.fromEntries([...setup.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION \w+\.(\w+)\([^$]*?AS (\$\w*\$)([\s\S]*?)\2;/gm)]
    .map(([, name, , body]) => [name, body]))
  assert.equal(Object.keys(bodies).length, mirror ? 4 : 24)
  if (mirror) {
    assert.equal(manifest.events.length, Object.keys(events).length)
    manifest.originalBodies = {}
    for (const [name, definition] of Object.entries(originals)) {
      const expected = map(definition).split('$function$')[1]
      const original = manifest.events.reduce((s, event) => s.replace(map(event.notice), ''), bodies[name])
      assert.equal(original, expected)
      manifest.originalBodies[name] = sha(original)
    }
    manifest.originalBodies.append_extra_plan = sha(bodies.append_extra_plan.replace("RAISE NOTICE 'mirror_append_one';\n", ''))
    manifest.originalBodies.build_ordinary_gate_fixture = sha(bodies.build_ordinary_gate_fixture)
  }
  const revokeMirror = mirror ? map([`SET LOCAL ROLE ${T};`, ...revoke, 'RESET ROLE;'].join('\n')) : ''
  // W needs schema lookup only until it drops its own gate. Keep the helper
  // present across the USAGE revoke so EXECUTE can be measured by OID twice.
  const dropMirrorGate = mirror ? `SET LOCAL ROLE ${T}; DROP TRIGGER ${gate} ON ${schema}.${proof} RESTRICT;
    SET LOCAL ROLE ${W}; DROP FUNCTION ${schema}.${gate}() RESTRICT;
    SET LOCAL ROLE ${T}; REVOKE USAGE ON SCHEMA ${schema} FROM ${W}; RESET ROLE;` : ''
  const dropMirrorFunctions = mirror ? `SET LOCAL ROLE ${T}; DROP FUNCTION ${schema}.${helper}(uuid),
    ${schema}.build_ordinary_gate_fixture(), ${schema}.append_extra_plan() RESTRICT; RESET ROLE;` : ''
  const tables = [...setup.matchAll(/^CREATE TABLE (\w+\."?\w+"?)/gm)].map(m => m[1])
  const types = [...setup.matchAll(/^CREATE TYPE (\w+\."\w+")/gm)].map(m => m[1])
  assert.equal(tables.length, mirror ? 10 : 24)
  const cleanup = [`SET LOCAL ROLE ${T};`, `DROP TABLE ${tables.reverse().join(', ')} RESTRICT;`]
  if (!mirror) {
    const writers = new Set([...setup.matchAll(/^ALTER FUNCTION \w+\.(\w+)/gm)].map(m => m[1]))
    for (const owner of [W, T]) {
      const names = Object.keys(bodies).filter(n => writers.has(n) === (owner === W))
      cleanup.push(`SET LOCAL ROLE ${owner}; DROP FUNCTION ${names.map(n => `${schema}.${n}`).join(', ')} RESTRICT;`)
    }
  }
  cleanup.push(`DROP TYPE ${types.join(', ')} RESTRICT; DROP SCHEMA ${schema} RESTRICT; RESET ROLE;`)
  const ordinarySql = `SELECT ${schema}.b3_2_ordinary_proof_head_fixture('${targetsText}'::pg_catalog.jsonb)`
  manifest.setupSha256 = sha(setup)
  manifest.cleanupSha256 = sha(cleanup.join('\n'))
  manifest.revokeMirrorSha256 = sha(revokeMirror)
  manifest.dropMirrorGateSha256 = sha(dropMirrorGate)
  manifest.dropMirrorFunctionsSha256 = sha(dropMirrorFunctions)
  manifest.bodies = Object.fromEntries(Object.entries(bodies).map(([name, body]) => [name, sha(body)]))
  manifest.wSelect = wSelect
  return { schema, readerSchema, scenario, setup, cleanup: cleanup.join('\n'), revokeMirror, dropMirrorGate, dropMirrorFunctions,
    bodies, manifest, columns, roles, ordinarySql, targetsText, wSelect, helper, gate, notices }
}
