import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { migrationRole as L } from "./paths.mjs";
import { columns, gate, helper, O, proof } from "./proof-probe-source.mjs";
import { chainSql, declaration, entries, expectedLabels, headProbe, probeName, referenceSql, rowId, sourceManifest, targets, uuid } from "./ordinary-chain-source.mjs";

const operations = "egress_management_operations";
const plan = "egress_private_write_set_items";
const seal = "egress_private_write_set_seals";
const consumption = "egress_private_write_consumptions";
const finalization = "egress_private_write_finalizations";
const registry = "b3_2_version_registry";
const synthetic = targets.map(t => "b32_" + t);
const business = [proof,operations,plan,seal,consumption,finalization,...synthetic];
const payloads = [{ n: 1, tag: "甲" }, { n: 2, tag: "乙" }];
export const scenarios = { positive: null, N1: "empty_plan", N2: "missing_seal", N3: "set_mismatch" };

const rows = async (c, text, values) => (await c.query({ text, values, rowMode: "array" })).rows;
const exact = (actual, expected) => assert.deepEqual(actual.sort(), expected.sort());

export { rows, inspect, verifyAsT, snapshot, digest, plan, seal, consumption, finalization, synthetic };

// Preserve all rows (including negative attnums and the dropped writeSet slot).
// Only the random namespace differs across instances. Resolve object identities by
// qualified name; numeric OIDs are local to a cluster and are verified separately.
async function readCatalog(c,s) {
  const select = async sql => {
    const result = await rows(c,sql,[s]);
    return result.map(row => row.map(value => typeof value === "string" ? value.replaceAll(s,"probe") : value));
  };
  const attributes = await select(`SELECT r.relname,a.attnum,a.attname,t.typnamespace::regnamespace::text,
      t.typname,a.atttypmod,a.attnotnull,a.atthasdef,a.attisdropped,
      coll.collnamespace::regnamespace::text,coll.collname
    FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid
    LEFT JOIN pg_type t ON t.oid=a.atttypid LEFT JOIN pg_collation coll ON coll.oid=a.attcollation
    WHERE r.relnamespace=$1::regnamespace AND r.relkind='r' ORDER BY r.relname,a.attnum`);
  const constraints = await select(`SELECT r.relname,k.conname,k.contype,k.conkey,k.confkey,
      pg_get_constraintdef(k.oid,false),k.condeferrable,k.condeferred,k.convalidated,
      ref.relnamespace::regnamespace::text,ref.relname,k.confupdtype,k.confdeltype,k.confmatchtype,
      idx.relnamespace::regnamespace::text,idx.relname
    FROM pg_constraint k JOIN pg_class r ON r.oid=k.conrelid
    LEFT JOIN pg_class ref ON ref.oid=k.confrelid LEFT JOIN pg_class idx ON idx.oid=k.conindid
    WHERE r.relnamespace=$1::regnamespace ORDER BY r.relname,k.conname`);
  const indexes = await select(`SELECT r.relname,idx.relname,i.indisunique,i.indisprimary,
      i.indisvalid,i.indisready,i.indimmediate,pg_get_indexdef(i.indexrelid),idx.relnamespace::regnamespace::text
    FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class idx ON idx.oid=i.indexrelid
    WHERE r.relnamespace=$1::regnamespace ORDER BY r.relname,idx.relname`);
  return { attributes,constraints,indexes };
}

function catalogSummary(catalog) {
  return Object.fromEntries([...business,gate,registry].map(name => {
    const parts = Object.values(catalog).map(rows => rows.filter(row => row[0] === name));
    assert(parts.every(part => part.length > 0));
    return [name,[...parts.map(part => part.length),createHash("sha256").update(JSON.stringify(parts)).digest("hex")]];
  }));
}

// Read before rolling back the reference, and separately in each test cluster.
// Built-in type OIDs are also rendered as names so TABLE modes and order are reviewable.
async function readObjects(c,s) {
  const [[ns]] = await rows(c,"SELECT oid FROM pg_namespace WHERE nspname=$1",[s]);
  const relations = Object.fromEntries(await rows(c,`SELECT relname,oid FROM pg_class
    WHERE relnamespace=$1 AND relkind='r' ORDER BY relname`,[ns]));
  exact(Object.keys(relations),[...business,gate,registry]);
  const types = await rows(c,`SELECT oid FROM pg_type WHERE typnamespace=$1
    AND typname='ManagementState' AND typtype='e'`,[ns]);
  assert.equal(types.length,1);
  const [[enumOid]] = types;
  const labels = await rows(c,`SELECT enumlabel,enumsortorder FROM pg_enum
    WHERE enumtypid=$1 ORDER BY enumsortorder`,[enumOid]);
  assert.deepEqual(labels,expectedLabels.map((name,i) => [name,i+1]));
  const definitions = await rows(c,`SELECT proname,oid,prosrc,json_build_object(
      'inputs',oidvectortypes(proargtypes),'proargtypes',proargtypes::oid[],
      'arguments',pg_get_function_arguments(oid),'identity',pg_get_function_identity_arguments(oid),
      'proargnames',proargnames,'proargmodes',proargmodes,'proallargtypes',proallargtypes,
      'prorettype',prorettype,'returns',prorettype::regtype::text,
      'result',pg_get_function_result(oid),'proretset',proretset,
      'provolatile',provolatile,'proparallel',proparallel,'prosecdef',prosecdef,'proconfig',proconfig)
    FROM pg_proc WHERE pronamespace=$1 ORDER BY proname`,[ns]);
  const procedures = Object.fromEntries(definitions.map(([name,oid,body,profile]) => {
    assert.deepEqual([profile.provolatile,profile.proparallel],["v","u"]);
    return [name,{ oid,profile,bodyHash:createHash("sha256").update(body).digest("hex") }];
  }));
  assert.equal(definitions.length,15);
  assert.equal(Object.keys(procedures).length,15);
  const h = procedures[helper].profile;
  assert.deepEqual(h.proargnames,["p_proof_id","plan_ordinal","proof_xmin","consumption_xmin","finalization_xmin"]);
  assert.deepEqual(h.proargmodes,["i","t","t","t","t"]);
  assert.deepEqual([h.inputs,h.returns,h.proretset,h.result],["uuid","record",true,
    "TABLE(plan_ordinal bigint, proof_xmin xid, consumption_xmin xid, finalization_xmin xid)"]);
  return { schema:s,ns,relations,enumOid,labels,procedures };
}

// Called once by the launcher in a dedicated, disposable PG16.15 cluster, before
// starting the eight test clusters. No catalog from an experiment enters this path.
export async function buildReference({first,step,T}) {
  const s = "b32_reference_" + randomBytes(8).toString("hex");
  let expected;
  await step("R01",`${L}→${T}`,"independent frozen DDL reference",async () => {
    await first.query(referenceSql(s));
    expected = await readCatalog(first,s);
    assert.equal(expected.indexes.length,14);
    assert.equal(expected.constraints.filter(row => row[2] === "f").length,6);
    const summary = catalogSummary(expected);
    expected.objects = await readObjects(first,s);
    await first.query("ROLLBACK");
    assert.deepEqual(await rows(first,"SELECT to_regnamespace($1)",[s]),[[null]]);
    return { summary, ...expected };
  });
  return expected;
}

async function inspect({ first: c, s, T, W, trace, expectedCatalog }) {
  const [[ns, owner]] = await rows(c, "SELECT oid,nspowner::regrole::text FROM pg_namespace WHERE nspname=$1",[s]);
  assert.equal(owner,T);
  const access = await rows(c, `SELECT grantor::regrole::text,grantee::regrole::text,privilege_type,is_grantable
    FROM pg_namespace CROSS JOIN LATERAL aclexplode(nspacl) WHERE oid=$1`,[ns]);
  exact(access,[[T,T,"USAGE",false],[T,T,"CREATE",false],[T,W,"USAGE",false],[T,O,"USAGE",false]]);
  const tables = await rows(c,`SELECT relname,oid,relowner::regrole::text,relacl::text
    FROM pg_class WHERE relnamespace=$1 AND relkind='r' ORDER BY relname`,[ns]);
  const ids = Object.fromEntries(tables);
  const actual = await readCatalog(c,s);
  assert.deepEqual(actual.attributes,expectedCatalog.attributes);
  assert.deepEqual(actual.constraints,expectedCatalog.constraints);
  assert.deepEqual(actual.indexes,expectedCatalog.indexes);
  const catalog = catalogSummary(actual);
  exact(Object.keys(ids),[...business,gate,registry]);
  for (const [name,,who,acl] of tables) {
    assert.equal(who,T);
    assert.equal(acl,`{${T}=arwdDxt/${T}${synthetic.includes(name) ? `,${W}=d/${T}` : ""}}`);
  }
  const direct = await rows(c,`SELECT relname,attname,privilege_type,grantor::regrole::text,
    grantee::regrole::text,is_grantable FROM pg_class JOIN pg_attribute ON attrelid=oid
    CROSS JOIN LATERAL aclexplode(attacl) WHERE relnamespace=$1 AND relkind='r'`,[ns]);
  const expected = [];
  function right(name,p,names) {
    for (const col of names) expected.push([name,col,p,T,W,false]);
  }
  for (const [name,names] of Object.entries(columns)) {
    right(name,"SELECT",names);
    if (name === proof) right(name,"INSERT",["id","operationId","phase","fixtureTargets"]);
    else if (name === operations) right(name,"UPDATE",["status","commitProofId"]);
    else if (name !== registry) right(name,"INSERT",names);
    if (synthetic.includes(name)) right(name,"UPDATE",["payload","version"]);
  }
  exact(direct,expected);
  const functions = await rows(c,`SELECT proname,oid,proowner::regrole::text,prosecdef,proacl::text,proconfig
    FROM pg_proc WHERE pronamespace=$1 ORDER BY proname`,[ns]);
  const funcs = Object.fromEntries(functions);
  const probe = await readObjects(c,s);
  assert.deepEqual(probe.relations,ids);
  assert.deepEqual(probe.labels,expectedCatalog.objects.labels);
  const { objects,manifest } = sourceManifest(s,trace,expectedCatalog.objects,probe);
  assert.equal(functions.length,15);
  for (const [name,,who,definer,acl,config] of functions) {
    assert.equal(funcs[name],probe.procedures[name].oid);
    const entry = entries.some(sig => sig.startsWith(name + "("));
    const writer = entry || name === probeName("b32_proof_commit_gate");
    assert.deepEqual([who,definer,acl],[writer ? W : T,writer || name === helper,
      entry ? `{${O}=X/${W}}` : name === helper ? `{${W}=X/${T}}` : "{}"]);
    assert.deepEqual(config,[[probeName("b32_reject_mutation"),"b32_guard_foundation"].includes(name) ?
      "search_path=pg_catalog" : "search_path=pg_catalog, pg_temp"]);
  }
  const triggers = await rows(c,`SELECT t.oid,tgname,tgrelid,tgfoid,tgtype,tgenabled,tgnargs,tgdeferrable,
    tginitdeferred,tgconstraint,co.conrelid,co.condeferrable,co.condeferred,tgparentid,tgqual
    FROM pg_trigger t JOIN pg_class c ON c.oid=tgrelid LEFT JOIN pg_constraint co ON co.oid=tgconstraint
    WHERE relnamespace=$1 AND NOT tgisinternal ORDER BY t.oid`,[ns]);
  const bindings = [
    [proof,"b32_proof_insert_guard",7],[proof,"b32_proof_commit_gate",5],
    [plan,"b32_plan_insert_guard",7],[seal,"b32_seal_insert_guard",7],
    [consumption,"b32_consumption_insert_guard",7],[finalization,"b32_finalization_insert_guard",7],
    ...synthetic.flatMap(t => [[t,"b32_synthetic_before_guard",31],[t,"b32_synthetic_after_verifier",29]]),
    ...[gate,proof,plan,seal,consumption,finalization].map(t => [t,"immutable_evidence",58,"b32_reject_mutation"]),
    [registry,"immutable_version_registry",62,"b32_reject_mutation"],
    [operations,"foundation_history",27,"b32_guard_foundation"],[operations,"foundation_no_truncate",34,"b32_reject_mutation"],
  ];
  assert.equal(triggers.length,bindings.length);
  for (const [table,name,type,fn=name] of bindings) {
    const t = triggers.find(row => row[1] === name && row[2] === ids[table]);
    const deferred = name === "b32_proof_commit_gate";
    const functionOid = funcs[probeName(fn)];
    assert(t && t[0] && functionOid);
    assert.deepEqual(t.slice(3,9),[functionOid,type,"O",0,deferred,deferred]);
    if (deferred) assert(t[9] && t[10] === ids[proof] && t[11] && t[12]);
    else assert.equal(t[9],0);
    assert.deepEqual(t.slice(13),[0,null]);
  }
  return { schema:s, ns, tables, functions, triggers, catalog, sourceSchema:expectedCatalog.objects.schema,
    probe, objects, manifest, columnGrants:direct.length };
}

async function verifyAsT(ctx, action) {
  const { second: v, T } = ctx;
  await v.query(`BEGIN; SET LOCAL ROLE ${T}`);
  assert.deepEqual(await rows(v,"SELECT session_user,current_user,pg_backend_pid()"),[[L,T,v.processID]]);
  try {
    return await action(v);
  } finally {
    await v.query("ROLLBACK");
    assert.equal(v.getTransactionStatus(),"I");
  }
}

async function snapshot(v,s) {
  const counts = await rows(v,business.map(t => `SELECT '${t}',count(*)::int FROM ${s}.${t}`).join(" UNION ALL "));
  const versions = await rows(v,`SELECT kind,version,implementation FROM ${s}.${registry} ORDER BY kind`);
  assert.equal(versions.length,6);
  assert(versions.every(row => row[1] === 1));
  const fixed = await rows(v,`SELECT id,xmin::text FROM ${s}.${gate}`);
  assert.equal(fixed.length,1);
  assert.equal(fixed[0][0],1);
  return { counts:Object.fromEntries(counts),versions,fixed };
}

// PostgreSQL supplies canonical jsonb::text. Hash its UTF-8 bytes independently in Node.
async function digest(v,value) {
  const [[text]] = await rows(v,"SELECT $1::jsonb::text",[JSON.stringify(value)]);
  return createHash("sha256").update(text,"utf8").digest();
}

async function verifyCommitted(v,ctx) {
  const { s,W,tx } = ctx;
  const { id,pid,xid,time } = tx;
  const xmin = String(BigInt(xid) & 0xffffffffn);
  const observed = {};
  async function read(t, timestamp) {
    const { rows: records } = await v.query(`SELECT *,xmin::text AS x${timestamp ? `,"${timestamp}"::text AS stamp` : ""}
      FROM ${s}.${t} ${[plan,consumption,finalization].includes(t) ? 'ORDER BY ordinal' : ''}`);
    observed[t] = records.map(row => row.x);
    for (const row of records) {
      assert.equal(row.x,xmin);
      delete row.x;
      if (timestamp) {
        assert.equal(row.stamp,time);
        delete row.stamp;
        delete row[timestamp];
      }
    }
    return records;
  }
  assert.deepEqual(await read(proof,"createdAt"),[{ id,backendPid:pid,transactionId:xid,operationId:null,
    phase:"ORDINARY",sessionRole:O,writerRole:W,projectionVersion:1,digestVersion:1,proofSchemaVersion:1,
    rowIdEncodingVersion:1,fixtureTargets:declaration }]);
  const plans = await read(plan);
  const consumed = await read(consumption,"consumedAt");
  const finalized = await read(finalization,"finalizedAt");
  const items = [];
  for (const [i,tableId] of targets.entries()) {
    const [actual] = await read(synthetic[i]);
    assert.deepEqual(actual,{id:uuid,payload:payloads[i],version:"1"});
    const d = await digest(v,{tableId,rowId,payload:actual.payload});
    const common = {proofId:id,ordinal:String(i+1),tableId,rowId,action:"INSERT",projectionVersion:1,digestVersion:1};
    const evidence = {...common,operationId:null,oldDigest:null,newDigest:d};
    assert.deepEqual(plans[i],{...evidence,oldRowExisted:false,beforeImageVersion:1,oldKey:null,newKey:rowId,
      rowIdEncodingVersion:1,newPayload:payloads[i]});
    assert.deepEqual(consumed[i],evidence);
    assert.deepEqual(finalized[i],{...common,actualDigest:d,rowExists:true});
    items.push([i+1,tableId,"INSERT",rowId,null,false,1,null,null,rowId,d.toString("hex"),1,1,1,actual.payload]);
  }
  const sealDigest = await digest(v,[id,"ORDINARY",null,pid,xid,O,W,1,1,1,2,items]);
  assert.deepEqual(await read(seal,"sealedAt"),[{proofId:id,planCount:"2",planDigest:sealDigest,
    digestVersion:1,sealDigestAlgorithmVersion:1}]);
  return observed;
}

function checkEvents(ctx, events, committing) {
  const { trace, scenario, tx, W, T } = ctx;
  if (!trace) return assert.deepEqual(events,[]);
  const expected = [];
  function add(name,depth=0,detail="ok",role=W) {
    expected.push([name,role,O,String(depth),String(tx.pid),tx.xid,detail]);
  }
  add("head"); add("helper",0,"lock",T); add("locked",0,"ok",T); add("lockReturned");
  add("proofBefore",1); add("proofGenerated",1);
  if (scenario !== "N1") {
    for (let i=0; i<2; i++) {
      add("prepare"); add("planBefore",1); add("planChecked",1);
    }
  }
  if (scenario === "N3" || scenario === "positive") {
    add("seal"); add("sealBefore",1); add("sealChecked",1);
  }
  if (scenario === "positive") {
    add("execute");
    for (const name of targets) {
      add("syntheticBefore",1,name); add("consumptionBefore",2); add("consumedOne",1);
      add("syntheticAfter",1,name); add("finalizationBefore",2); add("finalizedOne",1); add("insertedOne");
    }
    add("executed");
  }
  if (committing) {
    for (const n of [1,2,3]) add("gate"+n,1);
    if (scenario !== "N1") { add("gate4",1); add("gate5",1); }
    if (scenario === "positive" || scenario === "N3") add("gate6",1);
    if (scenario === "positive") {
      add("helper",1,"scope",T); add("scopeRead",1,"ok",T); add("gate7",1); add("gatePassed",1);
    } else add(scenarios[scenario],1);
  }
  assert.deepEqual(events,expected);
}

async function drive(c,ctx) {
  const { s,step,scenario,second:v,T } = ctx;
  const label = scenarios[scenario];
  const events = [];
  const owner = `${L}→${T}`;
  c.onNotice(message => {
    if (/^ordinary\|\w+\|b3_2_\w+\|b3_2_\w+\|\d+\|\d+\|\d+\|(ok|invalid|lock|scope|synthetic_protected_rows(?:_alt)?)$/u.test(message)) {
      events.push(message.split("|").slice(1));
    }
  });
  const tx = ctx.tx = {};
  await step("C10",O,"one top-level transaction with real O login",async () => {
    await c.query("BEGIN");
    const [[login,current,pid,xid,time]] = await rows(c,`SELECT session_user,current_user,
      pg_backend_pid(),pg_current_xact_id()::text,transaction_timestamp()::text`);
    assert.deepEqual([login,current,pid],[O,O,c.processID]);
    assert.notEqual(pid,v.processID);
    Object.assign(tx,{pid,xid,time});
    return {login,current,pid,xid,verifier:v.processID};
  });
  await step("C11",O,"proof-head returns one uuid",async () => {
    const result = await rows(c,`SELECT ${s}.${headProbe}($1::jsonb)`,[JSON.stringify(declaration)]);
    assert.equal(result.length,1);
    [[tx.id]] = result;
    assert.match(tx.id,/^[a-f0-9-]{36}$/u);
  });
  const nowait = `SELECT id FROM ${s}.${gate} WHERE id=1 FOR UPDATE NOWAIT`;
  await step("C12",owner,"competitor on gate",async () => {
    await v.query(`BEGIN; SET LOCAL ROLE ${T}`);
    assert.deepEqual(await rows(v,"SELECT session_user,current_user"),[[L,T]]);
  });
  await step("C13",owner,"head holds gate lock",async () => { await v.query(nowait); },"55P03");
  await step("C14",owner,"competitor rolled back, O transaction active",async () => {
    await v.ready();
    await v.query("ROLLBACK");
    assert.equal(v.getTransactionStatus(),"I");
    assert.equal(c.getTransactionStatus(),"T");
  });
  if (scenario !== "N1") {
    for (const [i,name] of targets.entries()) {
      await step("C2"+i,O,`prepare ${name} INSERT ordinal ${i+1}`,async () => {
        const result = await rows(c,`SELECT ${s}.b3_2_ordinary_prepare_fixture($1,'INSERT',$2,$3::jsonb,'1','1','1')`,
          [name,rowId,JSON.stringify(payloads[i])]);
        assert.deepEqual(result,[[String(i+1)]]);
      });
    }
  }
  if (scenario === "N3" || !label) {
    await step("C22",O,"seal returns original proof id",async () => {
      assert.deepEqual(await rows(c,`SELECT ${s}.b3_2_ordinary_seal_fixture()`),[[tx.id]]);
    });
  }
  if (!label) await step("C23",O,"execute both targets",async () => {
    assert.equal((await c.query(`SELECT ${s}.b3_2_ordinary_execute_fixture()`)).rowCount,1);
  });
  await step("C24",O,"same top-level xid, no premature gate",async () => {
    assert.deepEqual(await rows(c,"SELECT pg_backend_pid(),pg_current_xact_id()::text,current_user"),[[tx.pid,tx.xid,O]]);
    assert.equal(c.getTransactionStatus(),"T");
    checkEvents(ctx,events,false);
    return { beforeCommit:events.length };
  });
  await step("C25",O,"real COMMIT",async () => {
    const result = await c.query("COMMIT");
    assert.equal(result.command,"COMMIT");
    return result.command;
  },label ? "PZ004" : "00000",label);
  await step("C26",O,"ReadyForQuery idle without further SQL",async () => {
    // Failed COMMIT can reject before the server delivers ReadyForQuery. Never repair with ROLLBACK.
    for (let i=0; i<100 && c.getTransactionStatus() !== "I"; i++) await delay(10);
    assert.equal(c.getTransactionStatus(),"I");
    return { status:"I",events };
  });
  await step("C27",O,"exact event sequence, roles, depth, pid and xid",() => checkEvents(ctx,events,true));
  await step("C30",owner,"independent post-COMMIT readback and lock release",() => verifyAsT(ctx,async db => {
    assert.deepEqual(await rows(db,nowait),[[1]]);
    const after = await snapshot(db,s);
    assert.deepEqual(after.fixed,ctx.initial.fixed);
    assert.deepEqual(after.versions,ctx.initial.versions);
    const expected = label ? business.map(() => 0) : [1,0,2,1,2,2,1,1];
    assert.deepEqual(after.counts,Object.fromEntries(business.map((name,i) => [name,expected[i]])));
    const xmin = label ? {} : await verifyCommitted(db,ctx);
    return { counts:after.counts,xmin,verifier:db.processID };
  }));
}

export async function testOrdinary(base, scenario, trace, expectedCatalog) {
  const { first:a, T,W,step,withLogin } = base;
  const s = "b32_ordinary_" + randomBytes(8).toString("hex");
  const ctx = { ...base,s,scenario,trace,expectedCatalog };
  const owner = `${L}→${T}`;
  await step("C01",owner,"create probe from frozen definitions",async () => {
    await a.query(chainSql(s,T,W,trace));
    assert.equal(a.getTransactionStatus(),"I");
  });
  await step("C02",L,"exact ACLs, bindings and deferred constraint",() => inspect(ctx));
  await step("C03",owner,"verified empty baseline",() => verifyAsT(ctx,async v => {
    ctx.initial = await snapshot(v,s);
    assert(Object.values(ctx.initial.counts).every(n => n===0));
    assert.deepEqual(await rows(v,`SELECT id FROM ${s}.${gate} WHERE id=1 FOR UPDATE NOWAIT`),[[1]]);
  }));
  await withLogin("C04",O,async c => {
    await step("C05",O,"no direct proof SELECT",async () => { await c.query(`SELECT id FROM ${s}.${proof}`); },"42501");
    await step("C06",O,"no direct plan writes",async () => {
      assert.deepEqual(await rows(c,`SELECT has_any_column_privilege($1,'INSERT,UPDATE'),
        has_table_privilege($1,'DELETE,TRUNCATE')`,[s+"."+plan]),[[false,false]]);
    });
  });
  await withLogin("C07",O,c => drive(c,ctx));
  await dropProbe(ctx);
}

export async function dropProbe({ first:a, step, T, W, s }) {
  await step("C31",`${L}→${T}`,"revoke temporary access and drop only this probe",async () => {
    await a.query(`BEGIN; SET LOCAL ROLE ${W};
      REVOKE EXECUTE ON FUNCTION ${entries.map(sig => s+"."+sig).join(",")} FROM ${O};
      SET LOCAL ROLE ${T}; REVOKE USAGE ON SCHEMA ${s} FROM ${O},${W};
      DROP SCHEMA ${s} CASCADE; RESET ROLE; COMMIT;`);
    assert.deepEqual(await rows(a,"SELECT to_regnamespace($1)",[s]),[[null]]);
  });
}
