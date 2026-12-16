// A6 only. Keep the B0 bootstrap and the measured connections separate.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

for (const key of Object.keys(process.env)) {
  if (/^(?:PG|YILING_B3_2_ISOLATED_|DATABASE_URL$|DIRECT_URL$|POSTGRES_|DOCKER_HOST$|DOCKER_CONTEXT$)/iu.test(key)) delete process.env[key]
}
const { default: pg } = await import('pg')
const { testB0, checkMembership } = await import('./b3-2-isolated/test-b0.mjs')
const { containerKey, startKey, dataDir, imageTag, docker, waitForPostgres, verifyContainer,
  consumeContainer, destroyContainer } = await import('./b3-2-isolated/disposable.mjs')
const { provenance, vectors } = await import('./b3-2-isolated/a6-observer.mjs')
const { buildA6Source } = await import('./b3-2-isolated/a6-reader-source.mjs')
const { testA6Reader, checkRawReceiver, finalizeMirror } = await import('./b3-2-isolated/test-a6-reader.mjs')
const nonce = () => randomBytes(16).toString('hex')
const database = 'yiling_b3_2_foundation'
const L = 'b3_2_migrator'
const logins = [L, 'b3_2_stage2_ordinary_fixture', 'b3_2_stage2_fixture', 'b3_2_web', 'b3_2_worker',
  'b3_2_adapter', 'b3_2_verifier', 'b3_2_fake_gateway']

// testB0 B08 creates the UTF8/C database from template0, B50 requests one
// fresh password per login in the order above. B51 uses a separate negative control.
async function provision(target, manifest, secrets, deadline) {
  const credentials = new Map()
  let phase
  const step = async (code, identity, expected, action, state = '00000') => {
    phase = code
    const record = { code, identity, expected, state }
    manifest.bootstrap.push(record)
    try {
      const result = await action()
      record.actual = '00000'
      if (code === 'B08') manifest.databaseOid = result.databaseOid
    } catch (error) {
      if (!(error instanceof pg.DatabaseError) || state === '00000') throw error
      record.actual = error.code
    }
    assert.equal(record.actual, state)
  }
  await testB0({ target, bootstrap: secrets[0], step, password() {
    const secret = randomBytes(32).toString('hex')
    secrets.push(secret)
    if (phase === 'B50' && credentials.size < logins.length) credentials.set(logins[credentials.size], secret)
    return secret
  } })
  assert.equal(credentials.size, logins.length)
  assert.equal(secrets.length, 10)
  return user => {
    assert(credentials.has(user) && performance.now() < deadline)
    return { host: target.host, port: target.port, database, user, password: credentials.get(user),
      ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 20000, options: '-c search_path=pg_catalog', deadline }
  }
}

async function admin(config, manifest, action) {
  const c = new pg.Client({ ...config(L), query_timeout: 25000 })
  let disconnected
  c.on('error', error => { disconnected ??= error })
  try {
    await c.connect()
    const { rows } = await c.query(`SELECT current_database() AS name, oid, datcollate, datctype,
      pg_encoding_to_char(encoding) AS encoding, current_setting('server_encoding') AS server_encoding,
      current_setting('server_version') AS version, current_setting('server_version_num') AS number,
      shobj_description(oid,'pg_database') AS marker, (SELECT system_identifier FROM pg_control_system()) AS cluster,
      session_user AS login, current_user AS actor FROM pg_database WHERE datname=current_database()`)
    assert.deepEqual(rows, [{ name: database, oid: manifest.databaseOid, datcollate: 'C', datctype: 'C',
      encoding: 'UTF8', server_encoding: 'UTF8', version: '16.15', number: '160015', marker: manifest.marker,
      cluster: manifest.systemIdentifier, login: L, actor: L }])
    manifest.database = rows[0]
    await checkMembership(c)
    await action(c)
  } finally { await c.end() }
  if (disconnected) throw disconnected
}

async function catalog(c, schema) {
  const result = {}
  const queries = {
    types: 'SELECT oid,typname,typtype,typowner,typacl FROM pg_type WHERE typnamespace=$1::regnamespace',
    namespace: 'SELECT oid,nspowner,nspacl FROM pg_namespace WHERE nspname=$1',
    relations: 'SELECT oid,relname,relkind,reltype,relowner,relacl FROM pg_class WHERE relnamespace=$1::regnamespace',
    columns: `SELECT attrelid,attnum,attname,atttypid,atttypmod,attcollation,attnotnull,attacl FROM pg_attribute
      WHERE attrelid IN (SELECT oid FROM pg_class WHERE relnamespace=$1::regnamespace) AND attnum>0`,
    functions: `SELECT oid,proname,proowner,proacl,proconfig,prokind,prosecdef,provolatile,proparallel,
      proargtypes,prorettype,proretset,encode(sha256(convert_to(prosrc,'UTF8')),'hex') AS digest
      FROM pg_proc WHERE pronamespace=$1::regnamespace`,
    constraints: `SELECT oid,conrelid,conname,contype,convalidated,pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE connamespace=$1::regnamespace`,
    indexes: `SELECT indexrelid,indisvalid,indisready,pg_get_indexdef(indexrelid) AS definition FROM pg_index
      WHERE indrelid IN (SELECT oid FROM pg_class WHERE relnamespace=$1::regnamespace)`,
    triggers: `SELECT oid,tgname,tgfoid,tgrelid,tgtype,tgdeferrable,tginitdeferred,tgisinternal,tgenabled,
      tgconstraint,tgparentid,tgqual,pg_get_triggerdef(oid) AS definition FROM pg_trigger
      WHERE tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace=$1::regnamespace)`
  }
  for (const [key, sql] of Object.entries(queries)) result[key] = (await c.query(`${sql} ORDER BY 1,2`, [schema])).rows
  return result
}

async function transaction(c, sql) {
  assert(sql.trim())
  await c.query('BEGIN')
  await c.query(sql)
  assert.equal((await c.query('COMMIT')).command, 'COMMIT')
}

const scenarios = ['O', 'M', 'F2']
const digest = data => createHash('sha256').update(data).digest('hex')
function safeText(text, secrets) {
  assert(!secrets.some(value => text.includes(value)), 'credential in evidence')
  assert(!/SCRAM-SHA-256\$|postgres(?:ql)?:\/\/|-----BEGIN [\w ]*PRIVATE KEY|\bBearer\s+\S+|\b(?:password|PGPASSWORD)\s*=/iu.test(text), 'unsafe evidence')
}

function publish(directory, manifest, secrets) {
  const { scenario } = manifest
  assert(scenarios.includes(scenario))
  // The SQL mapping has a field named token. Only the three frozen literals are allowed.
  const text = JSON.stringify(manifest, (key, value) => {
    assert(!/password|secret|credential|connectionstring|authorization|access_token|privatekey|database_url|direct_url|rawlogs|authentication/iu.test(key), 'unsafe evidence field')
    if (key.toLowerCase() === 'token') assert(["TG_TABLE_SCHEMA IS DISTINCT FROM 'public'", 'public.', 'ON SCHEMA public '].includes(value))
    return typeof value === 'bigint' ? String(value) : value
  })
  safeText(text, secrets)
  const filename = `${scenario}.json`
  const file = join(directory, filename)
  const options = { flag: 'wx', mode: 0o600 }
  const hash = digest(text)
  writeFileSync(file, text, options)
  assert.equal(digest(readFileSync(file)), hash)
  writeFileSync(`${file}.sha256`, `${hash}  ${filename}\n`, options)
  console.log('A6', scenario, 'manifest sha256', hash, 'destroyed', manifest.destroyed === true)
  return hash
}

function verifyArchive(directory, hashes) {
  assert.deepEqual(readdirSync(directory).sort(), scenarios.flatMap(s => [`${s}.json`, `${s}.json.sha256`]).sort())
  for (const scenario of scenarios) {
    const file = join(directory, `${scenario}.json`)
    const bytes = readFileSync(file)
    assert.equal(digest(bytes), hashes[scenario])
    assert.equal(readFileSync(`${file}.sha256`, 'utf8'), `${hashes[scenario]}  ${scenario}.json\n`)
    const m = JSON.parse(bytes)
    assert.deepEqual([m.scenario, m.run, m.attempt, m.revision],
      [scenario, process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT, process.env.GITHUB_SHA])
    assert(m.finished && m.destroyed && m.logsChecked && m.schemasAbsent && m.reader.readerRemoved)
  }
}

async function instance(scenario, report, directory) {
  const deadline = performance.now() + 300000
  const marker = `yiling-b3-2-isolated:${nonce()}`
  const label = `yiling.b32.disposable=${marker}`
  const schema = `a6_${nonce()}`, readerSchema = `a6_reader_${nonce()}`
  const manifest = { scenario, marker, schema, readerSchema, imageTag, dataDir, bootstrap: [],
    runtime: await provenance(), vectors: report, run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT, revision: process.env.GITHUB_SHA }
  const secrets = [randomBytes(32).toString('hex')]
  const owned = () => docker(['container', 'ls', '-aq', '--no-trunc', '--filter', `label=${label}`])
  const safe = text => safeText(text, secrets)
  let id, hash
  try {
    id = docker(['run', '--pull', 'never', '--rm', '-d', '--label', label, '--tmpfs', dataDir,
      '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', imageTag, '-c', 'log_statement=none',
      '-c', 'log_min_error_statement=panic'], undefined, { POSTGRES_PASSWORD: secrets[0] })
    assert.match(id, /^[a-f0-9]{64}$/u)
    assert.equal(owned(), id)
    await waitForPostgres(id)
    const systemIdentifier = docker(['exec', '--user', 'postgres', id, 'psql', '-XAt', '-d', 'postgres',
      '-c', 'SELECT system_identifier FROM pg_catalog.pg_control_system()'])
    assert.match(systemIdentifier, /^[1-9]\d+$/u)
    const port = Number(docker(['port', id, '5432/tcp']).split(':').at(-1))
    assert(Number.isInteger(port) && port > 0 && port <= 65535)
    const target = { host: '127.0.0.1', port, marker, systemIdentifier }
    const startedAt = docker(['inspect', '--format', '{{.State.StartedAt}}', id])
    const proof = { [containerKey]: id, [startKey]: startedAt }
    verifyContainer(proof, target)
    assert.equal(consumeContainer(id, systemIdentifier), 'owned')
    verifyContainer(proof, target)
    Object.assign(manifest, target, { id, startedAt, tmpfs: dataDir })
    const config = await provision(target, manifest, secrets, deadline)
    const source = await buildA6Source({ scenario, schema, readerSchema })
    manifest.source = source.manifest
    await admin(config, manifest, async c => {
      manifest.roles = (await c.query(`SELECT oid,rolname,rolcanlogin FROM pg_roles WHERE rolname LIKE 'b3%'
        ORDER BY rolname`)).rows
      assert.equal(manifest.roles.length, 10)
      manifest.members = (await c.query(`SELECT * FROM pg_auth_members WHERE member=ANY($1::oid[])`,
        [manifest.roles.map(r => r.oid)])).rows
      await transaction(c, source.setup)
      manifest.before = await catalog(c, schema)
      const { functions, constraints, triggers, relations, indexes } = manifest.before
      assert(indexes.every(i => i.indisvalid && i.indisready))
      assert(constraints.every(k => k.convalidated))
      const business = triggers.filter(t => !t.tgisinternal)
      assert.equal(functions.length, scenario === 'F2' ? 4 : 24)
      assert.equal(business.length, scenario === 'F2' ? 1 : 40)
      if (scenario !== 'F2') {
        assert.equal(constraints.filter(k => k.contype === 'f').length, 17)
        assert.equal(triggers.length - business.length, 68)
        const guard = business.find(t => t.tgname === 'b32_operation_insert_guard')
        assert.equal(guard.tgtype, 7)
        assert.equal(guard.tgenabled, 'O')
        assert.equal(guard.tgfoid, functions.find(f => f.proname === guard.tgname).oid)
        assert.equal(guard.tgrelid, relations.find(r => r.relname === 'egress_management_operations').oid)
      }
    })
    verifyContainer(proof, target)
    await testA6Reader({ scenario, source, config, manifest })
    // Never enter SQL cleanup on a failed or uncertain observed channel.
    verifyContainer(proof, target)
    await admin(config, manifest, async c => {
      if (scenario === 'F2') await finalizeMirror(c, source, manifest)
      manifest.after = await catalog(c, schema)
      if (scenario !== 'F2') assert.deepEqual(manifest.after, manifest.before)
      else {
        assert.deepEqual(manifest.after.functions, [])
        assert(manifest.after.triggers.every(t => t.tgisinternal))
        assert.deepEqual(manifest.after.relations.filter(r => r.relkind === 'r').map(r => r.relname).sort(),
          [...Object.keys(source.columns), 'egress_fixed_gate'].sort())
        assert.deepEqual(manifest.after.types.filter(t => t.typtype === 'e').map(t => t.typname), ['ManagementState'])
      }
      await transaction(c, source.cleanup)
      assert.deepEqual((await c.query('SELECT nspname FROM pg_namespace WHERE nspname=ANY($1)', [[schema, readerSchema]])).rows, [])
      manifest.schemasAbsent = true
    })
    verifyContainer(proof, target)
    assert(performance.now() < deadline)
    manifest.finished = true
  } finally {
    try {
      if (id && owned() === id) {
        const logs = spawnSync('docker', ['logs', id], { encoding: 'utf8', timeout: 15000 })
        assert.equal(logs.status, 0)
        safe(logs.stdout + logs.stderr)
        manifest.logsChecked = true
      }
    } finally {
      try {
        const remaining = owned()
        if (remaining) {
          assert.match(remaining, /^[a-f0-9]{64}$/u)
          if (id) assert.equal(remaining, id)
          destroyContainer(remaining)
        }
        assert.equal(owned(), '')
        if (id) assert.equal(docker(['container', 'ls', '-aq', '--no-trunc', '--filter', `id=${id}`]), '')
        manifest.destroyed = Boolean(id)
      } finally {
        hash = publish(directory, manifest, secrets)
      }
    }
  }
  assert(manifest.logsChecked && manifest.destroyed)
  return hash
}

try {
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.GITHUB_JOB, 'n5-disposable-docker')
  checkRawReceiver()
  await provenance()
  assert(isAbsolute(process.env.RUNNER_TEMP))
  assert.match(process.env.GITHUB_RUN_ID, /^[1-9]\d*$/u)
  assert.match(process.env.GITHUB_RUN_ATTEMPT, /^[1-9]\d*$/u)
  assert.match(process.env.GITHUB_SHA, /^[a-f0-9]{40}$/u)
  const directory = join(process.env.RUNNER_TEMP, 'b32-a6-evidence')
  mkdirSync(directory, { mode: 0o700 })
  const report = await vectors()
  const hashes = {}
  for (const scenario of scenarios) hashes[scenario] = await instance(scenario, report, directory)
  verifyArchive(directory, hashes)
  console.log('A6 O/M/F2 checks passed')
} catch (error) {
  console.error('A6 failed', error.stack?.match(/(?:a6-[\w-]+|test-b32-savepoint-docker|test-a6-reader)\.mjs:\d+/u)?.[0] ?? 'preflight')
  process.exitCode = 1
}
