// Disposable R2 §4.19.5 / §5.1 experiments. Table names and SQL fragments are fixed here.
import assert from "node:assert/strict";
import { once } from "node:events";
import { migrationRole as L } from "./paths.mjs";
import { checkMembership } from "./test-b0.mjs";

const tables = ["b32_synthetic_protected_rows", "b32_synthetic_protected_rows_alt"];
const seed = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const extra = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const allRights = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
const columnRights = ["SELECT", "INSERT", "UPDATE", "REFERENCES"];
const columns = ["id", "payload", "version"];
const systemColumns = ["tableoid", "cmax", "xmax", "cmin", "xmin", "ctid"];
const missingRead = "SELECT (id)";
const missingWrite = "UPDATE (payload, version)";

async function rows(c, text, values) {
  return (await c.query({ text, values, rowMode: "array" })).rows;
}

async function begin(c, role) {
  assert.equal(c.getTransactionStatus(), "I");
  await c.query("BEGIN");
  await c.query(`SET LOCAL ROLE ${role}`);
  const [[session_user, current_user, pid]] = await rows(c, "SELECT session_user, current_user, pg_backend_pid()");
  assert.deepEqual([session_user, current_user, pid], [L, role, c.processID]);
  assert.equal(c.getTransactionStatus(), "T");
  return { session_user, current_user, pid };
}

async function finish(c, command = "ROLLBACK", failed = false) {
  // pg can reject a statement before the ReadyForQuery for that error arrives.
  if (failed && c.getTransactionStatus() !== "E") {
    await once(c.connection, "readyForQuery", { signal: AbortSignal.timeout(5000) });
  }
  assert.equal(c.getTransactionStatus(), failed ? "E" : "T");
  assert.equal((await c.query(command)).command, command);
  assert.equal(c.getTransactionStatus(), "I");
  assert.deepEqual(await rows(c, "SELECT session_user, current_user"), [[L, L]]);
}

function checkName(name) {
  return name === tables[0] ? "b32_synthetic_version_positive" : "b32_synthetic_alt_version_positive";
}

async function createTables(c, T, W) {
  const identity = await begin(c, T);
  for (const name of tables) {
    const table = `public.${name}`;
    await c.query(`CREATE TABLE ${table} (
      id UUID NOT NULL, payload JSONB NOT NULL, version BIGINT NOT NULL,
      CONSTRAINT ${name}_pkey PRIMARY KEY (id) NOT DEFERRABLE,
      CONSTRAINT ${checkName(name)} CHECK (version > 0))`);
    await c.query(`REVOKE SELECT ON TABLE ${table} FROM ${L}`);
    await c.query(`GRANT SELECT (id, payload, version) ON TABLE ${table} TO ${W};
      GRANT INSERT (id, payload, version) ON TABLE ${table} TO ${W};
      GRANT UPDATE (payload, version) ON TABLE ${table} TO ${W};
      GRANT DELETE ON TABLE ${table} TO ${W}`);
    assert.equal((await c.query(`INSERT INTO ${table} (id,payload,version) VALUES ($1,'{"n":1}',1)`, [seed])).rowCount, 1);
  }
  await finish(c, "COMMIT");
  return identity;
}

async function membership(c, roles, T, W) {
  await checkMembership(c);
  assert.deepEqual(await rows(c, "SELECT rolcanlogin, rolinherit FROM pg_roles WHERE rolname=$1", [W]),
    [[false, false]]);
  const graph = await rows(c, `SELECT r, target, pg_has_role(r,target,'USAGE'), pg_has_role(r,target,'SET')
    FROM unnest($1::text[]) r CROSS JOIN unnest($1::text[]) target`, [roles]);
  assert.equal(graph.length, roles.length ** 2);
  for (const [r, target, inherit, set] of graph) {
    assert.equal(inherit, r === target);
    assert.equal(set, r === target || (r === L && [T, W].includes(target)) || (r === T && target === W));
  }
}

function writerColumn(col, priv, revoke) {
  if (!columns.includes(col)) return false;
  if (priv === "SELECT") return col !== "id" || revoke !== missingRead;
  if (priv === "UPDATE") return col !== "id" && revoke !== missingWrite;
  return priv === "INSERT";
}

async function catalog(c, table, { roles, T, W }, revoke) {
  const [[oid, owner, kind, relacl]] = await rows(c, `SELECT oid,relowner::regrole::text,relkind,relacl::text
    FROM pg_class WHERE oid=$1::regclass`, [table]);
  assert.deepEqual([owner, kind], [T, "r"]);
  assert.ok(relacl && relacl !== "{}");
  const name = table.split(".")[1];
  assert.deepEqual(await rows(c, `SELECT conname, pg_get_constraintdef(oid), condeferrable, convalidated
    FROM pg_constraint WHERE conrelid=$1 ORDER BY contype`, [oid]), [
    [checkName(name), "CHECK ((version > 0))", false, true], [name + "_pkey", "PRIMARY KEY (id)", false, true],
  ]);
  const attrs = await rows(c, `SELECT attnum,attname,format_type(atttypid,atttypmod),attnotnull,
    atthasdef,attisdropped,attacl::text FROM pg_attribute WHERE attrelid=$1 ORDER BY attnum`, [oid]);
  assert.deepEqual(attrs.slice(0, 6).map(([n, col, , , , dropped, raw]) => [n, col, dropped, raw]),
    systemColumns.map((col, i) => [i - 6, col, false, null]));
  assert.deepEqual(attrs.slice(6).map(a => a.slice(0, 6)), columns.map((col, i) =>
    [i + 1, col, ["uuid", "jsonb", "bigint"][i], true, false, false]));
  assert(attrs.slice(6).every(a => a[6] && a[6] !== "{}"));
  const direct = await rows(c, `WITH acl AS (
    SELECT 0 AS n,relacl AS rights FROM pg_class WHERE oid=$1
    UNION ALL SELECT attnum,attacl FROM pg_attribute WHERE attrelid=$1)
    SELECT n,grantor::regrole::text,grantee::regrole::text,privilege_type,is_grantable
    FROM acl CROSS JOIN LATERAL aclexplode(rights)`, [oid]);
  const expected = allRights.map(p => [0, T, T, p, false]);
  expected.push([0, T, W, "DELETE", false]);
  for (const [i, col] of columns.entries()) {
    for (const p of columnRights) if (writerColumn(col, p, revoke)) expected.push([i + 1, T, W, p, false]);
  }
  assert.deepEqual(direct.sort(), expected.sort());

  // Table grants count on every column, including the six negative attnums.
  const effective = await rows(c, `SELECT r,0,p,has_table_privilege(r,$1::oid,p),
      has_table_privilege(r,$1::oid,p || ' WITH GRANT OPTION')
    FROM unnest($2::text[]) r CROSS JOIN unnest($3::text[]) p
    UNION ALL SELECT r,attnum,p,has_column_privilege(r,$1::oid,attnum,p),
      has_column_privilege(r,$1::oid,attnum,p || ' WITH GRANT OPTION')
    FROM pg_attribute CROSS JOIN unnest($2::text[]) r CROSS JOIN unnest($4::text[]) p
    WHERE attrelid=$1`, [oid, roles, allRights, columnRights]);
  assert.equal(effective.length, roles.length * (allRights.length + attrs.length * columnRights.length));
  for (const [r, n, p, allowed, grantable] of effective) {
    const writer = n === 0 ? p === "DELETE" : writerColumn(columns[n - 1], p, revoke);
    assert.equal(allowed, r === T || (r === W && writer));
    assert.equal(grantable, r === T);
  }
  return { table, oid, owner, relacl, attacl: Object.fromEntries(attrs.map(a => [a[1], a[6]])),
    effectiveChecks: effective.length, writerDelete: true };
}

async function exercise(ctx, index, revoke) {
  const { first: a, second: b, T, W, step } = ctx;
  const table = `public.${tables[index]}`;
  const owner = `${L}→${T}`;
  const writer = `${L}→${W}`;
  const test = (code, who, label, fn, state) => step(`W${index + 1}.${code}`, who, `${table}: ${label}`, fn, state);
  const lock = `SELECT 1 FROM ${table} AS target WHERE target.id=$1 FOR UPDATE`;
  const compete = `SELECT id FROM ${table} WHERE id=$1 FOR UPDATE NOWAIT`;
  const read = `SELECT id,payload,version FROM ${table}`;
  const original = [[seed, { n: 1 }, "1"]];
  const snapshot = async () => {
    const identity = await begin(b, T);
    assert.deepEqual(await rows(b, read), original);
    await finish(b);
    return identity;
  };
  const tryLock = async () => {
    const identity = await begin(b, T);
    assert.deepEqual(await rows(b, compete, [seed]), [[seed]]);
    await finish(b);
    return { ...identity, hit: 1, status: "I" };
  };

  await test("01", owner, "committed seed visible", snapshot);
  await test("02", owner, "uncontended NOWAIT and rollback", tryLock);
  if (revoke) {
    await test("03", owner, `revoke only ${revoke} from W`, async () => {
      const identity = await begin(b, T);
      await b.query(`REVOKE ${revoke} ON TABLE ${table} FROM ${W}`);
      await finish(b, "COMMIT");
      return identity;
    });
    await test("04", L, "verify exact changed ACLs, including retained DELETE", () => catalog(a, table, ctx, revoke));
    await test("05", L, "other table unaffected", () => catalog(a, `public.${tables[1 - index]}`, ctx));
  }
  await test("06", writer, "verified physical writer session", () => begin(a, W));
  await test("07", writer, lock, async () => {
    assert.deepEqual(await rows(a, lock, [seed]), [[1]]);
    assert.equal(a.getTransactionStatus(), "T");
    return { hit: 1, pid: a.processID, status: "T" };
  }, revoke ? "42501" : "00000");
  if (!revoke) {
    await test("08", owner, "distinct competitor", () => begin(b, T));
    await test("09", owner, compete, async () => { await b.query(compete, [seed]); }, "55P03");
    await test("10", owner, "competitor E→I, writer still T", async () => {
      await finish(b, "ROLLBACK", true);
      assert.equal(a.getTransactionStatus(), "T");
    });
  }
  await test("11", writer, revoke ? "writer E→I" : "release writer lock T→I",
    () => finish(a, "ROLLBACK", Boolean(revoke)));
  await test("12", owner, "fresh transaction NOWAIT hits one, rollback", tryLock);
  await test("13", owner, "unchanged after lock experiment", snapshot);

  const remove = `DELETE FROM ${table} WHERE id=$1`;
  if (revoke) {
    if (revoke === missingWrite) {
      await test("14", writer, "DELETE still works, roll it back", async () => {
        const identity = await begin(a, W);
        assert.equal((await a.query(remove, [seed])).rowCount, 1);
        await finish(a);
        return identity;
      });
      await test("15", owner, "row restored", snapshot);
    }
    return;
  }

  const insert = `INSERT INTO ${table} (id,payload,version) VALUES ($1,'{"n":2}',1)`;
  const update = `UPDATE ${table} SET payload='{"n":3}',version=version+1 WHERE id=$1`;
  for (const [i, sql] of [read, insert, update, remove].entries()) {
    await test(`L${i}`, L, `deny direct ${sql}`, async () => {
      await a.query(sql, i === 0 ? [] : [i === 1 ? extra : seed]);
    }, "42501");
  }
  await test("20", writer, "read committed seed", async () => {
    const identity = await begin(a, W);
    assert.deepEqual(await rows(a, read), original);
    return identity;
  });
  await test("21", writer, insert, async () => {
    assert.equal((await a.query(insert, [extra])).rowCount, 1);
    assert.deepEqual(await rows(a, read + " WHERE id=$1", [extra]), [[extra, { n: 2 }, "1"]]);
  });
  await test("22", writer, update, async () => {
    assert.equal((await a.query(update, [extra])).rowCount, 1);
    assert.deepEqual(await rows(a, read + " WHERE id=$1", [extra]), [[extra, { n: 3 }, "2"]]);
  });
  await test("23", writer, remove, async () => {
    assert.equal((await a.query(remove, [seed])).rowCount, 1);
    assert.deepEqual(await rows(a, read), [[extra, { n: 3 }, "2"]]);
    await finish(a);
  });
  await test("24", writer, "fresh transaction", () => begin(a, W));
  await test("25", writer, "deny UPDATE(id)", async () => {
    await a.query(`UPDATE ${table} SET id=$1 WHERE id=$2`, [extra, seed]);
  }, "42501");
  await test("26", writer, "rollback rejected UPDATE", () => finish(a, "ROLLBACK", true));
  await test("27", owner, "all DML rolled back", snapshot);
}

export const cases = [
  { run: "matrix", indices: [0, 1] },
  ...tables.flatMap((table, i) => [missingRead, missingWrite].map(revoke => ({
    run: `${table} minus ${revoke}`, indices: [i], revoke,
  }))),
];

export async function testPermissions(ctx, variant) {
  const { first, second, step, roles, T, W } = ctx;
  await step("W03", L, "distinct backends, same target, exact membership and SET paths", async () => {
    assert.notEqual(first.processID, second.processID);
    await membership(first, roles, T, W);
    return { first: first.processID, second: second.processID };
  });
  await step("W04", `${L}→${T}`, "create, revoke default L SELECT, grant W, seed and commit", () =>
    createTables(second, T, W));
  for (const [i, name] of tables.entries()) {
    await step(`W0${5 + i}`, L, `${name} shape, ACLs, effective rights and grant options`, () =>
      catalog(first, `public.${name}`, ctx));
  }
  for (const index of variant.indices) await exercise(ctx, index, variant.revoke);
  await step("W99", L, "unchanged membership and final ACLs", async () => {
    await membership(first, roles, T, W);
    for (const [i, name] of tables.entries()) {
      await catalog(first, `public.${name}`, ctx, variant.indices.includes(i) ? variant.revoke : undefined);
    }
  });
}
