// Test-only bootstrap from R2 §2.1.1. All SQL identifiers below are fixed here.
import assert from "node:assert/strict";
import pg from "pg";
import { once } from "node:events";
import { migrationRole as L } from "./paths.mjs";

const B = "postgres";
const T = "b3_2_table_owner";
const W = "b3_2_writer";
const clients = ["b3_2_stage2_ordinary_fixture", "b3_2_stage2_fixture", "b3_2_web",
  "b3_2_worker", "b3_2_adapter", "b3_2_verifier", "b3_2_fake_gateway"];
const logins = [L, ...clients];
const roles = [T, W, ...logins];
const db = "yiling_b3_2_foundation";
const control = "pg_catalog.pg_control_system()";
const grant = (role, member) =>
  `GRANT ${role} TO ${member} WITH SET TRUE, INHERIT FALSE, ADMIN FALSE GRANTED BY postgres`;

async function rows(c, text, values) {
  return (await c.query({ text, values, rowMode: "array" })).rows;
}

function exact(actual, expected) {
  assert.deepEqual(actual.map(row => JSON.stringify(row)).sort(), expected.map(row => JSON.stringify(row)).sort());
}

async function identity(c, session, current) {
  assert.deepEqual(await rows(c, `SELECT session_user, current_user, current_setting('is_superuser'),
    current_setting('session_replication_role')`), [[session, current, current === B ? "on" : "off", "origin"]]);
}

async function checkRoles(c, injected) {
  exact(await rows(c, `SELECT rolname, rolcanlogin, rolinherit, rolsuper, rolcreatedb, rolcreaterole,
    rolreplication, rolbypassrls, rolpassword IS NULL, coalesce(rolpassword LIKE 'SCRAM-SHA-256$%', false)
    FROM pg_authid WHERE rolname !~ '^pg_' AND rolname <> 'postgres'`),
  roles.map(r => [r, logins.includes(r), false, false, false, false, false, false,
    !(injected && logins.includes(r)), injected && logins.includes(r)]));
}

const memberEdges = [[L, T, B, true, false, false], [T, W, B, true, false, false]];
async function edges(c) {
  return rows(c, `SELECT member::regrole::text, roleid::regrole::text, grantor::regrole::text,
    set_option, inherit_option, admin_option FROM pg_auth_members
    WHERE member::regrole::text = ANY($1) OR roleid::regrole::text = ANY($1)
      OR grantor::regrole::text = ANY($1)`, [roles]);
}

export class NegativeCaseStopped extends Error {}
class RejectedExtraEdge extends Error {}

export async function checkMembership(c) {
  const actual = await edges(c);
  // Only this exact third row can satisfy the negative control. Any other drift fails both runs.
  if (actual.length === 3) {
    exact(actual, [...memberEdges, [L, W, B, true, false, false]]);
    throw new RejectedExtraEdge();
  }
  exact(actual, memberEdges);
}

async function checkOwner(c, owner, oid) {
  const result = await rows(c, `SELECT oid, nspowner::regrole::text,
    has_database_privilege($1, current_database(), 'CREATE'),
    has_database_privilege($1, current_database(), 'CREATE WITH GRANT OPTION')
    FROM pg_namespace WHERE nspname = 'public'`, [T]);
  assert.deepEqual(result, [[oid ?? result[0][0], owner, false, false]]);
  return result[0][0];
}

const acl = "a.grantor::regrole::text, a.grantee::regrole::text, a.privilege_type, a.is_grantable";
function rights(from, to, ...privileges) {
  return privileges.map(priv => [from, to, priv, false]);
}

async function checkDatabase(c, oid, marker) {
  assert.deepEqual(await rows(c, `SELECT oid, datdba::regrole::text, pg_encoding_to_char(encoding),
    datlocprovider, datcollate, datctype, shobj_description(oid,'pg_database')
    FROM pg_database WHERE datname = current_database() AND datname = $1`, [db]),
  [[oid, L, "UTF8", "c", "C", "C", marker]]);
  exact(await rows(c, `SELECT ${acl} FROM pg_database, aclexplode(datacl) a WHERE datname = current_database()`),
    [...rights(L, L, "CREATE", "CONNECT", "TEMPORARY"), ...clients.flatMap(r => rights(L, r, "CONNECT"))]);
}

async function controlAcl(c) {
  return rows(c, `SELECT a.grantor::regrole::text, CASE WHEN a.grantee=0 THEN 'PUBLIC'
    ELSE a.grantee::regrole::text END, a.privilege_type, a.is_grantable
    FROM pg_proc, aclexplode(coalesce(proacl, acldefault('f',proowner))) a
    WHERE oid = '${control}'::regprocedure`);
}

async function checkPrivileges(c, initialControl) {
  exact(await rows(c, `SELECT ${acl} FROM pg_namespace, aclexplode(nspacl) a WHERE nspname = 'public'`),
    [...rights(T, T, "USAGE", "CREATE"), ...rights(T, L, "USAGE", "CREATE"),
      ...[W, ...clients].flatMap(r => rights(T, r, "USAGE"))]);
  exact(await rows(c, `SELECT defaclrole::regrole::text, defaclnamespace, defaclobjtype, ${acl}
    FROM pg_default_acl LEFT JOIN LATERAL aclexplode(defaclacl) a ON true`), [
    ...rights(T, T, "INSERT", "SELECT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER")
      .map(row => [T, 0, "r", ...row]),
    [T, 0, "r", T, L, "SELECT", false], ...[T, W].map(r => [r, 0, "f", r, r, "EXECUTE", false]),
  ]);
  exact(await controlAcl(c), [...initialControl, ...rights(B, L, "EXECUTE")]);
  assert.deepEqual(await rows(c, `SELECT EXISTS(TABLE pg_parameter_acl), EXISTS(TABLE pg_db_role_setting)`),
    [[false, false]]);
  exact(await rows(c, `SELECT r, has_database_privilege(r, current_database(), 'CONNECT'),
    has_database_privilege(r, current_database(), 'TEMPORARY'),
    has_database_privilege(r, current_database(), 'CREATE'),
    has_database_privilege(r, current_database(), 'CONNECT WITH GRANT OPTION, TEMP WITH GRANT OPTION, CREATE WITH GRANT OPTION'),
    has_schema_privilege(r, 'public', 'USAGE'), has_schema_privilege(r, 'public', 'CREATE'),
    has_schema_privilege(r, 'public', 'USAGE WITH GRANT OPTION, CREATE WITH GRANT OPTION'),
    has_function_privilege(r, '${control}', 'EXECUTE'),
    has_function_privilege(r, '${control}', 'EXECUTE WITH GRANT OPTION')
    FROM unnest($1::text[]) r`, [roles]), roles.map(r =>
    [r, logins.includes(r), r === L, r === L, r === L, true, r === L || r === T, r === T, true, false]));
}

async function defaultsProbe(c, step) {
  await step("B40", B, "rollback-only probe namespace for W", async () => {
    await c.query(`BEGIN; CREATE SCHEMA b0_probe AUTHORIZATION ${W}`);
  });
  for (const [role, schema, code] of [[T, "public", "B41"], [W, "b0_probe", "B42"]]) {
    await step(code, `${B}→${role}`, "create new objects as default ACL owner", async () => {
      await c.query(`SET ROLE ${role}`);
      await identity(c, B, role);
      if (role === T) await c.query("CREATE TABLE public.b0_probe(i integer)");
      await c.query(`CREATE FUNCTION ${schema}.b0_fn() RETURNS integer LANGUAGE sql AS 'SELECT 1'`);
      await c.query("RESET ROLE");
    });
  }
  await step("B43", B, "T table SELECT for L, functions owner-only, no probe residue", async () => {
    await identity(c, B, B);
    exact(await rows(c, `SELECT r, has_table_privilege(r,'public.b0_probe','SELECT'),
      has_table_privilege(r,'public.b0_probe','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
      has_function_privilege(r,'public.b0_fn()','EXECUTE'),
      has_function_privilege(r,'b0_probe.b0_fn()','EXECUTE') FROM unnest($1::text[]) r`, [roles]),
    roles.map(r => [r, r === L || r === T, r === T, r === T, r === W]));
    await c.query("ROLLBACK");
    assert.deepEqual(await rows(c, `SELECT to_regnamespace('b0_probe'), to_regclass('public.b0_probe'),
      to_regprocedure('public.b0_fn()')`), [[null, null, null]]);
  });
}

async function provision(c, step, oid, marker) {
  let schemaOid, initialControl;
  await step("B20", B, "match database OID, marker and initial control ACL", async () => {
    assert.deepEqual(await rows(c, `SELECT oid, shobj_description(oid,'pg_database')
      FROM pg_database WHERE datname = current_database()`), [[oid, marker]]);
    initialControl = await controlAcl(c);
    // A direct grant to L does not remove PostgreSQL's built-in PUBLIC EXECUTE.
    exact(initialControl, [...rights(B, B, "EXECUTE"), ...rights(B, "PUBLIC", "EXECUTE")]);
    await c.query("BEGIN");
    return { databaseOid: oid, initialControl };
  });
  // One transaction, including the catalog checks. Disconnect on failure rolls it back.
  await step("B21", `${B}→${L}`, "revoke PUBLIC and grant seven CONNECT", async () => {
    await c.query(`SET ROLE ${L}`);
    await identity(c, B, L);
    await c.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
    await c.query(`GRANT CONNECT ON DATABASE ${db} TO ${clients.join(", ")}`);
  });
  await step("B22", B, "RESET, database ACL and original public owner, T lacks CREATE and grant option", async () => {
    await c.query("RESET ROLE");
    await identity(c, B, B);
    await checkDatabase(c, oid, marker);
    schemaOid = await checkOwner(c, "pg_database_owner");
    return { schemaOid, owner: "pg_database_owner", create: false, grantOption: false };
  });
  await step("B23", B, "transfer public without granting T database CREATE", async () => {
    await c.query(`ALTER SCHEMA public OWNER TO ${T}`);
  });
  await step("B24", B, "same schema OID, T owns public without database CREATE or grant option", async () => {
    await checkOwner(c, T, schemaOid);
    return { schemaOid, owner: T, create: false, grantOption: false };
  });
  await step("B25", `${B}→${T}`, "public ACL, default table and function ACLs", async () => {
    await c.query(`SET ROLE ${T}`);
    await identity(c, B, T);
    await c.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC;
      GRANT USAGE, CREATE ON SCHEMA public TO ${L};
      GRANT USAGE ON SCHEMA public TO ${[W, ...clients].join(", ")};
      ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO ${L};
      ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
      RESET ROLE`);
  });
  await step("B26", `${B}→${W}`, "default function ACL", async () => {
    await c.query(`SET ROLE ${W}`);
    await identity(c, B, W);
    await c.query("ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC; RESET ROLE");
  });
  await step("B27", B, "grant control function to L", async () => {
    await identity(c, B, B);
    await c.query(`GRANT EXECUTE ON FUNCTION ${control} TO ${L}`);
  });
  const validate = async () => {
    await identity(c, B, B);
    await checkRoles(c, false);
    await checkMembership(c);
    await checkDatabase(c, oid, marker);
    await checkOwner(c, T, schemaOid);
    await checkPrivileges(c, initialControl);
  };
  await step("B28", B, "exact catalogs, grantors and effective rights before commit", validate);
  await step("B29", B, "commit bootstrap ACLs", async () => {
    assert.equal((await c.query("COMMIT")).command, "COMMIT");
  });
  await step("B30", B, "recheck committed catalogs and rights", validate);
}

async function behavior(c, user, code, step, systemIdentifier) {
  const deny = (suffix, label, sql, current = user) =>
    step(code + suffix, current, label, async () => { await c.query(sql); }, "42501");
  if (user === L) {
    await step(code + ".1", L, "read cluster identity and create in public", async () => {
      assert.deepEqual(await rows(c, `SELECT system_identifier FROM ${control}`), [[systemIdentifier]]);
      await c.query("BEGIN; CREATE TABLE public.b0_l(i integer); ROLLBACK");
    });
    await step(code + ".2", L, "SET ROLE W via T", async () => {
      await c.query(`SET ROLE ${W}`);
      await identity(c, L, W);
    });
    await deny(".3", "deny W public CREATE", "CREATE TABLE public.b0_w(i integer)", `${L}→${W}`);
    await step(code + ".4", L, "restore original login", async () => {
      await c.query("RESET ROLE");
      await identity(c, L, L);
    });
    await step(code + ".5", L, "SET ROLE T via direct membership", async () => {
      await c.query(`SET ROLE ${T}`);
      await identity(c, L, T);
    });
    await deny(".6", "deny T database CREATE", "CREATE SCHEMA b0_forbidden", `${L}→${T}`);
    return;
  }
  // Separate autocommit statements. Never accept an aborted transaction as a denial.
  await deny(".1", "deny TEMP", "CREATE TEMP TABLE b0_temp(i integer)");
  await deny(".2", "deny database CREATE", "CREATE SCHEMA b0_forbidden");
  await deny(".3", "deny public CREATE", "CREATE TABLE public.b0_forbidden(i integer)");
  await deny(".4", "deny SET ROLE T", `SET ROLE ${T}`);
  await deny(".5", "deny SET ROLE W", `SET ROLE ${W}`);
  await step(code + ".6", user, "observe built-in PUBLIC EXECUTE on pg_control_system()", async () => {
    assert.deepEqual(await rows(c, `SELECT system_identifier FROM ${control}`), [[systemIdentifier]]);
  });
}

export async function testB0({ target, bootstrap, password, step, negative, experiment }) {
  const { host, port, systemIdentifier, marker } = target;
  assert.equal(host, "127.0.0.1");
  assert.match(marker, /^yiling-b3-2-isolated:[0-9a-f]{32}$/u);
  let oid;
  async function session(code, user, secret, database, run) {
    const c = new pg.Client({ host, port, user, password: secret, database, ssl: false,
      connectionTimeoutMillis: 5000, query_timeout: 10000, options: "-c search_path=pg_catalog" });
    let disconnected;
    c.on("error", error => { disconnected ??= error; });
    try {
      await step(code, user, `authenticate to ${database} and verify identity`, async () => {
        await c.connect();
        await identity(c, user, user);
        if (user === B) {
          assert.deepEqual(await rows(c, `SELECT system_identifier FROM ${control}`), [[systemIdentifier]]);
        }
        if (database === db) {
          assert.deepEqual(await rows(c, `SELECT oid, shobj_description(oid,'pg_database')
            FROM pg_database WHERE datname = current_database() AND datname = $1`, [db]), [[oid, marker]]);
        }
      });
      await run(c);
    } finally {
      await step(code + ".end", user, "close session", async () => {
        await c.end();
        if (disconnected) throw disconnected;
      });
    }
  }

  await session("B02", B, bootstrap, B, async c => {
    await step("B03", B, "create ten roles", async () => {
      for (const r of roles) {
        await c.query(`CREATE ROLE ${r} ${logins.includes(r) ? "LOGIN" : "NOLOGIN"}
          NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
      }
    });
    await step("B04", B, "exact attributes, ten NULL passwords", () => checkRoles(c, false));
    await step("B05", B, "grant L→T and T→W", async () => {
      await c.query(grant(T, L));
      await c.query(grant(W, T));
    });
    await step("B06", B, "two exact membership rows including grantor and options", async () => {
      await checkMembership(c);
    });
    if (negative) {
      await step("B07", B, "inject direct L→W and reject three-row graph", async () => {
        await c.query(grant(W, L));
        await assert.rejects(checkMembership(c), RejectedExtraEdge);
        return "third grant succeeded, catalog comparison rejected it";
      });
      throw new NegativeCaseStopped();
    }
    await step("B08", B, "create from template0 outside transaction and bind OID", async () => {
      await c.query(`CREATE DATABASE ${db} WITH OWNER ${L} TEMPLATE template0
        ENCODING 'UTF8' LOCALE_PROVIDER libc LC_COLLATE 'C' LC_CTYPE 'C'`);
      await c.query(`COMMENT ON DATABASE ${db} IS ${pg.escapeLiteral(marker)}`);
      [[oid]] = await rows(c, "SELECT oid FROM pg_database WHERE datname=$1", [db]);
      assert(oid > 0);
      return { databaseOid: oid };
    });
  });

  const credentials = new Map();
  await session("B10", B, bootstrap, db, async c => {
    await provision(c, step, oid, marker);
    await defaultsProbe(c, step);
    await step("B50", B, "inject eight independent credentials and verify SCRAM, T/W still NULL", async () => {
      for (const user of logins) {
        const secret = password();
        credentials.set(user, secret);
        await c.query(`ALTER ROLE ${user} PASSWORD ${pg.escapeLiteral(secret)}`);
      }
      await checkRoles(c, true);
    });
  });
  // Never pass the Client (including its password and connectionParameters) to fixture code.
  if (experiment) {
    const withLogin = (code, user, run) => {
      assert(logins.includes(user));
      return session(code, user, credentials.get(user), db, c => run({
        processID: c.processID,
        query: (text, values) => {
          if (typeof text === "string") return c.query(text, values);
          return c.query({ text: text.text, values: text.values, rowMode: "array" });
        },
        getTransactionStatus: () => c.getTransactionStatus(),
        onNotice: fn => { c.on("notice", notice => fn(notice.message)); },
        ready: async () => {
          if (c.getTransactionStatus() !== "E") {
            await once(c.connection, "readyForQuery", { signal: AbortSignal.timeout(5000) });
          }
          assert.equal(c.getTransactionStatus(), "E");
        },
      }));
    };
    return withLogin("W01", L, first =>
      withLogin("W02", L, second =>
        experiment({ first, second, step, roles: [...roles], T, W, withLogin })));
  }
  const invalid = new pg.Client({ host, port, user: L, password: password(), database: db, ssl: false,
    connectionTimeoutMillis: 5000 });
  try {
    await step("B51", L, "reject incorrect credential", () => invalid.connect(), "28P01");
  } finally {
    await invalid.end();
  }
  for (const [i, user] of logins.entries()) {
    const code = `B${60 + i}`;
    await session(code, user, credentials.get(user), db, c => behavior(c, user, code, step, systemIdentifier));
  }
}
