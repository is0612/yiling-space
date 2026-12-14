import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foundationMigration, isolationPaths } from "./paths.mjs";
import { columns, gate, helper, O, proof, relations } from "./proof-probe-source.mjs";

// Verify the LF Git blobs before using line coordinates or opening any container.
function frozen(file, expected) {
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const blob = createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");
  assert.equal(blob, expected, "ORDINARY frozen source mismatch");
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
export const entries = [
  "b3_2_ordinary_proof_head_fixture(jsonb)",
  "b3_2_ordinary_prepare_fixture(text,text,text,jsonb,text,text,text)",
  "b3_2_ordinary_seal_fixture()",
  "b3_2_ordinary_execute_fixture()",
];
const deferred = "b32_proof_commit_gate()";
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

function functions(trace) {
  const seen = new Set();
  const sql = routines.map(([a,b]) => {
    const original = r(a,b);
    assert(original.startsWith("CREATE ") && original.endsWith("$function$;"));
    if (!trace) return original;
    return original.split("\n").map((line,i) => {
      const point = points.get(a+i);
      if (!point) return line;
      seen.add(a+i);
      const [name, detail = "'ok'"] = point;
      return `RAISE NOTICE 'ordinary|${name}|%|%|%|%|%|%',current_user,session_user,
        pg_trigger_depth(),pg_backend_pid(),pg_current_xact_id(),(${detail});\n${line}`;
    }).join("\n");
  }).join("\n");
  if (trace) assert.equal(seen.size, points.size);
  return sql;
}

export function chainSql(s, T, W, trace) {
  assert.match(s, /^b32_ordinary_[a-f0-9]{16}$/u);
  const schema = sql => sql.replaceAll("public.", s + ".");
  const immutable = [gate, proof, ...Object.keys(columns).filter(name => name.startsWith("egress_private_write_"))];
  const sql = [
    `BEGIN; CREATE SCHEMA ${s} AUTHORIZATION ${T}; SET LOCAL ROLE ${T};`,
    relations(s, false, []), schema(f(326,331)), schema(functions(trace)),
    ...immutable.map(t => `CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE OR TRUNCATE ON ${s}.${t}
      FOR EACH STATEMENT EXECUTE FUNCTION ${s}.b32_reject_mutation();`),
    `CREATE TRIGGER immutable_version_registry BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE
      ON ${s}.b3_2_version_registry FOR EACH STATEMENT EXECUTE FUNCTION ${s}.b32_reject_mutation();
    CREATE TRIGGER foundation_history BEFORE UPDATE OR DELETE ON ${s}.egress_management_operations
      FOR EACH ROW EXECUTE FUNCTION ${s}.b32_guard_foundation();
    CREATE TRIGGER foundation_no_truncate BEFORE TRUNCATE ON ${s}.egress_management_operations
      FOR EACH STATEMENT EXECUTE FUNCTION ${s}.b32_reject_mutation();`,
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
