import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { migrationRole as L } from "./paths.mjs";
import { O, M, gate, proof, head, helper, columns, relations, drivers, sources, targets } from "./proof-probe-source.mjs";

const cases = {
  lock: [], scope: [], null: [],
  missing: ["PZ002", "plan_state", "missing"],
  immediate: ["PZ004", "empty_plan", "empty"],
  nullDepth: ["PZ001", "identity_context", "nullDepth"],
  direct: ["PZ001", "identity_context", "readDepth"],
  nested: ["PZ001", "identity_context", "readDepth"],
  nullLogin: ["PZ001", "session_not_allowed", "login"],
  scopeLogin: ["PZ001", "session_not_allowed", "login"],
  pid: ["PZ001", "proof_mismatch", "mismatch"],
  xid: ["PZ001", "proof_mismatch", "mismatch"],
};
export const variants = Object.keys(cases);
const hash = text => createHash("sha256").update(text).digest("hex");
const q = async (c, sql, values) => (await c.query({ text: sql, values, rowMode: "array" })).rows;

function setup(ctx) {
  const { s, T, W, user, isHead, read, bridges, trace, variant, entry } = ctx;
  const ddl = relations(s, variant === "missing", bridges);
  const source = sources(s, trace, isHead);
  const bodies = source.sql + (isHead ? "" : drivers(ctx));
  const tg = [];
  const privileges = [];
  const statements = [`BEGIN; CREATE SCHEMA ${s} AUTHORIZATION ${T}; SET LOCAL ROLE ${T};`, ddl, bodies];
  function grant(table, p, names) {
    statements.push(`GRANT ${p} (${names.map(n => '"' + n + '"').join(",")}) ON ${s}.${table} TO ${W};`);
    for (const col of names) privileges.push([table, col, p]);
  }
  function bind(table, name, fn, type, deferred = false) {
    tg.push([table, name, fn, type, deferred]);
    const event = { 7: "BEFORE INSERT", 5: "AFTER INSERT", 27: "BEFORE UPDATE OR DELETE",
      34: "BEFORE TRUNCATE", 58: "BEFORE UPDATE OR DELETE OR TRUNCATE", 62: "BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE" }[type];
    statements.push(`CREATE ${deferred ? "CONSTRAINT" : ""} TRIGGER ${name} ${event} ON ${s}.${table}
      ${deferred ? "DEFERRABLE INITIALLY DEFERRED" : ""} FOR EACH ${type % 2 ? "ROW" : "STATEMENT"}
      EXECUTE FUNCTION ${s}.${fn}();`);
  }
  const reject = "b32_reject_mutation";
  for (const table of [gate, proof, ...Object.keys(columns).filter(name => name.startsWith("egress_private_write_"))]) {
    bind(table, "immutable_evidence", reject, 58);
  }
  bind("b3_2_version_registry", "immutable_version_registry", reject, 62);
  bind("egress_management_operations", "foundation_history", "b32_guard_foundation", 27);
  bind("egress_management_operations", "foundation_no_truncate", reject, 34);
  if (isHead) {
    bind(proof, "b32_proof_insert_guard", "b32_proof_insert_guard_probe", 7);
    for (const [table, names] of Object.entries(columns)) {
      grant(table, "SELECT", names);
      if (table.startsWith("b32_synthetic")) grant(table, "UPDATE", ["payload", "version"]);
    }
    grant(proof, "INSERT", ["id", "operationId", "phase", "fixtureTargets"]);
  } else {
    if (read) grant(proof, "SELECT", ["id"]);
    for (const name of bridges) {
      grant(name, "INSERT", ["flag"]);
      bind(name, "scope_" + name, "read_scope_" + name, 5);
    }
  }
  const deferred = "b32_proof_commit_gate_probe()";
  const owned = isHead ? [entry, deferred] : [entry];
  statements.push(`REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${s} FROM PUBLIC, ${T};
    GRANT EXECUTE ON FUNCTION ${s}.${helper}(uuid) TO ${W};
    GRANT USAGE ON SCHEMA ${s} TO ${user};
    GRANT USAGE, CREATE ON SCHEMA ${s} TO ${W};`);
  for (const sig of owned) statements.push(`ALTER FUNCTION ${s}.${sig} OWNER TO ${W};`);
  statements.push(`REVOKE CREATE ON SCHEMA ${s} FROM ${W}; SET LOCAL ROLE ${W};`);
  for (const sig of owned) statements.push(`REVOKE EXECUTE ON FUNCTION ${s}.${sig} FROM ${W}, PUBLIC;`);
  if (isHead) {
    statements.push(`GRANT EXECUTE ON FUNCTION ${s}.${deferred} TO ${T}; SET LOCAL ROLE ${T};`);
    bind(proof, "b32_proof_commit_gate", "b32_proof_commit_gate_probe", 5, true);
    statements.push(`SET LOCAL ROLE ${W}; REVOKE EXECUTE ON FUNCTION ${s}.${deferred} FROM ${T};`);
  }
  statements.push("RESET ROLE; COMMIT;");
  return { sql: statements.join("\n"), tg, privileges, mapping: source.mapping, ddl: hash(ddl), bodies: hash(bodies) };
}

async function inspect(ctx, spec) {
  const { s, T, W, user, runner, read, first: c } = ctx;
  const ns = await q(c, "SELECT oid,nspowner::regrole::text,nspacl::text FROM pg_namespace WHERE nspname=$1", [s]);
  const [[oid, owner, acl]] = ns;
  assert.equal(owner, T);
  const access = await q(c, `SELECT grantor::regrole::text,grantee::regrole::text,privilege_type,is_grantable
    FROM pg_namespace CROSS JOIN LATERAL aclexplode(nspacl) WHERE oid=$1`, [oid]);
  assert.deepEqual(access.sort(), [[T,T,"CREATE",false],[T,T,"USAGE",false],
    [T,W,"USAGE",false],[T,user,"USAGE",false]].sort());
  const tables = await q(c, `SELECT relname,oid,relowner::regrole::text,relacl::text
    FROM pg_class WHERE relnamespace=$1 AND relkind='r' ORDER BY relname`, [oid]);
  const ids = Object.fromEntries(tables);
  const shape = await q(c, `SELECT attrelid,attnum,attname,format_type(atttypid,atttypmod),
    attnotnull,atthasdef,attcollation FROM pg_attribute WHERE attrelid=ANY($1::oid[])
    AND attnum>0 AND NOT attisdropped ORDER BY attrelid,attnum`,[Object.values(ids)]);
  assert.deepEqual(shape.filter(row => row[0] === ids[proof]).map(row => row[2]).sort(), [...columns[proof]].sort());
  assert.deepEqual(Object.keys(ids).sort(), [gate, ...Object.keys(columns), ...ctx.bridges].sort());
  for (const [, , who, raw] of tables) assert.deepEqual([who, raw], [T, `{${T}=arwdDxt/${T}}`]);
  const grants = await q(c, `SELECT relname,attname,privilege_type,grantor::regrole::text,
    grantee::regrole::text,is_grantable FROM pg_class JOIN pg_attribute ON attrelid=oid
    CROSS JOIN LATERAL aclexplode(attacl) WHERE relnamespace=$1 AND relkind='r'`, [oid]);
  assert.deepEqual(grants.sort(), spec.privileges.map(row => [...row, T, W, false]).sort());
  const funcs = await q(c, `SELECT proname,oid,proowner::regrole::text,prosecdef,proacl::text,
    proconfig,oidvectortypes(proargtypes) FROM pg_proc WHERE pronamespace=$1 ORDER BY proname`, [oid]);
  const fn = Object.fromEntries(funcs);
  for (const [name, , who, definer, raw, config, args] of funcs) {
    const w = name === runner || name === "b32_proof_commit_gate_probe";
    const grantee = name === helper ? W : name === runner || (read && name === "build_scope_fixture") ? user : null;
    assert.deepEqual([who, definer, raw, args], [w ? W : T, w || name === helper || name === "build_scope_fixture",
      grantee ? `{${grantee}=X/${who}}` : "{}", name === head ? "jsonb" : name === helper ? "uuid" : ""]);
    assert.deepEqual(config, [name === "b32_reject_mutation" || name === "b32_guard_foundation"
      ? "search_path=pg_catalog" : "search_path=pg_catalog, pg_temp"]);
  }
  const triggers = await q(c, `SELECT t.oid,tgname,tgrelid,tgfoid,tgtype,tgenabled,tgnargs,tgdeferrable,
    tginitdeferred,tgconstraint,co.conrelid,co.condeferrable,co.condeferred,t.tgparentid,t.tgqual
    FROM pg_trigger t JOIN pg_class r ON r.oid=tgrelid LEFT JOIN pg_constraint co ON co.oid=tgconstraint
    WHERE relnamespace=$1 AND NOT tgisinternal ORDER BY t.oid`, [oid]);
  assert.equal(triggers.length, spec.tg.length);
  for (const [table, name, proc, type, deferred] of spec.tg) {
    const actual = triggers.find(row => row[1] === name && row[2] === ids[table]);
    assert(actual && actual[0] && fn[proc]);
    assert.deepEqual(actual.slice(3, 9), [fn[proc], type, "O", 0, deferred, deferred]);
    if (deferred) assert(actual[9] && actual[10] === ids[table] && actual[11] && actual[12]);
    else assert.equal(actual[9], 0);
    assert.equal(actual[13], 0, `${table}.${name} tgparentid`);
    assert.equal(actual[14], null, `${table}.${name} tgqual`);
  }
  const constraints = await q(c, `SELECT oid,conname,conrelid,confrelid,conindid,contype,condeferrable,
    convalidated FROM pg_constraint WHERE connamespace=$1 ORDER BY oid`, [oid]);
  const fk = constraints.filter(row => row[5] === "f");
  assert.equal(fk.length, 6);
  assert(fk.every(row => Object.values(ids).includes(row[3]) && !row[6] && row[7]));
  ctx.ids = ids;
  return { schema: s, oid, acl, tables, grants, funcs, triggers, constraints, shape,
    sourceLines: spec.mapping, ddl: spec.ddl, bodies: spec.bodies };
}

async function asOwner(ctx, fn) {
  const { second: b, T } = ctx;
  await b.query(`BEGIN; SET LOCAL ROLE ${T}`);
  assert.deepEqual(await q(b, "SELECT session_user,current_user,pg_backend_pid()"), [[L,T,b.processID]]);
  const result = await fn(b);
  await b.query("ROLLBACK");
  assert.equal(b.getTransactionStatus(), "I");
  return result;
}

async function snapshot(ctx) {
  const { s, bridges, variant } = ctx;
  return asOwner(ctx, async c => {
    const tables = [gate, ...Object.keys(columns), ...bridges];
    const counts = await q(c, tables.map(t => `SELECT count(*)::int FROM ${s}.${t}`).join(" UNION ALL "));
    assert.deepEqual(counts, tables.map(t => [t === gate ? Number(variant !== "missing") :
      t === "b3_2_version_registry" ? 6 : 0]));
    const registry = await q(c, `SELECT kind,version,implementation FROM ${s}.b3_2_version_registry ORDER BY kind`);
    assert(registry.every(row => row[1] === 1));
    if (variant !== "missing") assert.deepEqual(await q(c, `SELECT id FROM ${s}.${gate}`), [[1]]);
    return { counts: Object.fromEntries(tables.map((name,i) => [name,counts[i][0]])), registry: hash(JSON.stringify(registry)) };
  });
}

function expectedEvents(ctx) {
  if (!ctx.trace) return [];
  const { variant, read, isHead, bridges, runner } = ctx;
  const prefix = isHead ? ["head"] : [...(read ? ["built"] : []), runner,
    ...bridges.toReversed().map(b => "read_scope_" + b)];
  const path = [...prefix, "enter"];
  const branch = cases[variant][2];
  if (["login","readDepth","nullDepth"].includes(branch)) return [...path, branch];
  if (read) return [...path,"reading", ...branch ? [branch] : ["returned","result"]];
  if (variant === "missing") return [...path,"locking","missing"];
  return [...path,"locking","locked","zeroRows", ...isHead ? ["insert","before","inputs","generated","returnId"] : [],
    ...variant === "immediate" ? ["deferred","empty"] : []];
}

function verifyEvents(ctx, events, pid, xid, digest) {
  assert.deepEqual(events.map(row => row[0]), expectedEvents(ctx));
  for (const [name, role, login, depth, backend, tx, detail] of events) {
    const isHelper = ["enter","login","nullDepth","readDepth","locking","missing","locked","reading","mismatch","returned"].includes(name);
    const expectedDepth = isHelper || name === "result" ? ctx.bridges.length :
      ["before","inputs","generated","deferred","empty","read_scope_signal_outer"].includes(name) ? 1 :
        name === "read_scope_signal" ? ctx.bridges.length : 0;
    assert.deepEqual([role, login, +depth, +backend, tx],
      [isHelper || name === "built" ? ctx.T : ctx.W, ctx.user, expectedDepth, pid, xid]);
    if (name === "enter") assert.equal(detail, ctx.read ? "f" : "t");
    else if (name === "generated" || name === "returnId") assert.equal(detail, digest);
    else if (name === "built") assert.equal(detail, [ctx.variant === "pid" ? ctx.pid : pid,
      ctx.variant === "xid" ? ctx.xid : xid].join(","));
    else if (name === "result") {
      const low = BigInt(xid) & 0xffffffffn;
      assert.equal(detail, [1,low,low,low].join(","));
    } else if (name === "before" || name === "deferred") {
      assert.equal(detail, [ctx.ids[proof],name === "before" ? "b32_proof_insert_guard" : "b32_proof_commit_gate",
        name === "before" ? "BEFORE" : "AFTER","ROW","INSERT",0].join(","));
    } else if (name.startsWith("read_scope_")) {
      const bridge = name.slice("read_scope_".length);
      assert.equal(detail, [ctx.ids[bridge],"scope_" + bridge,"AFTER","ROW","INSERT",0].join(","));
    } else assert.equal(detail, "t");
  }
}

async function perform(ctx, c, call) {
  const { user, second: b, variant, isHead, read, step, s, T } = ctx;
  const [state, label] = cases[variant];
  const immediate = variant === "immediate";
  const events = [];
  c.onNotice(message => {
    if (/^a5\|[a-zA-Z_]+\|b3_2_\w+\|b3_2_\w+\|\d+\|\d+\|\d+\|[\w,]+$/u.test(message)) {
      events.push(message.split("|").slice(1));
    }
  });
  const nowait = `SELECT id FROM ${s}.${gate} WHERE id=1 FOR UPDATE NOWAIT`;
  const lock = () => asOwner(ctx, async db => {
    assert.deepEqual(await q(db, nowait), [[1]]);
    return { hit: 1, pid: db.processID };
  });
  const compete = variant === "lock" || variant === "null";
  const owner = `${L}→${T}`;
  if (compete) await step("A10", owner, "uncontended gate, rollback", lock);
  let xid, digest;
  await step("A11", user, "original login and distinct backend", async () => {
    await c.query("BEGIN");
    const [[session, current, pid, tx]] = await q(c,
      "SELECT session_user,current_user,pg_backend_pid(),pg_current_xact_id()::text");
    assert.deepEqual([session,current,pid], [user,user,c.processID]);
    assert.equal(new Set([pid,ctx.pid,b.processID]).size, 3);
    assert.notEqual(tx,ctx.xid);
    assert.deepEqual(await q(c, "SELECT $1::regclass::oid,$2::regclass::oid",
      [s + "." + gate, s + "." + proof]), [[ctx.ids[gate],ctx.ids[proof]]]);
    xid = tx;
    return { session,current,pid,xid,competitor:b.processID };
  });
  if (read) await step("A12", user, "build one complete fixture", async () => {
    assert.deepEqual(await q(ctx.first,"SELECT pg_backend_pid()"), [[ctx.pid]]);
    const result = await c.query(`SELECT ${s}.build_scope_fixture() AS h`);
    assert(result.rowCount === 1 && result.rows[0].h);
  });
  await step("A13", user, ctx.runner, async () => {
    const result = await call(c);
    assert.equal(result.rowCount, 1);
    assert.equal(c.getTransactionStatus(), "T");
    if (isHead) {
      const uuid = result.rows[0].h;
      assert.match(uuid, /^[0-9a-f-]{36}$/u);
      digest = createHash("md5").update(uuid).digest("hex");
      return { oneNonNullId: true, digest };
    }
  }, immediate ? "00000" : state, immediate ? undefined : label);
  if (immediate) await step("A14", user, "SET CONSTRAINTS ALL IMMEDIATE", async () => {
    await c.query("SET CONSTRAINTS ALL IMMEDIATE");
  }, state, label);
  if (compete) {
    await step("A15", owner, "competitor in fresh transaction", async () => {
      await b.query(`BEGIN; SET LOCAL ROLE ${T}`);
      assert.deepEqual(await q(b,"SELECT session_user,current_user,pg_backend_pid()"), [[L,T,b.processID]]);
    });
    await step("A16", owner, "gate FOR UPDATE NOWAIT", async () => { await b.query(nowait); }, "55P03");
    await step("A17", owner, "competitor E→I", async () => {
      await b.ready();
      await b.query("ROLLBACK");
      assert.equal(b.getTransactionStatus(), "I");
      assert.equal(c.getTransactionStatus(), "T");
    });
  }
  await step("A18", user, "rollback and verify event sequence", async () => {
    if (state) await c.ready();
    const before = c.getTransactionStatus();
    assert.equal(before, state ? "E" : "T");
    await c.query("ROLLBACK");
    assert.equal(c.getTransactionStatus(), "I");
    return { before, after: "I", events };
  });
  await step("A19", user, "exact branch, depth, role, xid and field checks", () => {
    verifyEvents(ctx, events, c.processID, xid, digest);
  });
  await step("A20", owner, "proof empty, no signal, identical data", async () => {
    const final = await snapshot(ctx);
    assert.deepEqual(final,ctx.initial);
    return final;
  });
  if (compete) await step("A21", owner, "gate available after rollback", lock);
}

async function footprint(c) {
  return q(c, `SELECT nspacl::text,(SELECT count(*) FROM pg_class WHERE relnamespace=n.oid),
    (SELECT count(*) FROM pg_proc WHERE pronamespace=n.oid),
    (SELECT array_agg(defaclacl::text ORDER BY oid) FROM pg_default_acl)
    FROM pg_namespace n WHERE nspname='public'`);
}

export async function testProof(base, variant, trace) {
  const { first: a, step, T, W, withLogin } = base;
  const isHead = ["lock","immediate","missing"].includes(variant);
  const read = !isHead && !variant.startsWith("null");
  const bridges = variant === "nested" ? ["signal","signal_outer"] :
    (read && variant !== "direct") || variant === "nullDepth" ? ["signal"] : [];
  const runner = isHead ? head : read ? "drive_scope" : "drive_lock";
  const user = variant.endsWith("Login") ? M : O;
  const entry = runner + (isHead ? "(jsonb)" : "()");
  const s = "b32_a5_probe_" + randomBytes(8).toString("hex");
  const ctx = { ...base, variant, trace, s, runner, entry, user, bridges, isHead, read };
  const call = c => isHead ? c.query(`SELECT ${s}.${runner}($1::jsonb) AS h`,[targets]) :
    c.query(`SELECT ${s}.${runner}()`);
  const build = c => c.query(`SELECT ${s}.build_scope_fixture()`);
  let spec, original;
  await step("A01", L, "fresh schema and ended independent transaction", async () => {
    original = await footprint(a);
    assert.deepEqual(await q(a, "SELECT to_regnamespace($1)",[s]), [[null]]);
    await a.query("BEGIN");
    [[ctx.pid,ctx.xid]] = await q(a,"SELECT pg_backend_pid(),pg_current_xact_id()::text");
    await a.query("COMMIT");
    assert.equal(a.getTransactionStatus(),"I");
    spec = setup(ctx);
    return { livePid:ctx.pid, endedXid:ctx.xid, schema:s };
  });
  await step("A02", `${L}→${T}/${W}`, "install isolated schema, revoke temporary rights", async () => {
    await a.query(spec.sql);
    assert.equal(a.getTransactionStatus(), "I");
  });
  await step("A03", `${L}→${T}`, "seed and committed state", async () => {
    ctx.initial = await snapshot(ctx);
    return ctx.initial;
  });
  const rights = async grant => {
    const verb = grant ? "GRANT" : "REVOKE";
    const to = grant ? "TO" : "FROM";
    await a.query(`BEGIN; SET LOCAL ROLE ${W}; ${verb} EXECUTE ON FUNCTION ${s}.${entry} ${to} ${user};
      SET LOCAL ROLE ${T}; ${read ? `${verb} EXECUTE ON FUNCTION ${s}.build_scope_fixture() ${to} ${user};` : ""}
      RESET ROLE; COMMIT;`);
  };
  const reject = code => withLogin(code,user,async c => {
    await step(code+".1",user,"driver denied",async () => { await call(c); },"42501");
    if (read) await step(code+".2",user,"constructor denied",async () => { await build(c); },"42501");
    await step(code+".3",user,"direct helper denied",async () => {
      await c.query(`SELECT * FROM ${s}.${helper}(NULL::uuid)`);
    },"42501");
    await step(code+".4",user,"direct proof read denied",async () => {
      await c.query(`SELECT id FROM ${s}.${proof}`);
    },"42501");
  });
  await reject("A04");
  await step("A05", `${L}→${W}/${T}`, "grant exact signatures", () => rights(true));
  await step("A06", L, "catalog mapping and ACLs", () => inspect(ctx,spec));
  await withLogin("A07",user,c => perform(ctx,c,call));
  await step("A22", `${L}→${W}/${T}`, "revoke signatures", () => rights(false));
  await reject("A23");
  await step("A24", `${L}→${T}`, "remove schema, no residual objects or public changes", async () => {
    await a.query(`BEGIN; SET LOCAL ROLE ${T}; REVOKE USAGE ON SCHEMA ${s} FROM ${user},${W};
      DROP SCHEMA ${s} CASCADE; RESET ROLE; COMMIT;`);
    assert.deepEqual(await q(a,"SELECT to_regnamespace($1),count(*)::int FROM pg_class WHERE oid=ANY($2::oid[])",
      [s,Object.values(ctx.ids)]), [[null,0]]);
    assert.deepEqual(await footprint(a), original);
  });
}
