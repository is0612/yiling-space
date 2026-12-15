import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { migrationRole as L } from "./paths.mjs";
import { gate, O, proof } from "./proof-probe-source.mjs";
import { chainSql, headProbe, rowId, targets, uuid } from "./ordinary-chain-source.mjs";
import {
  consumption, digest, dropProbe, finalization, inspect, plan, rows, seal, snapshot, synthetic, verifyAsT,
} from "./test-ordinary-chain.mjs";

// B1-A / B2-A. The only setup write is a committed ORDINARY INSERT through O.
// N3 uses the main UPDATE branch (R2:1286). N4 uses the alternate DELETE branch.
export const scenarios = [
  ["P1",0,"UPDATE"], ["P2",1,"UPDATE"], ["P3",0,"DELETE"], ["P4",1,"DELETE"],
  ["N1",0,"UPDATE","missingTarget"], ["N2",1,"DELETE","missingTarget"],
  ["N3",0,"UPDATE","equalProjection"], ["N4",1,"DELETE","deleteNonNull"],
];
const initialPayload = { n:1, tag:"甲" };
const changedPayload = { n:2, tag:"乙" };
const evidence = [proof,plan,seal,consumption,finalization];
const hexDigest = async (v,input) => (await digest(v,input)).toString("hex");

async function readState(ctx) {
  return verifyAsT(ctx,async v => {
    const { s,tableId,table } = ctx;
    assert.deepEqual(await rows(v,`SELECT id FROM ${s}.${gate} WHERE id=1 FOR UPDATE NOWAIT`),[[1]]);
    const state = await snapshot(v,s);
    assert.equal(state.counts.egress_management_operations,0);
    assert.equal(state.counts[synthetic.find(t => t !== table)],0);
    const result = { ...state, verifier:v.processID, target:null };
    // Preserve int8/xid8 as strings, microseconds as server text, bytea as hex.
    for (const [i,t] of evidence.entries()) {
      const time = ["createdAt",null,"sealedAt","consumedAt","finalizedAt"][i];
      const stamp = time ? `, "${time}"::text AS stamp` : "";
      const { rows:records } = await v.query(`SELECT *, xmin::text AS xmin${stamp}
        FROM ${s}.${t} ORDER BY "${t === proof ? "id" : "proofId"}"`);
      assert.equal(records.length,state.counts[t]);
      for (const row of records) {
        if (time) {
          row[time] = row.stamp;
          delete row.stamp;
        }
        for (const [key,value] of Object.entries(row)) {
          if (Buffer.isBuffer(value)) row[key] = value.toString("hex");
        }
      }
      result[t] = records;
    }
    const { rows:records } = await v.query(`SELECT *, xmin::text AS xmin FROM ${s}.${table} FOR UPDATE NOWAIT`);
    assert.equal(records.length,state.counts[table]);
    assert(records.length <= 1);
    if (records.length) {
      const [actual] = records;
      assert.equal(actual.id,uuid);
      const projection = { tableId,rowId,payload:actual.payload };
      result.target = { ...actual, projection, digest:await hexDigest(v,projection) };
    }
    return result;
  });
}

// Validate the single new set against V's actual rows. The setup set, if any,
// must remain byte-for-byte identical. B2-A compares tuple xmin directly.
async function verifySet(ctx,tx,before,after) {
  const { tableId,W } = ctx;
  const { id,pid,xid,time,action,payload } = tx;
  const old = before.target;
  const current = after.target;
  const exists = action !== "DELETE";
  assert.deepEqual(after.fixed,before.fixed);
  assert.deepEqual(after.versions,before.versions);
  if (exists) {
    assert.deepEqual(current.payload,payload);
    assert.equal(current.version,String(BigInt(old?.version ?? 0)+1n));
    if (old) assert.notDeepEqual(current.payload,old.payload);
  } else assert.equal(current,null);
  const [p,item,sealed,consumed,final] = evidence.map(t => {
    const key = t === proof ? "id" : "proofId";
    const added = after[t].filter(row => row[key] === id);
    assert.equal(added.length,1);
    assert.deepEqual(after[t].filter(row => row[key] !== id),before[t]);
    return added[0];
  });
  const xmin = p.xmin;
  assert.equal(consumed.xmin,xmin);
  assert.equal(final.xmin,xmin);
  assert.equal(xmin,String(BigInt(xid) & 0xffffffffn));
  if (current) assert.equal(current.xmin,xmin);
  assert.deepEqual(p,{ id,backendPid:pid,transactionId:xid,operationId:null,phase:"ORDINARY",
    sessionRole:O,writerRole:W,projectionVersion:1,digestVersion:1,proofSchemaVersion:1,rowIdEncodingVersion:1,
    fixtureTargets:[{tableId,rowId,action}],createdAt:time,xmin });
  const common = { proofId:id,ordinal:"1",tableId,rowId,action,projectionVersion:1,digestVersion:1 };
  const images = { ...common,operationId:null,oldDigest:old?.digest ?? null,newDigest:current?.digest ?? null };
  assert.deepEqual(item,{ ...images,oldRowExisted:!!old,beforeImageVersion:1,oldKey:old ? rowId : null,
    newKey:exists ? rowId : null,rowIdEncodingVersion:1,newPayload:payload,xmin });
  assert.deepEqual(consumed,{ ...images,consumedAt:time,xmin });
  assert.deepEqual(final,{ ...common,actualDigest:exists ? current.digest : item.oldDigest,
    rowExists:exists,finalizedAt:time,xmin });
  const entry = [Number(item.ordinal),item.tableId,item.action,item.rowId,item.operationId,item.oldRowExisted,
    item.beforeImageVersion,item.oldKey,item.oldDigest,item.newKey,item.newDigest,item.projectionVersion,
    item.digestVersion,item.rowIdEncodingVersion,item.newPayload];
  const input = [p.id,p.phase,p.operationId,p.backendPid,p.transactionId,p.sessionRole,p.writerRole,
    p.proofSchemaVersion,p.rowIdEncodingVersion,1,1,[entry]];
  const planDigest = await verifyAsT(ctx,v => hexDigest(v,input));
  assert.deepEqual(sealed,{ proofId:id,planCount:"1",planDigest,digestVersion:1,
    sealDigestAlgorithmVersion:1,sealedAt:time,xmin });
  return { id,action,xmin,planDigest };
}

function checkEvents(ctx,tx,events,committed) {
  const { trace,T,W,rejection,tableId,action } = ctx;
  if (!trace) return assert.deepEqual(events,[]);
  const expected = [];
  function add(name,depth=0,detail="ok",role=W) {
    expected.push([name,role,O,String(depth),String(tx.pid),tx.xid,detail]);
  }
  add("head"); add("helper",0,"lock",T); add("locked",0,"ok",T); add("lockReturned");
  add("targetLock",0,rejection === "missingTarget" ? "missing" : "held");
  if (rejection !== "missingTarget") {
    add("proofBefore",1); add("proofGenerated",1); add("prepare");
  }
  if (rejection) add(rejection);
  else {
    const image = tableId+"_"+action;
    const count = action === "UPDATE" ? "one" : "zero";
    add("planBefore",1); add("planChecked",1); add("seal"); add("sealBefore",1); add("sealChecked",1);
    add("execute"); add("syntheticBefore",1,image); add("consumptionBefore",2); add("consumedOne",1);
    add("syntheticAfter",1,image); add("finalRead",1,count); add("finalizationBefore",2);
    add("finalizedOne",1); add("affectedOne"); add("executed");
    if (committed) {
      for (let i=1;i<=6;i++) add("gate"+i,1);
      add("helper",1,"scope",T); add("scopeRead",1,"ok",T);
      add("gate7",1); add("gateCount",1,count); add("gatePassed",1);
    }
  }
  assert.deepEqual(events,expected);
}

async function checkLock(ctx,c,table) {
  const { second:v,step,owner,s,T } = ctx;
  await step("A13."+table,owner,"independent competitor",async () => {
    await v.query(`BEGIN; SET LOCAL ROLE ${T}`);
    assert.deepEqual(await rows(v,"SELECT session_user,current_user,pg_backend_pid()"),[[L,T,v.processID]]);
  });
  try {
    await step("A14."+table,owner,"NOWAIT denied while head holds row",async () => {
      await v.query(`SELECT id FROM ${s}.${table} WHERE id=$1 FOR UPDATE NOWAIT`,[table === gate ? 1 : uuid]);
    },"55P03");
    await v.ready();
  } finally {
    await v.query("ROLLBACK");
  }
  assert.equal(v.getTransactionStatus(),"I");
  assert.equal(c.getTransactionStatus(),"T");
}

async function begin(c,ctx,action,payload) {
  await c.query("BEGIN");
  const [[login,current,pid,xid,time]] = await rows(c,`SELECT session_user,current_user,
    pg_backend_pid(),pg_current_xact_id()::text,transaction_timestamp()::text`);
  assert.deepEqual([login,current,pid],[O,O,c.processID]);
  assert.notEqual(pid,ctx.second.processID);
  assert.equal(c.getTransactionStatus(),"T");
  return { login,current,pid,xid,time,action,payload };
}

async function head(c,{s,tableId},tx) {
  const declaration = [{tableId,rowId,action:tx.action}];
  const result = await rows(c,`SELECT ${s}.${headProbe}($1::jsonb)`,[JSON.stringify(declaration)]);
  assert.equal(result.length,1);
  [[tx.id]] = result;
  assert.match(tx.id,/^[a-f0-9-]{36}$/u);
  return tx.id;
}

async function prepare(c,{s,tableId},tx) {
  const result = await rows(c,`SELECT ${s}.b3_2_ordinary_prepare_fixture($1,$2,$3,$4::jsonb,'1','1','1')`,
    [tableId,tx.action,rowId,tx.payload === null ? null : JSON.stringify(tx.payload)]);
  assert.deepEqual(result,[["1"]]);
}

async function execute(c,{s},tx) {
  assert.deepEqual(await rows(c,`SELECT ${s}.b3_2_ordinary_seal_fixture()`),[[tx.id]]);
  assert.equal((await c.query(`SELECT ${s}.b3_2_ordinary_execute_fixture()`)).rowCount,1);
  assert.deepEqual(await rows(c,"SELECT pg_backend_pid(),pg_current_xact_id()::text,current_user"),[[tx.pid,tx.xid,O]]);
  assert.equal(c.getTransactionStatus(),"T");
}

async function finish(c,command) {
  const result = await c.query(command);
  assert.equal(result.command,command);
  const status = c.getTransactionStatus();
  assert.equal(status,"I");
  return { command:result.command,status };
}

async function runChange(c,ctx,before,setup) {
  const { step,action,rejection,table,owner,tableId } = ctx;
  const missing = rejection === "missingTarget";
  const events = [];
  c.onNotice(message => {
    if (/^ordinary\|\w+\|b3_2_\w+\|b3_2_\w+\|\d+\|\d+\|\d+\|(ok|invalid|lock|scope|held|missing|one|zero|synthetic_protected_rows(?:_alt)?_(?:UPDATE|DELETE))$/u.test(message)) {
      events.push(message.split("|").slice(1));
    } else events.push(["unexpected"]);
  });
  let tx;
  try {
    let payload = action === "UPDATE" || rejection === "deleteNonNull" ? changedPayload : null;
    if (rejection === "equalProjection") {
      // Reorder keys and use PostgreSQL JSONB equality, never digest equality.
      const { n,tag } = before.target.payload;
      payload = { tag,n };
      await step("A09",owner,"distinct input text, equal JSONB projections",() => verifyAsT(ctx,async v => {
        const left = JSON.stringify(before.target.projection);
        const right = JSON.stringify({tableId,rowId,payload});
        assert.notEqual(left,right);
        assert.deepEqual(await rows(v,"SELECT $1::jsonb = $2::jsonb",[left,right]),[[true]]);
        return { equal:true };
      }));
    }
    await step("A10",O,"new O transaction after V baseline",async () => {
      tx = await begin(c,ctx,action,payload);
      if (setup) {
        assert.notEqual(tx.pid,setup.pid);
        assert.notEqual(tx.xid,setup.xid);
      }
      return { ...tx };
    });
    const denied = ["PZ002","plan_state"];
    await step("A11",O,"proof-head",() => head(c,ctx,tx),...missing ? denied : []);
    if (!missing) {
      await checkLock(ctx,c,gate);
      await checkLock(ctx,c,table);
      await step("A15",O,"prepare",() => prepare(c,ctx,tx),...rejection ? denied : []);
    }
    if (rejection) {
      await step("A16",O,"aborted transaction, explicit rollback",async () => {
        await c.ready();
        return { from:"E",...await finish(c,"ROLLBACK") };
      });
    } else {
      await step("A17",O,"seal and execute, no early gate",async () => {
        await execute(c,ctx,tx);
        checkEvents(ctx,tx,events,false);
        return { beforeCommit:events.length };
      });
      await step("A18",O,"real COMMIT",() => finish(c,"COMMIT"));
    }
  } finally {
    await step("A19",O,"fixed events in arrival order",() => ({ events,status:c.getTransactionStatus() }));
  }
  await step("A20",O,"exact first branch, roles, depth, backend, xid and gate order",
    () => checkEvents(ctx,tx,events,!rejection));
  return tx;
}

export async function testChange(base,[scenario,index,action,rejection],trace,expectedCatalog,inputs) {
  const { step,T,W,first,withLogin } = base;
  const s = "b32_ordinary_" + randomBytes(8).toString("hex");
  const owner = `${L}→${T}`;
  const ctx = { ...base,s,owner,scenario,action,rejection,trace,expectedCatalog,
    table:synthetic[index],tableId:targets[index] };
  await step("A01",owner,"verified LF inputs and isolated schema",async () => {
    await first.query(chainSql(s,T,W,trace));
    assert.equal(first.getTransactionStatus(),"I");
    return { s,...inputs };
  });
  try {
    await step("C02",L,"source/probe OIDs, functions, ACLs and triggers",() => inspect(ctx));
    let before,setup,tx,after;
    await step("A02",owner,"empty baseline and free locks",async () => {
      before = await readState(ctx);
      assert(Object.values(before.counts).every(n => n === 0));
      return before;
    });
    if (rejection !== "missingTarget") {
      await withLogin("F01",O,c => step("F02",O,"fixture only: fixed INSERT chain",async () => {
        setup = await begin(c,ctx,"INSERT",initialPayload);
        await head(c,ctx,setup);
        await prepare(c,ctx,setup);
        await execute(c,ctx,setup);
        return { ...setup,...await finish(c,"COMMIT") };
      }));
      const empty = before;
      await step("F03",owner,"V reads committed OLD and recomputes digest",async () => {
        before = await readState(ctx);
        return before;
      });
      await step("F04",owner,"bind OLD to committed INSERT",() => verifySet(ctx,setup,empty,before));
    }
    await withLogin("A08",O,async c => { tx = await runChange(c,ctx,before,setup); });
    await step("A21",owner,"independent V readback, gate and target NOWAIT",async () => {
      after = await readState(ctx);
      return after;
    });
    await step("A22",owner,"exact set delta or unchanged baseline",async () => {
      if (rejection) return assert.deepEqual(after,before);
      return verifySet(ctx,tx,before,after);
    });
  } finally {
    await dropProbe(ctx);
  }
}
