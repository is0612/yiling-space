import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foundationMigration, isolationPaths } from "./paths.mjs";
import { columns, gate, helper, O, proof, relations } from "./proof-probe-source.mjs";

// Verify the LF Git blobs before using line coordinates or opening any container.
export const verifiedBlobs = [];
export function frozen(file, expected) {
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const blob = createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");
  assert.equal(blob, expected, "ORDINARY frozen source mismatch");
  verifiedBlobs.push(blob);
  const lines = text.split("\n");
  return (first, last = first) => lines.slice(first - 1, last).join("\n");
}

const reviews = new URL("../../docs/reviews/", import.meta.url);
const r = frozen(new URL("B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md", reviews),
  "2887c9a25b6abd5394c86e67155bc286b9dd3db5");
frozen(new URL("2026-12-14-B3-2-第二阶段P0设计合同-v0.20-修订候选.md", reviews),
  "973999955df053b02ecc261135ed951fcd015fd7");
const e = frozen(new URL("2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md", reviews),
  "ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87");
const f = frozen(join(isolationPaths.migrations, foundationMigration, "migration.sql"),
  "d01a9d56f101cee64fa66480e2f4eca4cac1fb45");

export const targets = ["synthetic_protected_rows", "synthetic_protected_rows_alt"];
export const uuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const rowId = "v1:uuid:" + uuid;
export const declaration = targets.map(tableId => ({ tableId, rowId, action: "INSERT" }));
// Only aliases named by the frozen R2 probe sections. Trigger names are never rewritten.
const aliases = new Map([
  ["b3_2_ordinary_proof_head_fixture",9513], ["b32_proof_insert_guard",9727],
  ["b32_proof_commit_gate",9548], ["b32_plan_insert_guard",9626],
  ["b32_synthetic_before_guard",9570], ["b32_synthetic_after_verifier",9575],
  ["b32_consumption_insert_guard",9580], ["b32_finalization_insert_guard",9585],
  ["b32_reject_mutation",9594],
]);
export function probeName(name) {
  const line = aliases.get(name);
  if (!line) return name;
  assert(r(line).includes(name + "_probe"));
  return name + "_probe";
}
export const headProbe = probeName("b3_2_ordinary_proof_head_fixture");
export const entries = [
  headProbe + "(jsonb)",
  "b3_2_ordinary_prepare_fixture(text,text,text,jsonb,text,text,text)",
  "b3_2_ordinary_seal_fixture()",
  "b3_2_ordinary_execute_fixture()",
];
const deferred = probeName("b32_proof_commit_gate") + "()";
const routines = [[329,413],[492,742],[834,1498],[1622,1773],[1841,2323],[2412,2814],
  [2858,3255],[3347,3883],[3960,4307],[4315,4607],[4707,5167],[5175,5535],[5664,6454],[6717,6878]];
const bindings = [[1781,1785],[2331,2335],[3263,3267],[4615,4625],[5541,5557]];

// Insert before the indicated R2 line. No extra SELECT, exception handler or data-bearing event.
const points = new Map([
  [345,["helper","CASE WHEN p_proof_id IS NULL THEN 'lock' ELSE 'scope' END"]],
  [374,["locked"]],[412,["scopeRead"]],[515,["head"]],
  [664,["lockReturned","CASE WHEN NOT FOUND THEN 'ok' ELSE 'invalid' END"]],
  [1634,["proofBefore",`CASE WHEN NEW.id IS NOT NULL AND NEW."operationId" IS NULL AND NEW.phase='ORDINARY'
    AND NEW."fixtureTargets"='${JSON.stringify(declaration)}'::jsonb
    AND NEW."backendPid" IS NULL AND NEW."transactionId" IS NULL AND NEW."sessionRole" IS NULL
    AND NEW."writerRole" IS NULL AND NEW."createdAt" IS NULL AND NEW."projectionVersion" IS NULL
    AND NEW."digestVersion" IS NULL AND NEW."proofSchemaVersion" IS NULL AND NEW."rowIdEncodingVersion" IS NULL
    THEN 'ok' ELSE 'invalid' END`]],
  [1771,["proofGenerated"]],[886,["prepare"]],[1882,["planBefore"]],[2321,["planChecked"]],
  [2443,["seal"]],[2888,["sealBefore"]],[3252,["sealChecked"]],[3390,["execute"]],
  [4023,["syntheticBefore", "v_table_id"]],[4349,["consumptionBefore"]],
  [4302,["consumedOne"]],[4782,["syntheticAfter", "v_table_id"]],[5215,["finalizationBefore"]],
  [5165,["finalizedOne"]],[3872,["insertedOne"]],[3881,["executed"]],
  [5730,["gate1"]],[5861,["gate2"]],[5894,["gate3"]],[5908,["empty_plan"]],
  [5911,["gate4"]],[5915,["gate5"]],[5921,["missing_seal"]],[6158,["gate6"]],
  [6192,["set_mismatch","CASE WHEN v_consumption_count=0 AND v_finalization_count=0 THEN 'ok' ELSE 'invalid' END"]],
  [6348,["gate7"]],[6452,["gatePassed"]],
]);

// 5A uses one declared target. Keep INSERT's fixed two-target checks untouched.
// Record only fixed labels from the actual OLD/NEW and trigger context.
const changeImage = timing => `CASE WHEN TG_OP='INSERT' THEN 'fixture'
  WHEN TG_WHEN='${timing}' AND TG_LEVEL='ROW'
  AND TG_TABLE_NAME='b32_' || v_table_id AND OLD.id='${uuid}'::uuid
  AND OLD.version=1 AND OLD.payload='{"n":1,"tag":"甲"}'::jsonb
  AND ((TG_OP='UPDATE' AND NEW.id=OLD.id AND NEW.version=OLD.version+1
    AND NEW.payload='{"n":2,"tag":"乙"}'::jsonb AND NEW.payload<>OLD.payload)
    OR (TG_OP='DELETE' AND NEW IS NULL))
  THEN v_table_id || '_' || TG_OP ELSE 'invalid' END`;
const changes = new Map([
  ...points,
  [689,["targetLock","CASE WHEN FOUND THEN 'held' ELSE 'missing' END"]],
  [690,["missingTarget"]],
  [1634,["proofBefore","CASE WHEN jsonb_array_length(NEW.\"fixtureTargets\")=1 THEN 'ok' ELSE 'invalid' END"]],
  [1221,["deleteNonNull"]],[1286,["equalProjection"]],
  [4023,["syntheticBefore",changeImage("BEFORE")]],
  [4782,["syntheticAfter",changeImage("AFTER")]],
  [5150,["finalRead",`CASE WHEN v_row_exists AND v_final_count=1 AND v_final_version=NEW.version
    AND v_final_payload=NEW.payload THEN 'one' WHEN NOT v_row_exists AND NOT FOUND THEN 'zero' ELSE 'invalid' END`]],
  [3872,["affectedOne"]],
  [6450,["gateCount","CASE v_actual_count WHEN 0 THEN 'zero' WHEN 1 THEN 'one' ELSE 'invalid' END"]],
]);

function functions(trace) {
  const events = trace === "5A" ? changes : points;
  const seen = new Set();
  const sql = routines.map(([a,b]) => {
    const original = r(a,b);
    assert(original.startsWith("CREATE ") && original.endsWith("$function$;"));
    if (!trace) return original;
    return original.split("\n").map((line,i) => {
      const point = events.get(a+i);
      if (!point) return line;
      seen.add(a+i);
      const [name, detail = "'ok'"] = point;
      return `RAISE NOTICE 'ordinary|${name}|%|%|%|%|%|%',current_user,session_user,
        pg_trigger_depth(),pg_backend_pid(),pg_current_xact_id(),(${detail});\n${line}`;
    }).join("\n");
  }).join("\n");
  if (trace) assert.equal(seen.size, events.size);
  return sql;
}

// The reference instance never runs the chain, or uses relations() / chainSql().
// Rebuild the tables from the pinned DDL and include the gate's pg_constraint row.
export function referenceSql(s) {
  assert.match(s, /^b32_reference_[a-f0-9]{16}$/u);
  const definitions = [f(6),f(15,19),f(22,41),f(227,236),f(310),f(319),
    e(64,78),e(96,100),e(118,229),e(246,265),e(273,316),e(324,359),
    e(367,389),e(422,432),e(438,448),e(460,525),e(531,583)];
  const ddl = definitions.map(sql => {
    const table = /^CREATE TABLE public\.(\S+) /u.exec(sql)?.[1];
    return table ? sql + "\nREVOKE SELECT ON public." + table + " FROM b3_2_migrator;" : sql;
  }).join("\n");
  return [`BEGIN; CREATE SCHEMA ${s} AUTHORIZATION b3_2_table_owner; SET LOCAL ROLE b3_2_table_owner;`,
    ddl,
    f(326,331), ...routines.map(([a,b]) => r(a,b)),
    `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} FROM PUBLIC;`,
    `GRANT USAGE,CREATE ON SCHEMA ${s} TO b3_2_writer;`,
    r(6462,6495), `REVOKE USAGE,CREATE ON SCHEMA ${s} FROM b3_2_writer;`,
  ].join("\n").replaceAll("public.", s + ".");
}

export const expectedLabels = Array.from(f(6).matchAll(/'([A-Z_]+)'/gu), match => match[1]);
assert.equal(expectedLabels.length,6);

// Upper source-line bounds of the frozen routines' phases, including branches
// outside this INSERT scenario. Gate numbers follow R2 §4.14.1.
const phases = new Map([
  [329, [[365,"lock"],[395,"scope"]]],
  [492, [[529,"proof"],[663,"lock-helper"],[684,"target-lock"],[708,"absence"],[719,"insert"]]],
  [834, [[918,"proof"],[1036,"plan"],[1083,"phase"],[1187,"versions"],[1417,"target"],[1450,"insert"]]],
  [1622, [[1691,"operation"],[1750,"versions"]]],
  [1841, [[1914,"proof"],[2028,"versions"],[2095,"phase"],[2153,"plan"],[2249,"target"]]],
  [2412, [[2482,"proof"],[2617,"versions"],[2639,"phase"],[2761,"plan"],[2786,"insert"]]],
  [2858, [[2927,"proof"],[3075,"versions"],[3097,"phase"],[3219,"plan"]]],
  [3347, [[3428,"proof"],[3479,"phase"],[3597,"versions"],[3738,"plan"],[3859,"target-write"]]],
  [3960, [[4018,"identity"],[4090,"proof-seal"],[4226,"versions-plan"],[4253,"duplicate"],[4287,"insert"]]],
  [4315, [[4361,"identity"],[4434,"proof-seal"],[4564,"versions-plan"],[4591,"duplicate"]]],
  [4707, [[4776,"identity"],[4896,"proof-seal-versions"],[4965,"evidence"],[5133,"final-image"],[5150,"insert"]]],
  [5175, [[5228,"identity"],[5335,"proof-seal-versions"],[5414,"evidence"]]],
  [5664, [[5860,"gate1"],[5893,"gate2"],[5910,"gate3"],[5914,"gate4"],[6157,"gate5"],[6347,"gate6"],[6454,"gate7"]]],
  [6717, [[6742,"terminal"],[6761,"transition"],[6782,"proof"]]],
]);

function mapped(sql, s) {
  return sql.replace(/\bpublic\.(\w+)(?=\()/gu, (_, name) => "public." + probeName(name))
    .replaceAll("public.", s + ".");
}

// Resolve the frozen, schema-qualified call sites. An unknown syntax or relation is a failure,
// not a reason to omit a site. Line numbers refer to the uninstrumented source.
function accessKind(line, number, target) {
  if (target === "ManagementState") return "enum";
  if (target === helper) return "call";
  if (line.includes("::pg_catalog.regclass")) return "regclass";
  if (/\bINSERT INTO public\./u.test(line)) return "insert";
  if (/\bDELETE FROM public\./u.test(line)) return "delete";
  if (/\bUPDATE public\./u.test(line)) return "update";
  assert(/\b(?:FROM|JOIN) public\./u.test(line), "Unclassified R2 reference at " + number);
  return [365,679,684].includes(number) ? "lock" : "read";
}

function oidPair(sourceOid,probeOid) {
  for (const oid of [sourceOid,probeOid]) assert(Number.isInteger(oid) && oid > 0);
  return { sourceOid,probeOid };
}

// parse_plpgsql_json reports a line inside the dollar-quoted body. Its first
// (empty) line shares the opening delimiter's source line. C02 uses file lines only.
function checkSourceLines(manifest) {
  const sites = manifest.flatMap(fn => fn.sites);
  const starts = new Set(sites.map(site => site.sourceLine));
  assert.equal(sites.length,216);
  assert.equal(starts.size,178);
  for (const sourceLine of starts) {
    assert.match(r(sourceLine),/^\s*(?:PERFORM|RETURN QUERY|IF|ELSIF|SELECT|INSERT|UPDATE|DELETE|FOR|RAISE)\b/u);
  }

  // Independent pglast 6.17 anchors: opening delimiter, raw lineno, R2 line, first token(s).
  for (const [openingLine,lineno,sourceLine,prefix] of [
    [343,22,364,"PERFORM 1"], [343,41,383,"RETURN QUERY"],
    [501,163,663,"PERFORM public.b3_2_ordinary_scope_helper("],
    [501,219,719,"INSERT INTO public.egress_private_transaction_proofs"],
    [5671,525,6195,"IF EXISTS ("], [5671,584,6254,"IF EXISTS ("],
  ]) {
    const parserLine0 = lineno - 1;
    assert.equal(r(openingLine).trim(),"AS $function$");
    assert.equal(openingLine + parserLine0,sourceLine);
    assert(starts.has(sourceLine) && r(sourceLine).trimStart().startsWith(prefix));
  }
  assert.equal(r(6194).trim(),"");
  assert.equal(r(6196).trim(),"SELECT 1");
  assert.deepEqual(sites.filter(site => site.sourceLine === 6195)
    .map(site => [site.referenceLine,site.occurrence]),
  [[6197,1],[6198,2],[6205,3],[6206,4],[6213,5],[6214,6],[6221,7],[6222,8]]);
}

export function sourceManifest(s,trace,source,probe) {
  assert.equal(s,probe.schema);
  assert.notEqual(source.schema,probe.schema);
  const generated = functions(trace).split(/\n(?=CREATE (?:OR REPLACE )?FUNCTION )/u);
  assert.equal(generated.length,routines.length);
  const objects = Object.entries(source.relations).map(([name,oid]) => ({
    kind:"relation", name, probeName:name, ...oidPair(oid,probe.relations[name]),
  }));
  objects.push({ kind:"type",name:"ManagementState",probeName:"ManagementState",
    ...oidPair(source.enumOid,probe.enumOid) });
  const list = [...routines,[326,330]].map(([a,b],i) => {
    const foundation = i === routines.length;
    const raw = foundation ? f(a,b) : r(a,b);
    const original = raw.match(/^CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\(/u)[1];
    const name = probeName(original);
    const src = source.procedures[original];
    const proc = probe.procedures[name];
    assert(src && proc);
    assert.deepEqual(proc.profile,src.profile);
    const signature = "public." + original + "(" + src.profile.inputs + ")";
    const pair = oidPair(src.oid,proc.oid);
    objects.push({ kind:"function",name:original,probeName:name,...pair });
    const tag = foundation ? "$$" : "$function$";
    const expected = (foundation ? raw : generated[i]).split(tag)[1];
    const body = raw.split(tag)[1];
    assert(!/\bEXECUTE\b/iu.test(body));
    const checkBody = (sql,schema,digest) => {
      const mappedBody = sql.replaceAll("public.",schema + ".");
      assert(!/\bpublic\s*\./iu.test(mappedBody));
      assert.equal(createHash("sha256").update(mappedBody).digest("hex"),digest);
    };
    checkBody(body,source.schema,src.bodyHash);
    checkBody(expected,s,proc.bodyHash);
    const parameters = raw.split("RETURNS")[0].matchAll(/\bp_\w+\s+pg_catalog\.(\w+)/gu);
    assert.equal(src.profile.inputs,Array.from(parameters, match => match[1]).join(", "));

    // Scan independently of the registered statement tree. No skipped or surplus sites.
    const found = [];
    for (const [index,line] of raw.split("\n").entries()) {
      if (!index) continue;
      for (const match of line.matchAll(/\bpublic\."?(\w+)"?/gu)) {
        const target = match[1];
        found.push([a+index,accessKind(line,a+index,target),target]);
      }
    }
    const { section,sites:fixed } = registered.get(a);
    assert.equal(found.length,body.split("public.").length-1);
    assert.deepEqual(found,fixed.map(row => row.slice(1)));
    const ordinals = new Map();
    const sites = fixed.map(([sourceLine,referenceLine,op,target]) => {
      assert(sourceLine >= a && sourceLine <= referenceLine);
      const occurrence = (ordinals.get(sourceLine) ?? 0)+1;
      ordinals.set(sourceLine,occurrence);
      const resolve = catalog => op === "call" ? catalog.procedures[helper].oid :
        op === "enum" ? catalog.enumOid : catalog.relations[target];
      const [,step] = phases.get(a).find(([end]) => referenceLine <= end);
      return { step,sourceLine,referenceLine,occurrence,op,target,...oidPair(resolve(source),resolve(probe)) };
    });
    return { source:signature,section,routineLine:a,name,...pair,sites };
  });
  assert.equal(new Set(list.map(fn => fn.sourceOid)).size,15);
  assert.equal(new Set(list.map(fn => fn.probeOid)).size,15);
  assert.equal(objects.length,26);
  checkSourceLines(list);
  return { objects,manifest:list };
}

export function chainSql(s, T, W, trace) {
  assert.match(s, /^b32_ordinary_[a-f0-9]{16}$/u);
  const schema = sql => mapped(sql,s);
  const reject = probeName("b32_reject_mutation");
  const immutable = [gate, proof, ...Object.keys(columns).filter(name => name.startsWith("egress_private_write_"))];
  const sql = [
    `BEGIN; CREATE SCHEMA ${s} AUTHORIZATION ${T}; SET LOCAL ROLE ${T};`,
    relations(s, false, []), schema(f(326,331)), schema(functions(trace)),
    ...immutable.map(t => `CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE OR TRUNCATE ON ${s}.${t}
      FOR EACH STATEMENT EXECUTE FUNCTION ${s}.${reject}();`),
    `CREATE TRIGGER immutable_version_registry BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
      ON ${s}.b3_2_version_registry FOR EACH STATEMENT EXECUTE FUNCTION ${s}.${reject}();
    CREATE TRIGGER foundation_history BEFORE UPDATE OR DELETE ON ${s}.egress_management_operations
      FOR EACH ROW EXECUTE FUNCTION ${s}.b32_guard_foundation();
    CREATE TRIGGER foundation_no_truncate BEFORE TRUNCATE ON ${s}.egress_management_operations
      FOR EACH STATEMENT EXECUTE FUNCTION ${s}.${reject}();`,
    ...bindings.map(([a,b]) => schema(r(a,b))),
    schema(e(645,686)), schema(e(694,754)), schema(e(762,794)),
    `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} FROM PUBLIC, ${T};
    GRANT EXECUTE ON FUNCTION ${s}.${helper}(uuid) TO ${W};
    GRANT USAGE ON SCHEMA ${s} TO ${O};
    GRANT USAGE,CREATE ON SCHEMA ${s} TO ${W};`,
    ...[...entries,deferred].map(sig => `ALTER FUNCTION ${s}.${sig} OWNER TO ${W};`),
    `REVOKE CREATE ON SCHEMA ${s} FROM ${W}; SET LOCAL ROLE ${W};
    GRANT EXECUTE ON FUNCTION ${s}.${deferred} TO ${T};
    SET LOCAL ROLE ${T};`, schema(r(6472,6477)),
    `SET LOCAL ROLE ${W}; REVOKE EXECUTE ON FUNCTION ${s}.${deferred} FROM ${T};`,
    ...entries.map(sig => `GRANT EXECUTE ON FUNCTION ${s}.${sig} TO ${O};`),
    "RESET ROLE; COMMIT;",
  ].join("\n");
  assert(!sql.includes("public.") && !sql.includes("~~~"));
  return sql;
}

// R2 blob 2887c9a2, offline pglast 6.17 parse_plpgsql_json statement locations.
// Key: routineLine (CREATE). Rows: sourceLine (statement), referenceLine, access, object.
// All three are one-based file lines. The body-relative parserLine0 was converted offline.
// Keep repeated FROM/JOIN sites in source order, including unexecuted branches.

const registry = "b3_2_version_registry";
const operations = "egress_management_operations";
const plan = "egress_private_write_set_items";
const seal = "egress_private_write_set_seals";
const consumption = "egress_private_write_consumptions";
const finalization = "egress_private_write_finalizations";
const main = "b32_synthetic_protected_rows";
const alt = "b32_synthetic_protected_rows_alt";
const state = "ManagementState";

const registered = new Map([
  [329, { section: "3.1", sites: [
    [364, 365, "lock", gate], [383, 389, "read", proof], [383, 390, "read", plan],
    [383, 392, "read", consumption], [383, 395, "read", finalization],
  ] }],
  [492, { section: "4.2", sites: [
    [527, 529, "read", proof], [663, 663, "call", helper], [678, 679, "lock", main],
    [683, 684, "lock", alt], [696, 698, "read", main], [706, 708, "read", alt], [719, 719, "insert", proof],
  ] }],
  [834, { section: "4.5.2", sites: [
    [898, 918, "read", proof], [995, 1003, "read", plan], [1014, 1016, "read", plan],
    [1034, 1036, "read", plan], [1073, 1075, "read", seal], [1073, 1079, "read", consumption],
    [1073, 1083, "read", finalization], [1146, 1148, "read", registry], [1159, 1161, "read", registry],
    [1172, 1174, "read", registry], [1185, 1187, "read", registry], [1228, 1230, "read", main],
    [1254, 1256, "read", main], [1304, 1306, "read", main], [1339, 1341, "read", alt],
    [1365, 1367, "read", alt], [1415, 1417, "read", alt], [1450, 1450, "insert", plan],
  ] }],
  [1622, { section: "4.6.2", sites: [
    [1689, 1691, "read", operations], [1709, 1711, "read", registry], [1722, 1724, "read", registry],
    [1735, 1737, "read", registry], [1748, 1750, "read", registry],
  ] }],
  [1841, { section: "4.7.2", sites: [
    [1894, 1914, "read", proof], [1987, 1989, "read", registry], [2000, 2002, "read", registry],
    [2013, 2015, "read", registry], [2026, 2028, "read", registry], [2085, 2087, "read", seal],
    [2085, 2091, "read", consumption], [2085, 2095, "read", finalization], [2103, 2111, "read", plan],
    [2122, 2124, "read", plan], [2151, 2153, "read", plan], [2200, 2202, "read", main],
    [2213, 2215, "read", main], [2234, 2236, "read", alt], [2247, 2249, "read", alt],
  ] }],
  [2412, { section: "4.8.2", sites: [
    [2456, 2482, "read", proof], [2519, 2521, "read", registry], [2532, 2534, "read", registry],
    [2545, 2547, "read", registry], [2558, 2560, "read", registry], [2571, 2573, "read", registry],
    [2584, 2586, "read", plan], [2584, 2596, "read", registry], [2584, 2603, "read", registry],
    [2584, 2610, "read", registry], [2584, 2617, "read", registry], [2629, 2631, "read", seal],
    [2629, 2635, "read", consumption], [2629, 2639, "read", finalization], [2647, 2655, "read", plan],
    [2668, 2670, "read", plan], [2734, 2761, "read", plan], [2786, 2786, "insert", seal],
  ] }],
  [2858, { section: "4.8.4", sites: [
    [2901, 2927, "read", proof], [2977, 2979, "read", registry], [2990, 2992, "read", registry],
    [3003, 3005, "read", registry], [3016, 3018, "read", registry], [3029, 3031, "read", registry],
    [3042, 3044, "read", plan], [3042, 3054, "read", registry], [3042, 3061, "read", registry],
    [3042, 3068, "read", registry], [3042, 3075, "read", registry], [3087, 3089, "read", seal],
    [3087, 3093, "read", consumption], [3087, 3097, "read", finalization], [3105, 3113, "read", plan],
    [3126, 3128, "read", plan], [3192, 3219, "read", plan],
  ] }],
  [3347, { section: "4.9.2", sites: [
    [3402, 3428, "read", proof], [3456, 3468, "read", seal], [3477, 3479, "read", consumption],
    [3499, 3501, "read", registry], [3512, 3514, "read", registry], [3525, 3527, "read", registry],
    [3538, 3540, "read", registry], [3551, 3553, "read", registry], [3564, 3566, "read", plan],
    [3564, 3576, "read", registry], [3564, 3583, "read", registry], [3564, 3590, "read", registry],
    [3564, 3597, "read", registry], [3609, 3617, "read", plan], [3631, 3633, "read", plan],
    [3660, 3687, "read", plan], [3721, 3738, "read", plan], [3826, 3826, "insert", main],
    [3833, 3833, "update", main], [3840, 3840, "delete", main], [3845, 3845, "insert", alt],
    [3852, 3852, "update", alt], [3859, 3859, "delete", alt],
  ] }],
  [3960, { section: "4.10.1", sites: [
    [4016, 4016, "regclass", main], [4018, 4018, "regclass", alt], [4024, 4050, "read", proof],
    [4078, 4090, "read", seal], [4111, 4113, "read", registry], [4124, 4126, "read", registry],
    [4137, 4139, "read", registry], [4150, 4152, "read", registry], [4163, 4165, "read", registry],
    [4207, 4213, "read", plan], [4220, 4226, "read", registry], [4252, 4253, "read", consumption],
    [4287, 4287, "insert", consumption],
  ] }],
  [4315, { section: "4.10.2", sites: [
    [4358, 4361, "regclass", consumption], [4364, 4390, "read", proof], [4422, 4434, "read", seal],
    [4455, 4457, "read", registry], [4468, 4470, "read", registry], [4481, 4483, "read", registry],
    [4494, 4496, "read", registry], [4507, 4509, "read", registry], [4545, 4551, "read", plan],
    [4558, 4564, "read", registry], [4590, 4591, "read", consumption],
  ] }],
  [4707, { section: "4.11.2", sites: [
    [4774, 4774, "regclass", main], [4776, 4776, "regclass", alt], [4795, 4805, "read", proof],
    [4834, 4835, "read", registry], [4842, 4843, "read", registry], [4850, 4851, "read", registry],
    [4858, 4859, "read", registry], [4866, 4872, "read", seal], [4895, 4896, "read", registry],
    [4903, 4906, "read", plan], [4915, 4922, "read", plan], [4932, 4939, "read", consumption],
    [4947, 4949, "read", finalization], [4964, 4965, "read", registry], [5091, 5091, "regclass", main],
    [5092, 5094, "read", main], [5097, 5099, "read", alt], [5127, 5127, "regclass", main],
    [5128, 5129, "read", main], [5132, 5133, "read", alt], [5150, 5150, "insert", finalization],
  ] }],
  [5175, { section: "4.11.3", sites: [
    [5223, 5228, "regclass", finalization], [5233, 5243, "read", proof], [5273, 5274, "read", registry],
    [5281, 5282, "read", registry], [5289, 5290, "read", registry], [5297, 5298, "read", registry],
    [5305, 5311, "read", seal], [5334, 5335, "read", registry], [5342, 5345, "read", plan],
    [5360, 5367, "read", plan], [5376, 5383, "read", consumption], [5391, 5393, "read", finalization],
    [5413, 5414, "read", registry],
  ] }],
  [5664, { section: "4.14.2", sites: [
    [5741, 5746, "regclass", proof], [5752, 5780, "read", proof], [5829, 5830, "read", registry],
    [5837, 5838, "read", registry], [5845, 5846, "read", registry], [5853, 5854, "read", registry],
    [5870, 5878, "read", operations], [5894, 5904, "read", plan], [5915, 5917, "read", seal],
    [5928, 5940, "read", seal], [5953, 5954, "read", registry], [5961, 5963, "read", plan],
    [5961, 5973, "read", registry], [5961, 5980, "read", registry], [5961, 5987, "read", registry],
    [5961, 5994, "read", registry], [6033, 6035, "read", plan], [6105, 6132, "read", plan],
    [6158, 6168, "read", consumption], [6171, 6181, "read", finalization], [6195, 6197, "read", plan],
    [6195, 6198, "read", consumption], [6195, 6205, "read", consumption], [6195, 6206, "read", plan],
    [6195, 6213, "read", plan], [6195, 6214, "read", finalization], [6195, 6221, "read", finalization],
    [6195, 6222, "read", plan], [6233, 6235, "read", plan], [6233, 6236, "read", consumption],
    [6233, 6239, "read", finalization], [6254, 6256, "call", helper], [6263, 6276, "read", plan],
    [6280, 6291, "read", consumption], [6299, 6309, "read", finalization], [6348, 6357, "read", plan],
    [6363, 6368, "read", finalization], [6378, 6380, "read", main], [6383, 6385, "read", alt],
    [6394, 6396, "read", main], [6399, 6401, "read", alt], [6433, 6435, "read", main],
    [6438, 6440, "read", alt],
  ] }],
  [6717, { section: "4.18.2", sites: [
    [6736, 6737, "enum", state], [6736, 6738, "enum", state], [6740, 6742, "regclass", operations],
    [6756, 6756, "enum", state], [6759, 6759, "enum", state], [6759, 6761, "enum", state],
    [6766, 6782, "read", proof],
  ] }],
  [326, { section: "foundation", sites: [] }],
]);

// Pin the independently parsed statement boundaries too, not just the R2 text.
assert.equal(createHash("sha256").update(JSON.stringify([...registered])).digest("hex"),
  "3aebc53bd8f5736d7f204a0c3b96c7d0e15caa58e428913e82fa1b2537cf5305");
