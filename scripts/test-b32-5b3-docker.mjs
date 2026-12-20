// 5B-3 milestone 1. Run directly with Node, or use --test-failures.
// The host owns Docker. Only the pinned Linux worker opens database sessions.
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  containerKey, startKey, imageTag, dataDir, docker, verifyContainer,
  waitForPostgres, consumeContainer, destroyContainer,
} from './b3-2-isolated/disposable.mjs'
import { migrationRole } from './b3-2-isolated/paths.mjs'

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
  ['client', 'E_CONNECTION'],
])
const args = process.argv.slice(2)
const worker = args[0] === '--worker'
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
      writeSync(2, '5B-3 M1 FAIL ' + code + ' CLEAN\n')
    } catch {
      writeSync(2, '5B-3 M1 FAIL E_CLEANUP\n')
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

function inspectEnvironment() {
  const endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])
  check(endpoint.startsWith('unix:///') || endpoint.startsWith('npipe:////./pipe/'))
  check(docker(['version', '--format', '{{.Server.Os}}/{{.Server.Arch}}']) === 'linux/amd64')
  for (const image of [imageTag, nodeImage]) {
    check(/@sha256:[0-9a-f]{64}$/u.test(image))
    check(docker(['image', 'inspect', '--format', '{{.Os}}/{{.Architecture}}', image]) === 'linux/amd64')
  }
}

function attach(id, input) {
  return spawnSync('docker', ['start', '-a', '-i', id], {
    input, encoding: 'utf8', timeout: 45000, maxBuffer: 16384, windowsHide: true,
  })
}

function runWorker(fault, pgId, input) {
  const network = pgId ? 'container:' + pgId : 'none'
  const options = ['-i', '--network', network, '--read-only', '--user', 'node',
    '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL', '--workdir', '/work']
  for (const dir of ['scripts', 'node_modules']) {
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
      if (!armed && [...faults.values(), 'E_RUNTIME', 'E_BOOTSTRAP', 'E_ACL', 'E_TIMEOUT'].includes(code)) fatal(code)
    }
    fatal('E_WORKER')
  }
  check(result.stderr === '')
  return result.stdout.trim()
}

async function provision(fault) {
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
  const output = runWorker(fault, id, [marker, password, systemIdentifier].join('\n'))
  stage = 'E_POSTFLIGHT'
  const match = /^M1 CLOSED ([1-9]\d{0,9})$/u.exec(output)
  check(match && fault === 'normal')
  verifyContainer(proof, target)
  // This check runs only after the worker confirmed COMMIT and closed its client.
  const final = docker(local, `SELECT oid, shobj_description(oid,'pg_database'),
    (SELECT count(*) FROM pg_stat_activity WHERE datname='yiling_b3_2_foundation' AND backend_type='client backend')
    FROM pg_database WHERE datname='yiling_b3_2_foundation'`)
  check(final === [match[1], marker, '0'].join('|'))
  stage = 'E_CLEANUP'
  cleanup()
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
  let stepId, oid, migratorPassword
  let issued = 0
  await testB0({
    target, bootstrap: password,
    password() {
      const value = secret()
      if (stepId === 'B50' && ++issued === 1) migratorPassword = value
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
  check(issued === 8 && migratorPassword && Number.isInteger(oid) && oid > 0)
  return { oid, migratorPassword }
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

async function workerMain(fault) {
  stage = 'E_RUNTIME'
  check(process.pid === 1 && existsSync('/.dockerenv'))
  const { provenance } = await import('./b3-2-isolated/a6-observer.mjs')
  const runtime = await provenance()
  check(runtime.executableSha256 === nodeHash && runtime.execPath === '/usr/local/bin/node')
  const yarn = execFileSync('yarn', ['--version'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] })
  check(yarn.trim() === '1.22.22')
  if (fault === 'runtime') {
    console.log('M1 RUNTIME')
    return
  }
  const values = readFileSync(0, 'utf8').split('\n')
  const [marker, password, systemIdentifier] = values
  check(values.length === 3 && /^yiling-b3-2-isolated:[0-9a-f]{32}$/u.test(marker)
    && fullId(password) && /^[1-9]\d{0,19}$/u.test(systemIdentifier))
  // This process shares only the verified PG container's network namespace.
  const target = { host, port: 5432, marker, systemIdentifier }
  stage = 'E_BOOTSTRAP'
  const { default: pg } = await import('pg')
  const { checkMembership } = await import('./b3-2-isolated/test-b0.mjs')
  const { oid, migratorPassword } = await bootstrap(pg, target, password)
  const client = new pg.Client({
    host, port: target.port, database, user: migrationRole, password: migratorPassword, ssl: false,
    options: '-c search_path=pg_catalog -c statement_timeout=20000', client_encoding: 'UTF8',
    connectionTimeoutMillis: 5000, query_timeout: 25000,
  })
  client.on('error', () => fatal('E_CONNECTION'))
  stage = 'E_CONNECTION'
  try {
    await client.connect()
    stage = 'E_IDENTITY'
    await checkSession(client, target, oid)
    await checkMembership(client)
    if (fault === 'identity') {
      injected = true
      await checkSession(client, target, oid + 1)
      fatal('E_FIXTURE')
    }
    stage = 'E_ACL'
    await exerciseSchema(client, fault)
    stage = 'E_IDENTITY'
    await checkMembership(client)
    await checkSession(client, target, oid)
  } finally {
    await client.end()
  }
  console.log('M1 CLOSED', oid)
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
    check(child.status === 1 && child.stdout === '' && child.stderr.trim() === '5B-3 M1 FAIL ' + expected + ' CLEAN')
    console.log('5B-3 M1 PASS', fault, expected, 'exit=1 clean')
  }
}

try {
  clearEnvironment()
  if (args.length === 1 && args[0] === '--test-failures') {
    testFailures()
  } else {
    const fault = args[1] ?? 'normal'
    const timer = setTimeout(() => fatal('E_TIMEOUT'), worker ? 40000 : 120000)
    if (worker) {
      check(args.length === 2 && (fault === 'runtime' || fault === 'normal' || faults.has(fault)))
      await workerMain(fault)
    } else {
      check(args.length === 0 || (args.length === 2 && args[0] === '--case' && faults.has(fault)))
      await provision(fault)
    }
    clearTimeout(timer)
  }
} catch {
  fatal(stage)
}
