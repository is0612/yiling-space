// Only frozen SQL fragments, never whole Markdown blocks or repository migration execution.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foundationMigration, isolationPaths } from "./paths.mjs";

function frozen(file, blob) {
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  assert.equal(createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex"), blob);
  const lines = text.split("\n");
  return (start, end = start) => lines.slice(start - 1, end).join("\n");
}

const reviews = new URL("../../docs/reviews/", import.meta.url);
const r = frozen(new URL("B3-2-第二阶段DDL设计交付物-v0.2-函数与触发器SQL附录-v0.18-R2-统一整合稿.md", reviews),
  "2887c9a25b6abd5394c86e67155bc286b9dd3db5");
const e = frozen(new URL("2026-12-12-B3-2-第二阶段DDL设计交付物-v0.2-精确SQL附录-v0.1.md", reviews),
  "ba6348acb35fdaeebe8568f73dbd1dbf3d3a4f87");
const f = frozen(join(isolationPaths.migrations, foundationMigration, "migration.sql"),
  "d01a9d56f101cee64fa66480e2f4eca4cac1fb45");

export const O = "b3_2_stage2_ordinary_fixture";
export const M = "b3_2_stage2_fixture";
export const proof = "egress_private_transaction_proofs";
export const helper = "b3_2_ordinary_scope_helper";
export const head = "b3_2_ordinary_proof_head_fixture_probe";
export const gate = "egress_fixed_gate";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const targets = JSON.stringify([{ tableId: "synthetic_protected_rows", rowId: `v1:uuid:${id}`, action: "INSERT" }]);
export const columns = Object.fromEntries(r(7864, 7872).split("\n").map(line => {
  const [, name, list] = line.split("|").map(s => s.trim());
  return [name, list.split(", ")];
}));

export function relations(s, missing, bridges) {
  const sql = [f(6), f(15, 19), f(22, 41), f(227, 236), f(310), f(319), e(64, 78), e(96, 100),
    e(118, 229), e(246, 265), e(273, 316), e(324, 359), e(367, 389), e(422, 432), e(438, 448),
    e(460, 525), e(531, 583), e(406, 414), missing ? "" : f(311),
    ...bridges.map(name => `CREATE TABLE public.${name} (flag boolean NOT NULL CHECK(flag));`)];
  return sql.map(block => block.replaceAll("public.", s + ".").replace(
    /^(CREATE TABLE (\S+) \([\s\S]*?\);)$/u, "$1\nREVOKE SELECT ON $2 FROM b3_2_migrator;")).join("\n");
}

// Fixed events only. No raw NEW, input JSON, credentials or free-form errors.
export function event(trace, name, extra = "true") {
  return trace ? `RAISE NOTICE 'a5|${name}|%|%|%|%|%|%',current_user,session_user,
    pg_trigger_depth(),pg_backend_pid(),pg_current_xact_id(),(${extra});` : "";
}

export const triggerFields = "concat_ws(',',TG_RELID,TG_NAME,TG_WHEN,TG_LEVEL,TG_OP,TG_NARGS)";
const shape = `NEW.id IS NOT NULL AND NEW."operationId" IS NULL AND NEW.phase='ORDINARY'
  AND NEW."fixtureTargets"='${targets}'::jsonb`;
const generated = `NEW."backendPid"=pg_backend_pid() AND NEW."transactionId"=pg_current_xact_id()
  AND NEW."sessionRole"=session_user AND NEW."writerRole"='b3_2_writer'
  AND NEW."createdAt"=transaction_timestamp() AND NEW."proofSchemaVersion"=1
  AND NEW."projectionVersion"=1 AND NEW."digestVersion"=1 AND NEW."rowIdEncodingVersion"=1`;
const events = new Map([
  [345, ["enter", "p_proof_id IS NULL"]], [352, ["login"]], [359, ["nullDepth"]],
  [364, ["locking"]], [370, ["missing"]], [374, ["locked", "FOUND"]],
  [378, ["readDepth"]], [383, ["reading"]], [408, ["mismatch"]], [412, ["returned", "FOUND"]],
  [515, ["head"]], [664, ["zeroRows", "NOT FOUND"]], [719, ["insert"]], [740, ["returnId", "md5(v_proof_id::text)"]],
  [1634, ["before", triggerFields]],
  [1650, ["inputs", `(${shape}) AND NEW."backendPid" IS NULL AND NEW."transactionId" IS NULL
    AND NEW."createdAt" IS NULL AND NEW."writerRole" IS NULL AND NEW."sessionRole" IS NULL
    AND NEW."projectionVersion" IS NULL AND NEW."digestVersion" IS NULL
    AND NEW."proofSchemaVersion" IS NULL AND NEW."rowIdEncodingVersion" IS NULL`]],
  [1771, ["generated", `CASE WHEN (${shape}) AND (${generated}) THEN md5(NEW.id::text) ELSE 'invalid' END`]],
  [5730, ["deferred", triggerFields]], [5908, ["empty"]],
]);

// Mapping is reversible. Archive the line numbers of every rewritten identifier and added event.
export function sources(s, trace, isHead) {
  const mapping = [];
  function copy(from, to, rename = false) {
    const raw = r(from, to);
    const mapped = raw.split("\n").map((line, i) => {
      const n = from + i;
      const points = [...line.matchAll(/public\.("[^"]+"|\w+)/gu)].map(m => m[1]);
      let text = line.replaceAll("public.", s + ".");
      if (rename && !i) text = text.replace("(", "_probe(");
      const notice = trace && events.get(n);
      const restored = text.replaceAll(s + ".", "public.");
      assert.equal(rename && !i ? restored.replace("_probe(", "(") : restored, line);
      if (points.length || notice) mapping.push([n, points, notice?.[0] ?? null]);
      if (notice) text = event(true, ...notice) + "\n" + text;
      return text;
    }).join("\n");
    assert(!mapped.includes("public."));
    return mapped;
  }
  const sql = [copy(329, 413), copy(6717, 6878), f(326, 331).replaceAll("public.", s + ".")];
  if (isHead) sql.push(copy(492, 742, true), copy(1622, 1773, true), copy(5664, 6454, true));
  return { sql: sql.join("\n"), mapping };
}

function constructorSql(s, trace, variant, pid, xid) {
  assert(Number.isInteger(pid) && /^\d+$/u.test(xid));
  const header = r(9694, 9703).replaceAll("b32_a5_probe", s)
    .replace("$1", "NULL").replace("$2", "'ORDINARY'").replace("$3", `'${targets}'`)
    .replace("session_user::pg_catalog.text", `'${O}'::text`)
    .replace("pg_catalog.pg_backend_pid()", variant === "pid" ? String(pid) : "pg_backend_pid()")
    .replace("pg_catalog.pg_current_xact_id()", variant === "xid" ? `'${xid}'::xid8` : "pg_current_xact_id()")
    .replace('RETURNING "id";', 'RETURNING "id","backendPid","transactionId" INTO STRICT h,b,x;');
  return `CREATE FUNCTION ${s}.build_scope_fixture() RETURNS uuid LANGUAGE plpgsql
    SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $build$
    DECLARE h uuid; b integer; x xid8; k text := 'v1:uuid:${id}'; t text := 'synthetic_protected_rows';
      d bytea; payload_value jsonb := '{"n":1}'; items jsonb; seal_digest bytea;
    BEGIN
      ${r(9677, 9684).replaceAll("b32_a5_probe", s)}
      ${header}
      IF (b=pg_backend_pid()) IS DISTINCT FROM ${variant !== "pid"}
         OR (x=pg_current_xact_id()) IS DISTINCT FROM ${variant !== "xid"} THEN RAISE EXCEPTION 'fixture'; END IF;
      d := sha256(convert_to(jsonb_build_object('tableId',t,'rowId',k,'payload',payload_value)::text,'UTF8'));
      INSERT INTO ${s}.egress_private_write_set_items VALUES
        (h,1,t,'INSERT',k,NULL,false,1,NULL,NULL,k,d,1,1,1,payload_value);
      ${r(6105, 6133).replace("public.", s + ".").replace("v_plan_items", "items").replace("v_proof_id", "h")}
      seal_digest := sha256(convert_to(jsonb_build_array(h::text,'ORDINARY',NULL::text,b,x::text,
        '${O}','b3_2_writer',1,1,1,1,items)::text,'UTF8'));
      INSERT INTO ${s}.egress_private_write_set_seals VALUES (h,1,seal_digest,1,1,transaction_timestamp());
      INSERT INTO ${s}.egress_private_write_consumptions VALUES (h,1,t,k,'INSERT',NULL,NULL,d,1,1,transaction_timestamp());
      INSERT INTO ${s}.b32_synthetic_protected_rows VALUES ('${id}',payload_value,1);
      INSERT INTO ${s}.egress_private_write_finalizations VALUES (h,1,t,k,'INSERT',d,true,1,1,transaction_timestamp());
      IF NOT EXISTS (SELECT FROM ${s}.${proof} p
        JOIN ${s}.egress_private_write_consumptions c ON c."proofId"=p.id
        JOIN ${s}.egress_private_write_finalizations f ON f."proofId"=p.id
        WHERE p.id=h AND p.xmin=c.xmin AND p.xmin=f.xmin AND p.xmin=pg_current_xact_id()::xid)
        THEN RAISE EXCEPTION 'fixture xmin'; END IF;
      ${event(trace, "built", "concat_ws(',',b,x)")}
      RETURN h;
    END $build$;`;
}

export function drivers({ s, trace, variant, read, bridges, pid, xid, runner }) {
  const invoke = read ? `SELECT id INTO STRICT h FROM ${s}.${proof};
    SELECT * INTO STRICT result FROM ${s}.${helper}(h);
    IF result.plan_ordinal IS DISTINCT FROM 1
      OR result.proof_xmin IS DISTINCT FROM pg_current_xact_id()::xid
      OR result.consumption_xmin IS DISTINCT FROM result.proof_xmin
      OR result.finalization_xmin IS DISTINCT FROM result.proof_xmin THEN RAISE EXCEPTION 'scope'; END IF;
    ${event(trace, "result", "concat_ws(',',result.plan_ordinal,result.proof_xmin,result.consumption_xmin,result.finalization_xmin)")}`
    : `PERFORM ${s}.${helper}(NULL::uuid); ${event(trace, "zeroRows", "NOT FOUND")}`;
  const fn = (name, body, trigger) => `CREATE FUNCTION ${s}.${name}() RETURNS ${trigger ? "trigger" : "void"}
    LANGUAGE plpgsql SECURITY ${trigger ? "INVOKER" : "DEFINER"} SET search_path=pg_catalog,pg_temp AS $drive$
    DECLARE h uuid; result record;
    BEGIN
      ${event(trace, name, trigger ? triggerFields : "true")}
      ${body}
      ${trigger ? "RETURN NULL;" : ""}
    END $drive$;`;
  const sql = read ? [constructorSql(s, trace, variant, pid, xid)] : [];
  let body = invoke;
  for (const bridge of bridges) {
    sql.push(fn(`read_scope_${bridge}`, body, true));
    body = `INSERT INTO ${s}.${bridge}(flag) VALUES(true);`;
  }
  sql.push(fn(runner, body, false));
  return sql.join("\n");
}
