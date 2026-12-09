import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { verifyContainer } from "./disposable.mjs";
import { readIsolatedTarget } from "./target.mjs";

// Synthetic PostgreSQL behavior fixture only. It is not a B3-2 schema or phase-C design.
const schema = "b32_behavior_probe";
const web = "b3_2_web";
const worker = "b3_2_worker";
const owner = "b3_2_table_owner";
const writer = "b3_2_writer";
const fixtureSql = `
BEGIN;
SET LOCAL statement_timeout = '10s';
CREATE SCHEMA ${schema} AUTHORIZATION ${owner};
SET LOCAL search_path = ${schema}, pg_catalog;
REVOKE ALL ON SCHEMA ${schema} FROM PUBLIC;
GRANT USAGE ON SCHEMA ${schema} TO ${web}, ${worker}, ${writer};
CREATE TABLE identity_log (id bigint GENERATED ALWAYS AS IDENTITY, tag text, effective text, login text, depth int);
CREATE TABLE parent (id int PRIMARY KEY);
CREATE TABLE cascade_child (id int PRIMARY KEY, parent_id int REFERENCES parent ON DELETE CASCADE);
CREATE TABLE null_child (id int PRIMARY KEY, parent_id int REFERENCES parent ON DELETE SET NULL);
CREATE TABLE gate (id int PRIMARY KEY);
CREATE TABLE protected_row (id int PRIMARY KEY, projection text NOT NULL, activity int NOT NULL DEFAULT 0);
CREATE TABLE proof (
  backend int, xid xid8, serial_probe bigserial, PRIMARY KEY (backend, xid)
);
CREATE TABLE plan (
  backend int, xid xid8, row_id int, old_value text, new_value text,
  PRIMARY KEY (backend, xid, row_id), FOREIGN KEY (backend, xid) REFERENCES proof
);
CREATE TABLE consumed (
  backend int, xid xid8, row_id int, PRIMARY KEY (backend, xid, row_id),
  FOREIGN KEY (backend, xid, row_id) REFERENCES plan
);
CREATE TABLE lock_grant (id int PRIMARY KEY, note text);
CREATE TABLE delete_grant (id int PRIMARY KEY, note text);
INSERT INTO parent VALUES (1), (2);
INSERT INTO cascade_child VALUES (1, 1);
INSERT INTO null_child VALUES (2, 2);
INSERT INTO gate VALUES (1);
INSERT INTO protected_row VALUES (1, 'zero', 0), (2, 'zero', 0);
INSERT INTO lock_grant VALUES (1, 'fixture');
INSERT INTO delete_grant VALUES (1, 'fixture');
ALTER TABLE parent OWNER TO ${writer};
ALTER TABLE cascade_child OWNER TO ${owner};
ALTER TABLE null_child OWNER TO ${owner};
ALTER TABLE proof OWNER TO ${owner};
ALTER TABLE gate OWNER TO ${owner};
ALTER TABLE protected_row OWNER TO ${owner};
ALTER TABLE lock_grant OWNER TO ${owner};
ALTER TABLE delete_grant OWNER TO ${owner};
GRANT INSERT ON identity_log TO ${owner}, ${writer}, ${web};
GRANT USAGE ON SEQUENCE identity_log_id_seq TO ${owner}, ${writer}, ${web};
GRANT SELECT ON identity_log, cascade_child, null_child TO ${web};
GRANT SELECT ON proof, plan, consumed TO ${worker};
GRANT SELECT, UPDATE ON gate, protected_row TO ${writer};
GRANT SELECT ON protected_row TO ${web};
GRANT UPDATE (activity) ON protected_row TO ${web};
GRANT SELECT, INSERT ON proof, plan, consumed TO ${writer};
GRANT SELECT ON lock_grant TO ${web}, ${worker};
GRANT UPDATE (note) ON lock_grant TO ${worker};
GRANT DELETE ON delete_grant TO ${web}, ${worker};
GRANT SELECT (id) ON delete_grant TO ${worker};

CREATE FUNCTION invoker_identity() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  INSERT INTO identity_log(tag, effective, login, depth) VALUES (TG_ARGV[0], current_user, session_user, pg_trigger_depth());
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION definer_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  INSERT INTO identity_log(tag, effective, login, depth) VALUES ('definer-trigger', current_user, session_user, pg_trigger_depth());
  RETURN NULL;
END $$;
ALTER FUNCTION definer_identity() OWNER TO ${owner};
-- BEFORE sees the action during SPI; queued AFTER sees the outer statement again.
CREATE TRIGGER fk_cascade BEFORE DELETE ON cascade_child FOR EACH ROW EXECUTE FUNCTION invoker_identity('cascade');
CREATE TRIGGER fk_null BEFORE UPDATE ON null_child FOR EACH ROW EXECUTE FUNCTION invoker_identity('set-null');
CREATE TRIGGER fk_cascade_after AFTER DELETE ON cascade_child FOR EACH ROW EXECUTE FUNCTION invoker_identity('cascade-after');
CREATE TRIGGER fk_null_after AFTER UPDATE ON null_child FOR EACH ROW EXECUTE FUNCTION invoker_identity('set-null-after');
CREATE TRIGGER aa_invoker AFTER UPDATE ON protected_row FOR EACH ROW EXECUTE FUNCTION invoker_identity('invoker-trigger');
CREATE TRIGGER ab_definer AFTER UPDATE ON protected_row FOR EACH ROW EXECUTE FUNCTION definer_identity();

CREATE FUNCTION set_proof_identity() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.backend := pg_backend_pid();
  NEW.xid := pg_current_xact_id();
  RETURN NEW;
END $$;
CREATE TRIGGER set_proof BEFORE INSERT ON proof FOR EACH ROW EXECUTE FUNCTION set_proof_identity();
CREATE FUNCTION assert_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  IF current_user <> '${writer}' OR session_user NOT IN ('${web}', '${worker}') THEN
    RAISE EXCEPTION 'wrong commit-gate identity';
  END IF;
  IF EXISTS ((SELECT row_id FROM plan WHERE backend = NEW.backend AND xid = NEW.xid)
      EXCEPT (SELECT row_id FROM consumed WHERE backend = NEW.backend AND xid = NEW.xid))
    OR EXISTS ((SELECT row_id FROM consumed WHERE backend = NEW.backend AND xid = NEW.xid)
      EXCEPT (SELECT row_id FROM plan WHERE backend = NEW.backend AND xid = NEW.xid)) THEN
    RAISE EXCEPTION 'incomplete consumption' USING ERRCODE = '23514';
  END IF;
  INSERT INTO identity_log(tag, effective, login, depth) VALUES ('commit-gate', current_user, session_user, pg_trigger_depth());
  RETURN NULL;
END $$;
ALTER FUNCTION assert_complete() OWNER TO ${writer};
CREATE CONSTRAINT TRIGGER proof_complete AFTER INSERT ON proof DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_complete();
CREATE FUNCTION consume_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user <> '${writer}' OR pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'not a nested writer trigger' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER nested_consume BEFORE INSERT ON consumed FOR EACH ROW EXECUTE FUNCTION consume_guard();
CREATE FUNCTION protect() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, ${schema} AS $$
DECLARE
  current_backend int := pg_backend_pid();
  current_xid xid8 := pg_current_xact_id();
BEGIN
  IF OLD.projection IS NOT DISTINCT FROM NEW.projection THEN RETURN NEW; END IF;
  IF current_user <> '${writer}' OR session_user NOT IN ('${web}', '${worker}') THEN
    RAISE EXCEPTION 'not the fixture writer' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT FROM proof WHERE backend = current_backend AND xid = current_xid) THEN
    RAISE EXCEPTION 'no transaction proof' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT FROM plan WHERE backend = current_backend AND xid = current_xid
      AND row_id = OLD.id AND old_value = OLD.projection AND new_value = NEW.projection) THEN
    RAISE EXCEPTION 'no matching fixture entry' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO consumed VALUES (current_backend, current_xid, OLD.id);
  RETURN NEW;
END $$;
CREATE TRIGGER protect_row BEFORE UPDATE ON protected_row FOR EACH ROW EXECUTE FUNCTION protect();

CREATE FUNCTION exercise_identity() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  INSERT INTO identity_log(tag, effective, login, depth) VALUES ('routine', current_user, session_user, pg_trigger_depth());
  UPDATE protected_row SET activity = activity + 1 WHERE id = 1;
  DELETE FROM parent WHERE id IN (1, 2);
END $$;
CREATE FUNCTION make_proof(n int, desired text) RETURNS TABLE (pid int, tx text, subtx text) LANGUAGE plpgsql
  SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  INSERT INTO proof (backend, xid) VALUES (-1, '0') RETURNING backend, xid::text INTO pid, tx;
  BEGIN
    subtx := pg_current_xact_id()::text;
  EXCEPTION WHEN division_by_zero THEN
    RAISE;
  END;
  INSERT INTO plan SELECT pid, tx::xid8, id, projection, desired FROM protected_row WHERE id <= n;
  RETURN NEXT;
END $$;
CREATE FUNCTION change_projection(key int, desired text) RETURNS void LANGUAGE sql
  SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
  UPDATE protected_row SET projection = desired WHERE id = key;
$$;
CREATE FUNCTION swallow_duplicate() RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  -- A synthetic attempted second consumption reproduces the EXCEPTION behavior.
  -- The nested guard rejects a direct routine insert, so induce a repeat from its row trigger.
  UPDATE protected_row SET projection = 'repeat' WHERE id = 1;
  BEGIN
    -- This toy-plan mutation and the second row attempt both roll back in the handler.
    UPDATE plan SET old_value = 'repeat', new_value = 'again'
      WHERE backend = pg_backend_pid() AND xid = pg_current_xact_id() AND row_id = 1;
    UPDATE protected_row SET projection = 'again' WHERE id = 1;
  EXCEPTION WHEN unique_violation THEN
    RETURN SQLSTATE;
  END;
  RETURN NULL;
END $$;
CREATE FUNCTION hold_gate() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  PERFORM FROM gate WHERE id = 1 FOR UPDATE;
END $$;
CREATE FUNCTION probe_row_nowait() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  PERFORM FROM protected_row WHERE id = 1 FOR UPDATE NOWAIT;
END $$;
CREATE FUNCTION lock_gate_then_row() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ${schema} AS $$
BEGIN
  PERFORM FROM gate WHERE id = 1 FOR UPDATE;
  PERFORM FROM protected_row WHERE id = 1 FOR UPDATE;
END $$;
ALTER FUNCTION exercise_identity() OWNER TO ${writer};
ALTER FUNCTION make_proof(int, text) OWNER TO ${writer};
ALTER FUNCTION change_projection(int, text) OWNER TO ${writer};
ALTER FUNCTION swallow_duplicate() OWNER TO ${writer};
ALTER FUNCTION hold_gate() OWNER TO ${writer};
ALTER FUNCTION probe_row_nowait() OWNER TO ${writer};
ALTER FUNCTION lock_gate_then_row() OWNER TO ${writer};
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} FROM PUBLIC;
GRANT EXECUTE ON FUNCTION exercise_identity(), make_proof(int, text), change_projection(int, text),
  swallow_duplicate(), hold_gate(), probe_row_nowait(), lock_gate_then_row() TO ${web}, ${worker};
GRANT UPDATE ON plan TO ${writer};
COMMIT;
`;

export async function testPostgresBehavior({ seed, makeUrl, expected, proof }) {
  verifyContainer(proof, expected);
  const clients = [];
  console.log(`B3-2 isolated PostgreSQL ${seed("SHOW server_version")}; probe logins ${web}, ${worker}`);
  const open = async role => {
    const { url } = readIsolatedTarget({ YILING_B3_2_ISOLATED_TARGET: JSON.stringify({ ...expected, user: role }),
      YILING_B3_2_ISOLATED_DATABASE_URL: makeUrl(role) });
    const config = new URL(url);
    // Use explicit connection options so ambient PG connection variables cannot redirect the probe.
    const client = new pg.Client({ host: config.hostname, port: Number(config.port), database: expected.database,
      user: role, password: decodeURIComponent(config.password), ssl: false, connectionTimeoutMillis: 5_000,
      statement_timeout: 12_000, query_timeout: 15_000, idle_in_transaction_session_timeout: 20_000,
      application_name: "b32-behavior-probe" });
    await client.connect();
    clients.push(client);
    const { rows: [identity] } = await client.query(`SELECT current_database() AS database, current_user AS role,
      session_user AS login, shobj_description(oid, 'pg_database') AS marker,
      current_setting('server_version_num') AS version FROM pg_database WHERE datname = current_database()`);
    assert.deepEqual({ ...identity, version: Number(identity.version) >= 160000 && Number(identity.version) < 170000 },
      { database: expected.database, role, login: role, marker: expected.marker, version: true });
    return client;
  };
  let group = 0;
  const check = async (label, run) => {
    await run();
    console.log(`B3-2 PostgreSQL behavior ${++group}/15: ${label}`);
  };
  try {
    const a = await open(web);
    const b = await open(worker);
    verifyContainer(proof, expected);
    await seed(fixtureSql);
    for (const client of [a, b]) await client.query(`SET search_path = pg_catalog, ${schema}`);
    const expectIdentity = async (tag, effective, depth) => {
      const { rows } = await a.query("SELECT effective, login, depth FROM identity_log WHERE tag = $1 ORDER BY id", [tag]);
      assert.deepEqual(rows.at(-1), { effective, login: web, depth });
    };
    const exec = (sql, params) => a.query(sql, params);
    const rejected = async (sql, code, message) => {
      await assert.rejects(exec(sql), error => {
        assert.equal(error.code, code);
        if (message) assert.equal(error.message, message);
        console.log(`  expected SQLSTATE ${error.code}: ${error.message}`);
        return true;
      });
    };
    const start = () => exec("BEGIN");
    const create = async (n, desired) => (await exec("SELECT * FROM make_proof($1, $2)", [n, desired])).rows[0];
    const change = (id, value) => exec("SELECT change_projection($1, $2)", [id, value]);
    const projection = async () => (await a.query("SELECT projection FROM protected_row ORDER BY id")).rows.map(row => row.projection);

    await check("routine, invoker and definer identities", async () => {
      await exec("SELECT exercise_identity()");
      await expectIdentity("routine", writer, 0);
      await expectIdentity("invoker-trigger", writer, 1);
      await expectIdentity("definer-trigger", owner, 1);
    });
    await check("CASCADE and SET NULL target owner identity", async () => {
      await expectIdentity("cascade", owner, 2);
      await expectIdentity("set-null", owner, 2);
      await expectIdentity("cascade-after", writer, 1);
      await expectIdentity("set-null-after", writer, 1);
      assert.equal((await exec("SELECT * FROM cascade_child")).rowCount, 0);
      assert.deepEqual((await exec("SELECT parent_id FROM null_child")).rows, [{ parent_id: null }]);
    });
    await check("BEFORE writer guard rejects both FK actions and rolls back", async () => {
      seed(`SET search_path = ${schema}, pg_catalog;
        INSERT INTO parent VALUES (1), (2);
        INSERT INTO cascade_child VALUES (1, 1);
        UPDATE null_child SET parent_id = 2 WHERE id = 2;
        CREATE FUNCTION fk_writer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF current_user <> '${writer}' THEN RAISE EXCEPTION 'FK writer guard rejected' USING ERRCODE = '42501'; END IF;
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER zz_writer BEFORE DELETE ON cascade_child FOR EACH ROW EXECUTE FUNCTION fk_writer_guard();
        CREATE TRIGGER zz_writer BEFORE UPDATE ON null_child FOR EACH ROW EXECUTE FUNCTION fk_writer_guard();
        CREATE FUNCTION delete_fixture_parent(key int) RETURNS void LANGUAGE sql SECURITY DEFINER
          SET search_path = pg_catalog, ${schema} AS $$ DELETE FROM parent WHERE id = key $$;
        ALTER FUNCTION delete_fixture_parent(int) OWNER TO ${writer};
        REVOKE ALL ON FUNCTION delete_fixture_parent(int) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION delete_fixture_parent(int) TO ${web};`);
      const afterCount = async () => (await exec("SELECT count(*)::int AS n FROM identity_log WHERE tag IN ('cascade-after', 'set-null-after')")).rows[0].n;
      const before = await afterCount();
      for (const id of [1, 2]) await rejected(`SELECT delete_fixture_parent(${id})`, "42501", "FK writer guard rejected");
      assert.equal(seed(`SELECT count(*) FROM ${schema}.parent`), "2");
      assert.deepEqual((await exec("SELECT parent_id FROM cascade_child")).rows, [{ parent_id: 1 }]);
      assert.deepEqual((await exec("SELECT parent_id FROM null_child")).rows, [{ parent_id: 2 }]);
      assert.equal(await afterCount(), before);
    });
    await check("permission negatives and column-grant positives", async () => {
      for (const sql of ["SET ROLE b3_2_writer", "SET ROLE b3_2_table_owner", "ALTER TABLE protected_row DISABLE TRIGGER protect_row",
        "SELECT * FROM proof", "INSERT INTO proof VALUES (1, '0')", "UPDATE protected_row SET projection = 'bad'",
        "SELECT FROM lock_grant WHERE id = 1 FOR UPDATE", "DELETE FROM delete_grant WHERE id = 1"])
        await rejected(sql, "42501");
      assert.equal((await b.query("SELECT id FROM lock_grant WHERE id = 1 FOR UPDATE")).rowCount, 1);
      assert.equal((await b.query("DELETE FROM delete_grant WHERE id = 1")).rowCount, 1);
    });
    await check("sequence and deferred function permissions", async () => {
      await rejected("SELECT * FROM make_proof(0, 'sequence')", "42501", "permission denied for sequence proof_serial_probe_seq");
      seed(`GRANT USAGE ON SEQUENCE ${schema}.proof_serial_probe_seq TO ${writer};
        REVOKE SELECT ON ${schema}.consumed FROM ${writer};`);
      await start();
      await create(1, "denied-commit");
      await change(1, "denied-commit");
      await rejected("COMMIT", "42501", "permission denied for table consumed");
      assert.deepEqual(await projection(), ["zero", "zero"]);
      seed(`GRANT SELECT ON ${schema}.consumed TO ${writer}`);
    });
    await check("same session and subtransaction carry the top-level xid", async () => {
      await start();
      const identity = await create(1, "first");
      const { rows: [actual] } = await exec("SELECT pg_backend_pid() AS pid, pg_current_xact_id()::text AS tx");
      assert.deepEqual(identity, { ...actual, subtx: actual.tx });
      await change(1, "first");
      await exec("COMMIT");
      await expectIdentity("commit-gate", writer, 1);
      assert.deepEqual(await projection(), ["first", "zero"]);
      await start();
      const { rows: [next] } = await exec("SELECT pg_backend_pid() AS pid, pg_current_xact_id()::text AS tx");
      assert.equal(next.pid, actual.pid);
      assert.notEqual(next.tx, actual.tx);
      await rejected("SELECT change_projection(1, 'reused')", "P0002", "no transaction proof");
      await exec("ROLLBACK");
    });
    await check("no cross-backend transaction proof", async () => {
      await start();
      await create(1, "other-backend");
      await assert.rejects(b.query("SELECT change_projection(1, 'other-backend')"), { code: "P0002", message: "no transaction proof" });
      await exec("ROLLBACK");
    });
    await check("incomplete COMMIT rolls back business and proof writes", async () => {
      await start();
      const { pid, tx } = await create(2, "incomplete");
      await change(1, "incomplete");
      await rejected("COMMIT", "23514", "incomplete consumption");
      assert.deepEqual(await projection(), ["first", "zero"]);
      for (const table of ["proof", "plan", "consumed"]) {
        assert.equal((await b.query(`SELECT FROM ${table} WHERE backend = $1 AND xid = $2`, [pid, tx])).rowCount, 0);
      }
    });
    await check("forcing constraint immediate fails closed", async () => {
      await start();
      await create(1, "early");
      await rejected("SET CONSTRAINTS ALL IMMEDIATE", "23514", "incomplete consumption");
      await exec("ROLLBACK");
      assert.deepEqual(await projection(), ["first", "zero"]);
    });
    await check("savepoint rollback removes consumption and permits re-consumption", async () => {
      await start();
      await create(1, "restored");
      await exec("SAVEPOINT fixture_savepoint");
      await change(1, "restored");
      await exec("ROLLBACK TO SAVEPOINT fixture_savepoint");
      assert.deepEqual(await projection(), ["first", "zero"]);
      await change(1, "restored");
      await exec("COMMIT");
      assert.deepEqual(await projection(), ["restored", "zero"]);
      await start();
      await create(1, "cancelled");
      await exec("SAVEPOINT fixture_savepoint");
      await change(1, "cancelled");
      await exec("ROLLBACK TO SAVEPOINT fixture_savepoint");
      await rejected("COMMIT", "23514", "incomplete consumption");
    });
    await check("wrong projection and extra key are rejected", async () => {
      await start();
      await create(1, "planned");
      await rejected("SELECT change_projection(1, 'wrong')", "P0002", "no matching fixture entry");
      await exec("ROLLBACK");
      await start();
      await create(1, "planned");
      await rejected("SELECT change_projection(2, 'planned')", "P0002", "no matching fixture entry");
      await exec("ROLLBACK");
    });
    await check("duplicate consumption and EXCEPTION swallowing", async () => {
      await start();
      await create(1, "repeat");
      assert.equal((await exec("SELECT swallow_duplicate() AS state")).rows[0].state, "23505");
      await exec("COMMIT");
      assert.deepEqual(await projection(), ["repeat", "zero"]);
    });
    await check("unchanged projection activity update needs no proof", async () => {
      assert.equal((await exec("UPDATE protected_row SET activity = activity + 1 WHERE id = 1 RETURNING activity")).rows[0].activity, 2);
      await expectIdentity("invoker-trigger", web, 1);
      await expectIdentity("definer-trigger", owner, 1);
    });
    await check("cross-session fixed gate is the first row lock", async () => {
      const observer = await open(web);
      const holder = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const waiter = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      await start();
      await exec("SELECT hold_gate()");
      const pending = b.query("SELECT lock_gate_then_row()").then(() => null, error => error);
      try {
        let blocked = false;
        for (let attempt = 0; attempt < 50; attempt++) {
          const { rows: [{ blockers }] } = await observer.query("SELECT pg_blocking_pids($1) AS blockers", [waiter]);
          if (blockers.includes(holder)) { blocked = true; break; }
          await delay(50);
        }
        assert(blocked, "second session never blocked on fixed gate");
        await exec("SELECT probe_row_nowait()");
      } finally {
        await exec("ROLLBACK");
        assert.ifError(await pending);
      }
    });
    await check("worker login commits as writer with a consumed proof", async () => {
      await b.query("BEGIN");
      const { rows: [{ pid, tx }] } = await b.query("SELECT * FROM make_proof(1, 'worker-committed')");
      await b.query("SELECT change_projection(1, 'worker-committed')");
      assert.equal((await b.query("COMMIT")).command, "COMMIT");
      assert.deepEqual((await b.query("SELECT row_id FROM consumed WHERE backend = $1 AND xid = $2", [pid, tx])).rows, [{ row_id: 1 }]);
      assert.deepEqual((await a.query("SELECT tag, effective, login, depth FROM identity_log WHERE login = $1 AND tag IN ('invoker-trigger', 'commit-gate') ORDER BY id", [worker])).rows,
        ["invoker-trigger", "commit-gate"].map(tag => ({ tag, effective: writer, login: worker, depth: 1 })));
      assert.deepEqual(await projection(), ["worker-committed", "zero"]);
    });
    assert.equal(group, 15);
    verifyContainer(proof, expected);
  } finally {
    await Promise.all(clients.map(client => client.end()));
  }
}
