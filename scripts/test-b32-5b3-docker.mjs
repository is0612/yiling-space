// --full runs the pinned local suites, lifecycle, J/O/M/F2 and failure checks.
// The host owns Docker. Only the pinned Linux worker opens database sessions.
import { execFileSync, spawnSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  containerKey, startKey, imageTag, dataDir, docker, verifyContainer,
  waitForPostgres, consumeContainer, destroyContainer,
} from './b3-2-isolated/disposable.mjs'
import { migrationRole } from './b3-2-isolated/paths.mjs'
import { A6_TABLES, BYTE_LIMIT, a6ErrorCode, roundTripA6Snapshot } from './b3-2-isolated/a6-snapshot-codec.mjs'
import { adaptA6Snapshot, probeBpchar, readCatalog } from './b3-2-isolated/a6-snapshot-adapter.mjs'
import { compareA6Snapshots } from './b3-2-isolated/a6-multiset.mjs'

const nodeImage = 'node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
const nodeHash = '2f822d544601dfff107f57d945b649d15c5bf6302595735a6bd9cdc7ee9669bd'
const database = 'yiling_b3_2_foundation'
const host = '127.0.0.1'
const script = fileURLToPath(import.meta.url)
const forbidden = /^(?:PG|POSTGRES|YILING_B3_2_ISOLATED_|DATABASE_URL$|DIRECT_URL$|SHADOW_DATABASE_URL$|DOCKER_|NODE_OPTIONS$|NODE_PATH$|NODE_DEBUG|DEBUG$)/iu
const fullId = value => /^[a-f0-9]{64}$/u.test(value)
const nonce = () => randomBytes(16).toString('hex')
const secret = () => randomBytes(32).toString('hex')
const faults = new Map([
  ['startup', 'E_START'], ['reuse', 'E_CLAIM'], ['identity', 'E_IDENTITY'],
  ['unknown', 'E_UNKNOWN'], ['rejection', 'E_REJECTION'], ['exception', 'E_EXCEPTION'],
  ['client', 'E_CONNECTION'], ['catalog', 'E_CATALOG'],
])
const args = process.argv.slice(2)
const worker = args[0] === '--worker'
const instances = ['J', 'O', 'M', 'F2']
const milestone = args[0] === '--full' ? 'M3' : args[0] === '--milestone-2' || args[1] === 'catalog' ? 'M2' : 'M1'
const integrationErrors = ['E_GOLDEN', 'E_DEPLOY', 'E_PROBE', 'E_CATALOG', 'E_DIRECTORY',
  'E_READER', 'E_SNAPSHOT', 'E_MANIFEST', 'E_CROSS', 'E_SCHEMA']
const owned = []
let stage = 'E_PREFLIGHT'
let finishing = false
let injected = false

function check(ok) {
  if (!ok) throw new Error('E_CHECK')
}

// No SQL in the terminal path. Even a timed-out create can leave a container.
// Only the unguessable label for this launch and the full ID authorize removal.
function cleanup() {
  let failed = false
  for (const asset of owned.toReversed()) {
    try {
      const found = find(asset.label)
      if (found) {
        check(fullId(found) && (!asset.id || asset.id === found))
        destroyContainer(found)
      }
      check(find(asset.label) === '')
      if (asset.id) check(docker(['container', 'ls', '-aq', '--no-trunc', '--filter', 'id=' + asset.id]) === '')
    } catch {
      failed = true
    }
  }
  check(!failed)
}

function fatal(code) {
  if (finishing) return
  finishing = true
  if (worker) {
    // The owning process verifies the worker status and destroys its namespace.
    writeSync(2, (injected ? 'M1 INJECTED ' : 'M1 ') + code + '\n')
  } else {
    try {
      cleanup()
      writeSync(2, '5B-3 ' + milestone + ' FAIL ' + code + ' CLEAN\n')
    } catch {
      writeSync(2, '5B-3 ' + milestone + ' FAIL E_CLEANUP\n')
    }
  }
  process.exit(1)
}

process.on('unhandledRejection', () => fatal('E_REJECTION'))
process.on('uncaughtException', () => fatal('E_EXCEPTION'))
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => fatal('E_SIGNAL'))

function clearEnvironment() {
  for (const key of Object.keys(process.env)) if (forbidden.test(key)) delete process.env[key]
  check(!Object.keys(process.env).some(key => forbidden.test(key)))
}

function find(label) {
  return docker(['container', 'ls', '-aq', '--no-trunc', '--filter', 'label=' + label])
}

function create(label, image, options, command, env = {}) {
  const asset = { label }
  owned.push(asset)
  const id = docker(['create', '--rm', '--pull', 'never', '--label', label, '--log-driver', 'none',
    '--memory', '512m', '--memory-swap', '512m', '--pids-limit', '128', '--cpus', '1',
    ...options, image, ...command], undefined, env)
  check(fullId(id))
  asset.id = id
  check(find(label) === id)
  const expected = docker(['image', 'inspect', '--format', '{{.Id}}', image])
  const startup = docker(['inspect', '--format',
    '{{.Id}} {{.Image}} {{.State.Status}} {{.HostConfig.Privileged}} {{.HostConfig.AutoRemove}} {{.HostConfig.LogConfig.Type}}', id])
  check(startup === [id, expected, 'created', 'false', 'true', 'none'].join(' '))
  check(docker(['inspect', '--format',
    '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.PidsLimit}} {{.HostConfig.NanoCpus}}', id])
    === '536870912 536870912 128 1000000000')
  return id
}

function inspectEnvironment(prepareNode = false) {
  const endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])
  check(endpoint.startsWith('unix:///') || endpoint.startsWith('npipe:////./pipe/'))
  check(docker(['version', '--format', '{{.Server.Os}}/{{.Server.Arch}}']) === 'linux/amd64')
  // Fresh N5 hosts have pulled only PostgreSQL. Never fall back to a tag.
  if (prepareNode && spawnSync('docker', ['image', 'inspect', nodeImage], {
    stdio: 'ignore', windowsHide: true, timeout: 10000,
  }).status === 1) {
    check(spawnSync('docker', ['pull', '--platform', 'linux/amd64', nodeImage], {
      stdio: 'ignore', windowsHide: true, timeout: 120000,
    }).status === 0)
  }
  for (const image of [imageTag, nodeImage]) {
    check(/@sha256:[0-9a-f]{64}$/u.test(image))
    check(docker(['image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image]) === 'linux/amd64')
  }
}

function attach(id, input) {
  return spawnSync('docker', ['start', '-a', '-i', id], {
    input, encoding: 'utf8', timeout: 45000, maxBuffer: 2 * BYTE_LIMIT, windowsHide: true,
  })
}

function runWorker(fault, pgId, input) {
  const network = pgId ? 'container:' + pgId : 'none'
  const options = ['-i', '--network', network, '--read-only', '--user', 'node',
    '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL', '--workdir', '/work']
  const dirs = ['scripts', 'node_modules']
  if (instances.includes(fault) || fault === 'catalog' || fault === 'matrix') {
    options.push('--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777')
    dirs.push('docs/reviews', 'prisma/b3-2-isolated')
  }
  for (const dir of dirs) {
    const src = fileURLToPath(new URL('../' + dir, import.meta.url))
    options.push('--mount', 'type=bind,src=' + src + ',dst=/work/' + dir + ',readonly')
  }
  const id = create('yiling.b32.m1worker=' + nonce(), nodeImage, options,
    ['node', '--max-old-space-size=256', 'scripts/test-b32-5b3-docker.mjs', '--worker', fault])
  check(docker(['inspect', '--format', '{{.HostConfig.NetworkMode}} {{.HostConfig.ReadonlyRootfs}}', id]) === network + ' true')
  const result = attach(id, input)
  check(!result.error && !result.signal)
  if (result.status !== 0) {
    const diagnostic = /^M1 (INJECTED )?(E_[A-Z_]+)\r?\n$/u.exec(result.stderr)
    if (result.status === 1 && result.stdout === '' && diagnostic) {
      const [, armed, code] = diagnostic
      if (faults.has(fault)) {
        if (armed && code === faults.get(fault)) fatal(code)
        fatal('E_FIXTURE')
      }
      if (!armed && [...faults.values(), ...integrationErrors, 'E_RUNTIME', 'E_BOOTSTRAP', 'E_ACL', 'E_TIMEOUT'].includes(code)) fatal(code)
    }
    fatal('E_WORKER')
  }
  check(result.stderr === '')
  return result.stdout.trim()
}

async function provision(fault, transfer = []) {
  inspectEnvironment()
  stage = 'E_RUNTIME'
  check(runWorker('runtime', null, '') === 'M1 RUNTIME')
  stage = 'E_CREATE'
  const marker = 'yiling-b3-2-isolated:' + nonce()
  const password = secret()
  const config = ['-c', 'log_statement=none', '-c', 'log_min_error_statement=panic',
    '-c', 'log_error_verbosity=terse', '-c', 'max_stack_depth=2MB', '-c', 'statement_timeout=20000',
    '-c', 'b3_2.m1_marker=' + marker]
  if (fault === 'startup') config.push('-c', 'max_connections=0')
  const id = create('yiling.b32.disposable=' + marker, imageTag, [
    '--tmpfs', dataDir + ':rw,size=256m', '-p', host + '::5432', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_INITDB_ARGS',
  ], config, {
    POSTGRES_PASSWORD: password,
    POSTGRES_INITDB_ARGS: '--auth-host=scram-sha-256 --auth-local=trust --encoding=UTF8 --locale=C',
  })
  if (fault === 'startup') {
    const failed = attach(id, '')
    check(!failed.error && failed.status === 1 && /max_connections/u.test(failed.stdout + failed.stderr))
    fatal('E_START')
  }
  stage = 'E_START'
  check(docker(['start', id]) === id)
  await waitForPostgres(id)
  stage = 'E_CONTAINER'
  const local = ['exec', '-i', '--user', 'postgres', id, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres']
  const baseline = docker(local, `SELECT system_identifier, current_setting('b3_2.m1_marker'),
    current_setting('server_encoding'), current_setting('max_stack_depth'),
    (SELECT count(*) FROM pg_catalog.pg_database WHERE NOT datistemplate AND datname <> 'postgres')
    FROM pg_catalog.pg_control_system()`)
  const [systemIdentifier] = baseline.split('|')
  check(baseline === [systemIdentifier, marker, 'UTF8', '2MB', '0'].join('|'))
  const binding = /^127\.0\.0\.1:([1-9]\d{0,4})$/u.exec(docker(['port', id, '5432/tcp']))
  check(binding && Number(binding[1]) <= 65535 && /^[1-9]\d{0,19}$/u.test(systemIdentifier))
  const target = { host, port: Number(binding[1]), marker, systemIdentifier }
  const proof = { [containerKey]: id, [startKey]: docker(['inspect', '--format', '{{.State.StartedAt}}', id]) }
  verifyContainer(proof, target)
  stage = fault === 'reuse' ? 'E_FIXTURE' : 'E_CLAIM'
  check(consumeContainer(id, systemIdentifier) === 'owned')
  if (fault === 'reuse') {
    check(consumeContainer(id, systemIdentifier) === 'other')
    fatal('E_CLAIM')
  }
  stage = 'E_CONTAINER'
  verifyContainer(proof, target)
  stage = 'E_WORKER'
  const output = runWorker(fault, id, [marker, password, systemIdentifier, ...transfer].join('\n'))
  stage = 'E_POSTFLIGHT'
  const match = /^M1 CLOSED ([1-9]\d{0,9})(?: ([A-Za-z0-9+/]+={0,2}))?$/u.exec(output)
  check(match && (fault === 'normal' || instances.includes(fault)))
  check(Boolean(match[2]) === ['O', 'M'].includes(fault))
  verifyContainer(proof, target)
  // This check runs only after the worker confirmed COMMIT and closed its client.
  const final = docker(local, `SELECT oid, shobj_description(oid,'pg_database'),
    (SELECT count(*) FROM pg_stat_activity WHERE datname='yiling_b3_2_foundation' AND backend_type='client backend')
    FROM pg_database WHERE datname='yiling_b3_2_foundation'`)
  check(final === [match[1], marker, '0'].join('|'))
  stage = 'E_CLEANUP'
  cleanup()
  owned.length = 0
  if (instances.includes(fault)) {
    console.log('5B-3 M2 PASS', fault, 'sessions=0 manifests=0 destroyed')
    return match[2]
  }
  console.log('5B-3 M1 PASS runtime identity bootstrap ACL schema sessions destroyed')
}

// This session is separate from the unchanged B0 bootstrap sessions.
const identitySQL = `SELECT session_user, current_user, current_database(), pg_backend_pid(),
  (SELECT system_identifier FROM pg_control_system()), oid, datdba::regrole::text,
  shobj_description(oid,'pg_database'), current_setting('b3_2.m1_marker'),
  current_setting('server_version'), current_setting('server_version_num'),
  pg_encoding_to_char(encoding), datcollate, datctype, datlocprovider, current_setting('server_encoding'),
  current_setting('client_encoding'), current_setting('search_path'), current_setting('statement_timeout'),
  current_setting('max_stack_depth'), current_setting('is_superuser'), inet_server_addr()::text,
  inet_server_port() FROM pg_database WHERE datname = current_database()`

async function checkSession(client, target, oid) {
  const result = await client.query({ text: identitySQL, rowMode: 'array' })
  check(client.getTransactionStatus() === 'I' && Number.isInteger(client.processID) && client.processID > 0)
  check(isDeepStrictEqual(result.rows, [[migrationRole, migrationRole, database, client.processID,
    target.systemIdentifier, oid, migrationRole, target.marker, target.marker, '16.15', '160015',
    'UTF8', 'C', 'C', 'c', 'UTF8', 'UTF8', 'pg_catalog', '20s', '2MB', 'off', '127.0.0.1/32', 5432]]))
}

async function bootstrap(pg, target, password) {
  const { testB0 } = await import('./b3-2-isolated/test-b0.mjs')
  let stepId, oid
  const passwords = []
  await testB0({
    target, bootstrap: password,
    password() {
      const value = secret()
      if (stepId === 'B50') passwords.push(value)
      return value
    },
    async step(code, _identity, _expected, action, expectedState = '00000') {
      stepId = code
      try {
        const result = await action()
        if (code === 'B08') oid = result.databaseOid
      } catch (error) {
        check(expectedState !== '00000' && error instanceof pg.DatabaseError && error.code === expectedState)
        return
      }
      check(expectedState === '00000')
    },
  })
  check(new Set(passwords).size === 8 && passwords.length === 8 && Number.isInteger(oid) && oid > 0)
  // B50 issues L, O, M first. No other login is used by the Reader.
  return { oid, passwords: passwords.slice(0, 3) }
}

const aclSQL = `SELECT nspowner::regrole::text, has_schema_privilege('b3_2_writer',oid,'USAGE'),
  (SELECT count(*)::int FROM aclexplode(nspacl) WHERE grantee <> nspowner),
  (SELECT count(*)::int FROM aclexplode(nspacl) WHERE grantee = 'b3_2_writer'::regrole
    AND grantor = nspowner AND privilege_type = 'USAGE' AND NOT is_grantable)
  FROM pg_namespace WHERE nspname=$1`

// Once a command has been sent, missing acknowledgement is terminal.
// The watchdog exits the worker directly, without issuing a recovery query.
async function command(client, sql, expected, timeout = 23000) {
  const watchdog = setTimeout(() => fatal('E_UNKNOWN'), timeout)
  try {
    const result = await client.query(sql)
    check(result.command === expected)
  } finally {
    clearTimeout(watchdog)
  }
}

async function exerciseSchema(client, fault) {
  const schema = 'a6_m1_' + nonce()
  check(/^a6_m1_[0-9a-f]{32}$/u.test(schema))
  const acl = async () => (await client.query({ text: aclSQL, values: [schema], rowMode: 'array' })).rows
  check((await acl()).length === 0)
  await command(client, 'BEGIN', 'BEGIN')
  check(client.getTransactionStatus() === 'T')
  await command(client, 'CREATE SCHEMA ' + schema, 'CREATE')
  await command(client, 'GRANT USAGE ON SCHEMA ' + schema + ' TO b3_2_writer', 'GRANT')
  check(isDeepStrictEqual(await acl(), [[migrationRole, true, 1, 1]]))
  if (fault !== 'normal') await injectFault(client, fault)
  await command(client, 'REVOKE USAGE ON SCHEMA ' + schema + ' FROM b3_2_writer', 'REVOKE')
  check(isDeepStrictEqual(await acl(), [[migrationRole, false, 0, 0]]))
  await command(client, 'DROP SCHEMA ' + schema + ' RESTRICT', 'DROP')
  await command(client, 'COMMIT', 'COMMIT')
  check(client.getTransactionStatus() === 'I')
  check((await acl()).length === 0)
}

// Only authenticated ciphertext passes through docker attach. Neither the
// one-run key nor the payload goes into arguments, the environment or files.
function seal(key, scenario, bytes) {
  check(fullId(key) && bytes.length <= BYTE_LIMIT)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv)
  cipher.setAAD(Buffer.from(scenario))
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]).toString('base64')
}

function openSnapshot(key, scenario, envelope) {
  const data = Buffer.from(envelope, 'base64')
  check(fullId(key) && data.length > 28 && data.length <= BYTE_LIMIT + 28)
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), data.subarray(0, 12))
  cipher.setAAD(Buffer.from(scenario))
  cipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()])
}

function crossCompare([key, o, m], mirror) {
  const snapshots = { O: openSnapshot(key, 'O', o), M: openSnapshot(key, 'M', m), F2: mirror }
  const reports = []
  for (const [left, right] of [['O', 'M'], ['O', 'F2'], ['M', 'F2']]) {
    const id = 'CROSS_' + left + '_' + right
    const result = compareA6Snapshots(id, snapshots[left], snapshots[right])
    for (const mode of ['BYTE', 'SEMANTIC']) {
      for (const [i, table] of A6_TABLES.entries()) {
        const report = result[mode][i]
        check(report.comparison_id === [id, table.name, mode].join('_'))
        if (table.name === 'b3_2_version_registry') check(report.equal && report.left_row_count === 6)
        reports.push(report)
      }
    }
  }
  check(new Set(reports.map(r => r.comparison_id)).size === 54)
  return reports
}

function savePrivate(record) {
  const dir = mkdtempSync('/tmp/a6-')
  const path = dir + '/manifest'
  try {
    check((statSync(dir).mode & 0o777) === 0o700)
    const bytes = serialize(record)
    check(bytes.length <= 8 * 1024 * 1024)
    writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
    check((statSync(path).mode & 0o777) === 0o600)
    const copy = readFileSync(path)
    check(copy.equals(bytes) && isDeepStrictEqual(deserialize(copy), record))
  } finally {
    if (existsSync(path)) unlinkSync(path)
    rmdirSync(dir)
    check(!existsSync(dir))
  }
}

async function integrate(fault, session, passwords, transfer) {
  if (fault === 'J') {
    const { exercise } = await import('./b3-2-isolated/test-a6-jsonb-golden.mjs')
    await session(async client => {
      stage = 'E_GOLDEN'
      await exercise(client, record => {
        stage = 'E_MANIFEST'
        check(record.size === 66 && [...record.values()].filter(row => !row.accepted).length === 23)
        savePrivate(record)
      })
    })
    return
  }
  const scenario = fault === 'catalog' ? 'O' : fault
  const { buildA6Source } = await import('./b3-2-isolated/a6-reader-source.mjs')
  const { finalizeMirror } = await import('./b3-2-isolated/test-a6-reader.mjs')
  const schema = 'a6_' + nonce()
  const readerSchema = 'a6_reader_' + nonce()
  const mirror = scenario === 'F2'
  stage = 'E_DEPLOY'
  const source = buildA6Source({ scenario, schema, readerSchema })
  const ddl = async (client, text) => {
    await command(client, 'BEGIN', 'BEGIN')
    await client.query(text)
    check(client.getTransactionStatus() === 'T')
    await command(client, 'COMMIT', 'COMMIT')
  }
  await session(async client => {
    stage = 'E_DEPLOY'
    await ddl(client, source.setup)
  }, true)
  await session(async client => {
    stage = 'E_PROBE'
    await probeBpchar(client)
  })
  let manifest
  await session(async client => {
    stage = 'E_CATALOG'
    manifest = await readCatalog(client, schema, mirror)
  })
  const { bytes, evidence } = await firstRead(source, passwords, manifest, fault)
  await session(async client => {
    stage = 'E_SCHEMA'
    if (mirror) await finalizeMirror(client, source, { before: manifest.before })
    await ddl(client, source.cleanup)
    const remaining = await client.query('SELECT oid FROM pg_namespace WHERE nspname IN ($1,$2)', [schema, readerSchema])
    check(remaining.rowCount === 0)
  }, true)
  stage = 'E_CROSS'
  const comparisons = mirror ? crossCompare(transfer, bytes) : []
  stage = 'E_MANIFEST'
  // Never serialize the observer cycles, raw rows, default expressions or snapshot bytes.
  const { relations, enums, db } = manifest
  savePrivate({ scenario, relations, enums, db, ...evidence, comparisons })
  if (!mirror) return seal(transfer[0], scenario, bytes)
}

const identity = 'SELECT session_user, current_user, pg_catalog.pg_backend_pid()'
const settings = { client_min_messages: 'notice', TimeZone: 'UTC', DateStyle: 'ISO, YMD', bytea_output: 'hex', client_encoding: 'UTF8' }
const select = /^SELECT (0|[1-9][0-9]*)$/u

async function directory(run, readers, owner) {
  await run('SET ROLE ' + owner, 'SET')
  const entries = []
  for (const { table, signature, relation, body } of readers) {
    const [meta] = (await run(`SELECT p.oid,p.proowner::regrole,l.lanname,p.prokind,p.provolatile,p.proparallel,p.prosecdef,p.proretset,p.pronargs,
        p.proconfig,p.prosrc,p.prorettype,cl.reltype,cl.oid,cl.relowner::regrole,pg_get_functiondef(p.oid),p.proacl,p.proisstrict,p.proleakproof,p.proargtypes
        FROM pg_proc p JOIN pg_language l ON p.prolang=l.oid CROSS JOIN pg_class cl
        WHERE p.oid='${signature}'::regprocedure AND cl.oid='${relation}'::regclass AND cl.relkind='r'`, 'SELECT 1')).rows
    check(isDeepStrictEqual(meta.slice(1, 11), [owner, 'sql', 'f', 'v', 'u', 't', 't', '0', '{"search_path=pg_catalog, pg_temp"}', body]))
    check(meta[14] === owner && meta[15].includes('$function$' + body + '$function$') && meta[16] === '{}')
    check(isDeepStrictEqual(meta.slice(17), ['f', 'f', '']))
    const fromOid = (await run(`SELECT '${relation}'::regclass::oid`, 'SELECT 1')).rows[0][0]
    const attributes = (await run(`SELECT a.attname,a.atttypid,a.attnum,a.attnotnull,a.atttypmod,a.attcollation,format_type(a.atttypid,a.atttypmod),a.attacl,
        array_position(i.indkey::smallint[],a.attnum),a.attisdropped
        FROM pg_attribute a JOIN pg_index i ON i.indrelid=a.attrelid AND i.indisprimary
        WHERE a.attrelid='${relation}'::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, select)).rows
    entries.push({ table, meta, relationOid: meta[13], rowTypeOid: meta[12], fromOid, attributes })
  }
  return entries
}

async function firstRead(source, passwords, manifest, fault) {
  const { observe } = await import('./b3-2-isolated/a6-observer.mjs')
  const { scenario, schema, readerSchema, roles: { L, T, O, M } } = source
  const login = scenario === 'M' ? M : O
  const readers = A6_TABLES.map(({ name, columns, keyCount }) => {
    const relation = schema + '.' + name
    const signature = readerSchema + '.read_' + name + '()'
    const keys = columns.slice(0, keyCount).map(c => 'p."' + c.name + '"').join(', ')
    const body = `SELECT p.* FROM ${relation} AS p ORDER BY ${keys}`
    return { table: name, signature, relation, body }
  })
  const generations = new Set()
  async function wire(user, purpose, action) {
    const password = passwords[[L, O, M].indexOf(user)]
    const socket = await observe({ host, port: 5432, user, password, database, schema, readerSchema,
      scenario, purpose, deadline: performance.now() + 30000 })
    try {
      check(!generations.has(socket.generation))
      generations.add(socket.generation)
      const run = (sql, tag, status = 'I', options = {}) => socket.run(sql, { tag, status, ...options })
      const pid = String(socket.pid)
      check(isDeepStrictEqual((await run(identity, 'SELECT 1')).rows, [[user, user, pid]]))
      for (const [key, value] of Object.entries(settings)) {
        await run(`SET ${key} = '${value}'`, 'SET', 'I', { parameters: { [key]: value } })
      }
      for (const [key, value] of Object.entries(settings)) {
        check((await run(`SELECT pg_catalog.current_setting('${key}')`, 'SELECT 1')).rows[0][0] === value)
      }
      return await action(run, pid)
    } finally {
      await socket.close()
    }
  }
  const deploy = commands => wire(L, 'deploy', async run => {
    await run('BEGIN', 'BEGIN', 'T')
    await run('SET LOCAL ROLE ' + T, 'SET', 'T')
    for (const [text, tag] of commands) await run(text, tag, 'T')
    await run('COMMIT', 'COMMIT')
  })
  const refuse = purpose => wire(login, purpose, async run => {
    for (const { signature, relation } of readers) {
      const targets = purpose === 'before-readers' ? [signature, relation] : [signature]
      for (const name of targets) {
        const result = await run('SELECT * FROM ' + name, undefined, 'I', { error: { code: '42501' } })
        check(result.error.code === '42501')
      }
    }
  })
  stage = 'E_DEPLOY'
  await deploy([
    ...readers.flatMap(({ signature, relation, body }) => [
      [`CREATE FUNCTION ${signature} RETURNS SETOF ${relation} LANGUAGE sql VOLATILE PARALLEL UNSAFE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $reader$${body}$reader$`, 'CREATE FUNCTION'],
      [`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, ${T}`, 'REVOKE'],
    ]),
    [`GRANT USAGE ON SCHEMA ${readerSchema} TO ${login}`, 'GRANT'],
  ])
  stage = 'E_DIRECTORY'
  manifest.directory = await wire(L, 'directory', run => directory(run, readers, T))
  // The PG16.15 function scan has no relation origins on the wire.
  manifest.readerOrigins = A6_TABLES.map(t => t.columns.map(() => ({ tableID: 0, columnID: 0 })))
  stage = 'E_ACL'
  await refuse('before-readers')
  await deploy(readers.map(r => [`GRANT EXECUTE ON FUNCTION ${r.signature} TO ${login}`, 'GRANT']))
  stage = 'E_READER'
  // No seed, constructor or business action is executed on this path.
  const results = await wire(login, scenario + '-test', async (run, pid) => {
    await run('BEGIN', 'BEGIN', 'T')
    const xid = (await run('SELECT pg_catalog.pg_current_xact_id()', 'SELECT 1', 'T')).rows[0][0]
    check(/^[1-9]\d*$/u.test(xid))
    let timestamp
    const boundary = async () => {
      const sql = `${identity}, pg_catalog.pg_current_xact_id_if_assigned(), pg_catalog.transaction_timestamp(), pg_catalog.current_setting('transaction_isolation')`
      const [row] = (await run(sql, 'SELECT 1', 'T', { xid })).rows
      timestamp ??= row[4]
      check(timestamp && isDeepStrictEqual(row, [login, login, pid, xid, timestamp, 'read committed']))
    }
    const data = []
    await boundary()
    for (const { table, signature } of readers) {
      const result = await run('SELECT * FROM ' + signature, select, 'T', { xid })
      data.push({ table, result })
      await boundary()
    }
    await run('ROLLBACK', 'ROLLBACK', 'I', { xid })
    return data
  })
  stage = 'E_CATALOG'
  const snapshot = adaptA6Snapshot(results, manifest)
  if (fault === 'catalog') {
    // Mutate a detached directory copy only after validating the real result.
    const changed = structuredClone(manifest.directory)
    changed[0].attributes[0][2] = '2'
    try {
      adaptA6Snapshot(results, { ...manifest, directory: changed })
    } catch (error) {
      if (a6ErrorCode(error) === 'E_CATALOG') {
        injected = true
        fatal('E_CATALOG')
      }
    }
    fatal('E_FIXTURE')
  }
  check(snapshot.tables[8].rows.length === 6)
  stage = 'E_SNAPSHOT'
  const bytes = roundTripA6Snapshot(snapshot.tables)
  const reports = compareA6Snapshots('ROUND_TRIP', snapshot.tables, bytes)
  for (const mode of ['BYTE', 'SEMANTIC']) check(reports[mode].length === 9 && reports[mode].every(r => r.equal))
  const evidence = {
    fields: snapshot.raw.map(r => r.fields),
    directory: manifest.directory.map(({ table, meta, fromOid, attributes }) => ({
      table, oid: meta[0], prorettype: meta[11], proretset: meta[7], fromOid, acl: meta[16],
      bodySha256: createHash('sha256').update(meta[10]).digest('hex'), attributes,
    })),
  }
  stage = 'E_ACL'
  await deploy(readers.map(r => [`REVOKE EXECUTE ON FUNCTION ${r.signature} FROM ${login}`, 'REVOKE']))
  await refuse('after-readers')
  await deploy([
    [`REVOKE USAGE ON SCHEMA ${readerSchema} FROM ${login}`, 'REVOKE'],
    ...(scenario === 'F2' ? [[`REVOKE USAGE ON SCHEMA ${schema} FROM ${login}`, 'REVOKE']] : []),
    ...readers.map(r => [`DROP FUNCTION ${r.signature} RESTRICT`, 'DROP FUNCTION']),
    [`DROP SCHEMA ${readerSchema} RESTRICT`, 'DROP SCHEMA'],
  ])
  return { bytes, evidence }
}

// No network and no database credentials in this worker. Never forward child
// diagnostics, even when a suite exits with an unexpected error.
const suites = [
  ['snapshot-codec', 'A6 BYTE v1 PASS 760 checks, 325 fixed-category rejections'],
  ['jsonb-semantic', 'A6 JSONB PASS 157 checks, 101 fixed rejections'],
  ['multiset', 'A6 MULTISET PASS 3738 checks, 52 fixed-category rejections'],
]

async function workerMain(fault) {
  stage = 'E_RUNTIME'
  check(process.pid === 1 && existsSync('/.dockerenv'))
  const { provenance } = await import('./b3-2-isolated/a6-observer.mjs')
  const runtime = await provenance()
  check(runtime.executableSha256 === nodeHash && runtime.execPath === '/usr/local/bin/node')
  const yarn = execFileSync('yarn', ['--version'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] })
  check(yarn.trim() === '1.22.22')
  if (fault === 'matrix') {
    for (const [name, summary] of suites) {
      const child = spawnSync(process.execPath, ['scripts/b3-2-isolated/test-a6-' + name + '.mjs'], {
        timeout: 12000, maxBuffer: 4096, encoding: 'utf8',
      })
      check(child.status === 0 && child.stderr === '' && child.stdout.trim() === summary)
    }
    console.log('M3 MATRIX')
    return
  }
  if (fault === 'runtime') {
    console.log('M1 RUNTIME')
    return
  }
  const values = readFileSync(0, 'utf8').split('\n')
  const [marker, password, systemIdentifier, ...transfer] = values
  check(transfer.length === (fault === 'F2' ? 3 : ['O', 'M'].includes(fault) ? 1 : 0))
  check(/^yiling-b3-2-isolated:[0-9a-f]{32}$/u.test(marker)
    && fullId(password) && /^[1-9]\d{0,19}$/u.test(systemIdentifier))
  // This process shares only the verified PG container's network namespace.
  const target = { host, port: 5432, marker, systemIdentifier }
  stage = 'E_BOOTSTRAP'
  const { default: pg } = await import('pg')
  const { checkMembership } = await import('./b3-2-isolated/test-b0.mjs')
  const { oid, passwords } = await bootstrap(pg, target, password)
  const config = {
    host, port: target.port, database, user: migrationRole, password: passwords[0], ssl: false,
    options: '-c search_path=pg_catalog -c statement_timeout=20000', client_encoding: 'UTF8',
    connectionTimeoutMillis: 5000, query_timeout: 25000,
  }
  let envelope
  const session = async (action, admin = false) => {
    const client = new pg.Client(config)
    client.on('error', () => fatal('E_CONNECTION'))
    stage = 'E_CONNECTION'
    try {
      await client.connect()
      stage = 'E_IDENTITY'
      await checkSession(client, target, oid)
      if (admin) await checkMembership(client)
      await action(client)
      stage = 'E_IDENTITY'
      if (admin) await checkMembership(client)
      await checkSession(client, target, oid)
    } finally {
      await client.end()
    }
  }
  if (instances.includes(fault) || fault === 'catalog') {
    envelope = await integrate(fault, session, passwords, transfer)
  } else await session(async client => {
    if (fault === 'identity') {
      injected = true
      await checkSession(client, target, oid + 1)
      fatal('E_FIXTURE')
    }
    stage = 'E_ACL'
    await exerciseSchema(client, fault)
  }, true)
  console.log('M1 CLOSED', oid + (envelope ? ' ' + envelope : ''))
}

// Every injected asynchronous failure occurs with a live grant in an open
// transaction. No SQL may be dispatched afterwards, including cleanup SQL.
async function injectFault(client, fault) {
  const error = new Error('PRIVATE_M1_MESSAGE', { cause: 'PRIVATE_M1_CAUSE' })
  error.detail = 'PRIVATE_M1_PARAMETER'
  error.query = 'PRIVATE_M1_SQL'
  error.hint = 'PRIVATE_M1_HINT'
  stage = 'E_FIXTURE'
  injected = true
  if (fault === 'unknown') {
    await command(client, 'SELECT pg_catalog.pg_sleep(2)', 'SELECT', 100)
    fatal('E_FIXTURE')
  }
  if (fault === 'client') client.emit('error', error)
  else if (fault === 'exception') setImmediate(() => { throw error })
  else if (fault === 'rejection') void Promise.reject(error)
  await new Promise(resolve => setTimeout(resolve, 1000))
  fatal('E_FIXTURE')
}

function testFailures() {
  stage = 'E_FIXTURE'
  for (const [fault, expected] of faults) {
    const child = spawnSync(process.execPath, [script, '--case', fault], {
      env: { ...process.env, PGHOST: 'PRIVATE_M1_HOST', PGPASSWORD: 'PRIVATE_M1_PASSWORD',
        YILING_B3_2_ISOLATED_TARGET: 'PRIVATE_M1_TARGET', DATABASE_URL: 'PRIVATE_M1_URL', DIRECT_URL: 'PRIVATE_M1_URL' },
      encoding: 'utf8', windowsHide: true, timeout: 240000, maxBuffer: 16384,
    })
    const label = fault === 'catalog' ? '5B-3 M2' : '5B-3 M1'
    check(child.status === 1 && child.stdout === '' && child.stderr.trim() === label + ' FAIL ' + expected + ' CLEAN')
    console.log(label, 'PASS', fault, expected, 'exit=1 clean')
  }
}

try {
  clearEnvironment()
  if (args.length === 1 && args[0] === '--test-failures') {
    testFailures()
  } else {
    const fault = args[1] ?? 'normal'
    const full = args.length === 1 && args[0] === '--full'
    const timer = setTimeout(() => fatal('E_TIMEOUT'), worker ? 40000 : full ? 1800000 : args[0] === '--milestone-2' ? 480000 : 120000)
    if (worker) {
      check(args.length === 2 && (['runtime', 'normal', 'matrix'].includes(fault) || faults.has(fault) || instances.includes(fault)))
      await workerMain(fault)
    } else if (full || (args.length === 1 && args[0] === '--milestone-2')) {
      if (full) {
        inspectEnvironment(true)
        stage = 'E_MATRIX'
        check(runWorker('matrix', null, '') === 'M3 MATRIX')
        cleanup()
        owned.length = 0
        for (const [, summary] of suites) console.log(summary)
        console.log('5B-3 M3 MATRIX PASS fixtures=14 BYTE=126 SEMANTIC=126')
        await provision('normal')
      }
      const key = secret()
      await provision('J')
      const ordinary = await provision('O', [key])
      const management = await provision('M', [key])
      await provision('F2', [key, ordinary, management])
      console.log('5B-3 M2 PASS J=18/7/23 readers=27 columns=249 pairs=3 comparisons=54 registry=6')
      if (full) {
        testFailures()
        console.log('5B-3 M3 PASS clean')
      }
    } else {
      check(args.length === 0 || (args.length === 2 && args[0] === '--case' && faults.has(fault)))
      await provision(fault)
    }
    clearTimeout(timer)
  }
} catch {
  fatal(stage)
}
