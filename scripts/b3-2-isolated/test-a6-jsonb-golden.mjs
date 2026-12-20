// J vectors for both the isolated Runner and standalone --calibrate / golden runs.
// The default run checks the frozen expectations and compares only server output.
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { SINGLE, PAIR, goldenQuery } from './a6-jsonb-golden-templates.mjs'
import {
  docker, imageTag, dataDir, containerKey, startKey, verifyContainer,
  waitForPostgres, consumeContainer, destroyContainer,
} from './disposable.mjs'

const nodeImage = 'node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
const login = 'b3_2_migrator'
const phase = process.argv.includes('--calibrate') ? 'CALIBRATION' : 'GOLDEN'
const worker = process.argv.includes('--j-worker')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
// Independent CALIBRATION digest. Neither mode writes or updates expectations.
const baselineDigest = '532d1829d2fbba20764a3a6bd5967766d9f2f71d57cc20f41f891e2f099f9b5f'
const measuredLimits = Object.freeze({
  inputBytes: 1048576, depth: 16374, nodes: 524288, objectKeys: 209715, arrayElements: 524287, keyBytes: 5767162,
})
let stage = 'START'
const marker = randomBytes(24).toString('hex')
let connectionFailed = false
let manifestDigest

function check(ok) {
  if (!ok) throw new Error('E_GOLDEN')
}

// IDs, local categories and SQLSTATEs are fixed before opening the session.
// REL_16_15: jsonapi.c, jsonfuncs.c json_errsave_error(), numeric.c and errcodes.txt.
const pairs = [
  ['J01', '1.0', '1', true],
  ['J02', '1.00', '1e0', true],
  ['J03', '9007199254740992', '9007199254740993', false],
  ['J04', '0.123456789012345678901', '0.123456789012345678902', false],
  ['J05', '{"a":1,"b":2}', '{"b":2,"a":1}', true],
  ['J06', '[1,2]', '[2,1]', false],
  ['J07', '{"a":1,"a":2}', '{"a":2}', true],
  ['J08', '{"a":1,"\\u0061":2}', '{"a":2}', true],
  ['J09', '"é"', '"e\\u0301"', false],
  ['J10', '-0', '0', true],
  ['J11', 'null', 'null', true],
  ['J12', 'true', '1', false],
  ['J13', '{"a":[{"b":1}]}', '{"a":[{"b":1.0}]}', true],
  ['J14', '{"a":1}', '{"a":"1"}', false],
  ['J_SQL_NULL', null, 'null', null],
  ['J_SURROGATE_PAIR', '"\\uD83D\\uDE00"', '"😀"', true],
  ['J_SIGN', '-0.012300', '-123e-4', true],
  ['J_SCALE', '12300e-4', '1.23', true],
]

const rejects = [
  ...[
    ['LEADING_ZERO', '01'], ['PLUS', '+1'], ['NO_INTEGER', '.5'], ['NO_FRACTION', '1.'],
    ['COMMA', '[1,]'], ['NAN', 'NaN'], ['INF', 'Infinity'], ['NEG_INF', '-Infinity'],
    ['ESCAPE', '"\\x"'], ['TRAILING', 'true false'], ['BAD_EXP', '1e+'],
  ].map(([id, text]) => [id, text, 'E_JSON_SYNTAX', '22P02']),
  ['NUL', '"\\u0000"', 'E_JSON_NUL', '22P05'],
  ['HIGH', '"\\ud800"', 'E_JSON_HIGH_SURROGATE', '22P02'],
  ['LOW', '"\\udfff"', 'E_JSON_LOW_SURROGATE', '22P02'],
  ['DEPTH', '['.repeat(16375) + '0' + ']'.repeat(16375), 'E_JSON_DEPTH', '54001'],
  ...[
    ['INT_OVER', '9'.repeat(131073)], ['SCALE_OVER', '0.' + '1'.repeat(16384)],
    ['EXP_OVER', '1e131072'], ['EXP_UNDER', '1e-16384'], ['ZERO_SCALE_OVER', '0e-16384'],
    ['ZERO_EXP_OVER', '0e1073741824'], ['HUGE_EXP', '1e999999999999999999999'],
    ['TRAILING_SCALE', '1.' + '0'.repeat(16384)],
  ].map(([id, text]) => [id, text, 'E_JSON_NUM', '22003']),
]

const accepted = [
  ['INT_MAX', '9'.repeat(131072), 131072],
  ['SCALE_MAX', '0.' + '1'.repeat(16383), 16385],
  ['EXP_MAX', '1e131071', 131072],
  ['EXP_MIN', '1e-16383', 16385],
  ['ZERO_SCALE_MAX', '0e-16383', 16385],
  ['ZERO_EXP_MAX', '0e1073741823', 1],
  ['DEPTH_MAX', '['.repeat(16374) + '0' + ']'.repeat(16374), 32749],
]

const identity = `SELECT current_user, session_user, current_database(), pg_backend_pid(),
  (SELECT system_identifier FROM pg_control_system()), oid, datcollate, datctype,
  current_setting('server_version'), current_setting('server_version_num'),
  current_setting('server_encoding'), current_setting('client_encoding'),
  current_setting('search_path'), current_setting('statement_timeout'),
  current_setting('max_stack_depth'), current_setting('b3_2.j_marker')
  FROM pg_database WHERE datname = current_database()`

function rejection(id, sqlstate) {
  if (sqlstate === '22003') return 'E_JSON_NUM'
  if (sqlstate === '54001') return 'E_JSON_DEPTH'
  if (sqlstate === '22P05' && id === 'NUL') return 'E_JSON_NUL'
  if (sqlstate === '22P02') {
    if (id === 'HIGH') return 'E_JSON_HIGH_SURROGATE'
    if (id === 'LOW') return 'E_JSON_LOW_SURROGATE'
    return 'E_JSON_SYNTAX'
  }
  throw new Error('E_SQLSTATE')
}

async function query(client, sql, value, rejectId = null) {
  check(!connectionFailed && client.getTransactionStatus() === 'I')
  await client.query('BEGIN READ ONLY')
  check((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only === 'on')
  const request = goldenQuery(sql, [value], client.getTransactionStatus())
  let result
  try {
    result = await client.query(request)
  } catch (error) {
    const sqlstate = error?.code
    // pg may reject before ReadyForQuery. Queue rollback only for a known server rejection.
    check(rejectId !== null && error instanceof pg.DatabaseError)
    const category = rejection(rejectId, sqlstate)
    check((await client.query('ROLLBACK')).command === 'ROLLBACK')
    check(!connectionFailed && rejectId !== null && client.getTransactionStatus() === 'I')
    return { sqlstate, category }
  }
  check((await client.query('COMMIT')).command === 'COMMIT' && client.getTransactionStatus() === 'I')
  check(!connectionFailed && rejectId === null && result.rowCount === 1 && result.rows.length === 1)
  const types = sql === SINGLE ? [25] : [25, 25, 16]
  check(result.fields.length === types.length && result.fields.every((f, i) => f.dataTypeID === types[i] && f.format === 'text'))
  check(result.rows[0].length === types.length)
  return result.rows[0]
}

async function verifySession(client, database, system, oid, token) {
  const result = await client.query({ text: identity, rowMode: 'array' })
  const expected = [login, login, database, client.processID, system, oid, 'C', 'C', '16.15', '160015',
    'UTF8', 'UTF8', 'pg_catalog', '20s', '2MB', token]
  check(!connectionFailed && result.rowCount === 1 && result.rows[0].length === expected.length
    && result.rows[0].every((value, i) => String(value) === String(expected[i])))
}

function boundaryKey(id, key) {
  if (id === 'DEPTH_MAX') {
    check(key.length === 5 * 16374 + 11)
    for (let i = 0; i < 16374; i++) check(key[i * 5] === 5 && key.readUInt32BE(i * 5 + 1) === 1)
    key = key.subarray(5 * 16374)
  }
  const [sign, coefficient, exponent] = {
    INT_MAX: [1, '9'.repeat(131072), 0],
    SCALE_MAX: [1, '1'.repeat(16383), -16383],
    EXP_MAX: [1, '1', 131071],
    EXP_MIN: [1, '1', -16383],
    ZERO_SCALE_MAX: [0, '0', 0],
    ZERO_EXP_MAX: [0, '0', 0],
    DEPTH_MAX: [0, '0', 0],
  }[id]
  check(key.length === 10 + coefficient.length && key[0] === 3 && key[1] === sign
    && key.readUInt32BE(2) === coefficient.length && key.readInt32BE(key.length - 4) === exponent
    && key.subarray(6, -4).equals(Buffer.from(coefficient)))
}

export async function exercise(client, saveManifest) {
  const semantic = phase === 'GOLDEN' ? await import('./a6-jsonb-semantic.mjs') : null
  if (semantic) {
    stage = 'LIMITS'
    const actual = semantic.JSONB_LIMITS
    check(Object.keys(actual).length === Object.keys(measuredLimits).length
      && Object.entries(measuredLimits).every(([name, limit]) => Object.hasOwn(actual, name) && actual[name] === limit))
  }
  // Private, process-local manifest. Retain digests only, never query values or driver errors.
  const manifest = new Map()
  function record(id, input, output, state = null) {
    check(!manifest.has(id))
    manifest.set(id, {
      inputHash: input === null ? null : digest(input), accepted: state === null, sqlstate: state,
      outputLength: output === null ? null : Buffer.byteLength(output),
      outputHash: output === null ? null : digest(output),
    })
  }
  function key(output) {
    return semantic.jsonbSemanticKey(output === null ? null : Buffer.from(output))
  }
  for (const [id, left, right, expected] of pairs) {
    stage = id
    const [a] = await query(client, SINGLE, left)
    const [b] = await query(client, SINGLE, right)
    record(id + '_L', left, a)
    record(id + '_R', right, b)
    const [x, y, equal] = await query(client, PAIR, [left, right])
    check(a === x && b === y && equal === expected && (a === null) === (left === null) && b !== null)
    manifest.get(id + '_L').equal = equal
    if (semantic) {
      const first = key(a)
      const second = key(b)
      if (equal === null) check(first === null && second?.equals(Buffer.from([0])))
      else check(first.equals(second) === equal)
    }
  }
  for (const [id, input, bytes] of accepted) {
    stage = id
    const [output] = await query(client, SINGLE, input)
    record(id, input, output)
    check(Buffer.byteLength(output) === bytes)
    if (semantic) boundaryKey(id, key(output))
  }
  for (const [id, input, category, state] of rejects) {
    stage = id
    const actual = await query(client, SINGLE, input, id)
    check(actual.sqlstate === state && actual.category === category)
    record(id, input, null, actual.sqlstate)
  }
  check(manifest.size === pairs.length * 2 + accepted.length + rejects.length)
  // Stable framing over fixed IDs, hashes, counts and nullable PG facts only.
  const hash = createHash('sha256')
  for (const [id, row] of manifest) {
    hash.update([id, row.inputHash, row.accepted, row.sqlstate, row.outputLength, row.outputHash,
      Object.hasOwn(row, 'equal') ? String(row.equal) : '-'].join('|') + '\n')
  }
  manifestDigest = hash.digest('hex')
  stage = 'MANIFEST'
  check(manifestDigest === baselineDigest)
  if (saveManifest) {
    check(semantic && !connectionFailed)
    saveManifest(manifest)
  }
  manifest.clear()
}

function onConnectionError() {
  connectionFailed = true
}

async function runWorker() {
  stage = 'ENV'
  check(process.pid === 1 && process.platform === 'linux' && process.arch === 'x64' && process.version === 'v22.23.5')
  const [token, password, system, oid] = readFileSync(0, 'utf8').split('\n')
  check(/^[a-f0-9]{48}$/.test(token) && /^[a-f0-9]{64}$/.test(password) && /^\d+$/.test(system) && /^\d+$/.test(oid))
  const database = 'a6_j_' + token.slice(0, 16)
  const client = new pg.Client({
    host: '127.0.0.1', port: 5432, user: login, password, database, ssl: false,
    options: '-c search_path=pg_catalog -c statement_timeout=20000', client_encoding: 'UTF8',
    connectionTimeoutMillis: 5000,
  })
  client.on('error', onConnectionError)
  try {
    stage = 'IDENTITY'
    await client.connect()
    await verifySession(client, database, system, oid, token)
    await exercise(client)
    stage = 'POSTFLIGHT'
    await verifySession(client, database, system, oid, token)
  } finally {
    await client.end()
  }
  check(!connectionFailed)
}

const dbLabel = 'yiling.b32.disposable=' + marker
const workerLabel = 'yiling.b32.jclient=' + marker
const owned = label => docker(['container', 'ls', '-aq', '--no-trunc', '--filter', 'label=' + label])
const fullId = id => /^[a-f0-9]{64}$/.test(id)

function cleanup() {
  if (worker) return
  for (const label of [workerLabel, dbLabel]) {
    const id = owned(label)
    if (id) {
      check(fullId(id))
      destroyContainer(id)
    }
    check(!owned(label))
  }
}

async function runDisposable() {
  stage = 'CREATE'
  const password = randomBytes(32).toString('hex')
  const database = 'a6_j_' + marker.slice(0, 16)
  const id = docker(['run', '--pull', 'never', '--rm', '--log-driver', 'none', '-d', '--label', dbLabel,
    '--tmpfs', dataDir, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_DB',
    '-e', 'POSTGRES_INITDB_ARGS', imageTag, '-c', 'max_stack_depth=2MB', '-c', 'b3_2.j_marker=' + marker,
    '-c', 'log_statement=none', '-c', 'log_min_error_statement=panic', '-c', 'log_error_verbosity=terse'],
  undefined, { POSTGRES_PASSWORD: password, POSTGRES_DB: database, POSTGRES_INITDB_ARGS: '--encoding=UTF8 --locale=C' })
  check(fullId(id) && owned(dbLabel) === id)
  if (fault) await injectFault()
  stage = 'PREFLIGHT'
  await waitForPostgres(id)
  const local = ['exec', '-i', '--user', 'postgres', id, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database]
  const baseline = docker(local, 'SELECT system_identifier, oid FROM pg_catalog.pg_control_system(), pg_catalog.pg_database WHERE datname = current_database()')
  const [systemIdentifier, oid] = baseline.split('|')
  const binding = /^127\.0\.0\.1:(\d+)$/.exec(docker(['port', id, '5432/tcp']))
  check(binding && /^\d+$/.test(systemIdentifier) && /^\d+$/.test(oid))
  const target = { host: '127.0.0.1', port: parseInt(binding[1], 10), marker, systemIdentifier }
  const proof = { [containerKey]: id, [startKey]: docker(['inspect', '--format', '{{.State.StartedAt}}', id]) }
  verifyContainer(proof, target)
  check(consumeContainer(id, systemIdentifier) === 'owned')
  docker(local, `\\getenv probe_password POSTGRES_PASSWORD
CREATE ROLE b3_2_migrator LOGIN PASSWORD :'probe_password';
GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO b3_2_migrator;
`)
  verifyContainer(proof, target)
  stage = 'WORKER'
  const scripts = fileURLToPath(new URL('.', import.meta.url))
  const modules = fileURLToPath(new URL('../../node_modules', import.meta.url))
  const report = docker(['run', '--pull', 'never', '--rm', '-i', '--label', workerLabel, '--read-only', '--log-driver', 'none',
    '--network', 'container:' + id, '--workdir', '/work',
    '--mount', 'type=bind,src=' + scripts + ',dst=/work/scripts,readonly',
    '--mount', 'type=bind,src=' + modules + ',dst=/work/node_modules,readonly',
    nodeImage, 'node', 'scripts/test-a6-jsonb-golden.mjs', '--j-worker', ...(phase === 'CALIBRATION' ? ['--calibrate'] : [])],
  [marker, password, systemIdentifier, oid].join('\n'))
  if (!/^PASS [a-f0-9]{64}$/.test(report)) {
    if (report === 'E_CONNECTION') connectionFailed = true
    if (['ENV', 'IDENTITY', 'POSTFLIGHT', 'LIMITS', 'MANIFEST', ...pairs.map(v => v[0]),
      ...accepted.map(v => v[0]), ...rejects.map(v => v[0])].includes(report)) stage = report
    throw new Error('E_GOLDEN')
  }
  check(report === 'PASS ' + baselineDigest)
  manifestDigest = baselineDigest
  verifyContainer(proof, target)
}

function fatal() {
  try { cleanup() } catch { stage = 'CLEANUP' }
  if (fault && stage === 'FAULT') console.error('A6 J CLEAN')
  console.error('A6 J FAIL', phase, stage, connectionFailed ? 'E_CONNECTION' : 'E_GOLDEN')
  process.exit(1)
}

// N-4: fail isolated children after acquiring a disposable, before any login.
const faults = ['--reject', '--uncaught', '--client-error']
const fault = faults.find(flag => process.argv.includes(flag))
async function injectFault() {
  stage = 'FAULT'
  const error = new Error('private-marker', { cause: 'private-cause' })
  error.detail = 'private-parameter'
  error.query = 'private-query'
  if (fault === '--client-error') {
    const client = new pg.Client()
    client.on('error', onConnectionError)
    client.emit('error', error)
    check(!connectionFailed)
  }
  if (fault === '--reject') void Promise.reject(error)
  else setImmediate(() => { throw error })
  await new Promise(resolve => setTimeout(resolve, 1000))
  stage = 'MISSED'
  throw new Error('E_TEST')
}

function redactionTest() {
  stage = 'REDACTION'
  for (const flag of faults) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), flag], {
      encoding: 'utf8', windowsHide: true,
    })
    const code = flag === '--client-error' ? 'E_CONNECTION' : 'E_GOLDEN'
    check(child.status === 1 && child.stdout === '' &&
      child.stderr.trim().replaceAll('\r\n', '\n') === 'A6 J CLEAN\nA6 J FAIL GOLDEN FAULT ' + code)
  }
  console.log('A6 J PASS REDACTION', faults.length, 'isolated failures')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

async function main() {
  process.on('uncaughtException', fatal)
  process.on('unhandledRejection', fatal)
  for (const name of Object.keys(process.env)) {
    if (/^(?:PG|YILING_B3_2_ISOLATED_|DATABASE_URL$|DIRECT_URL$)/iu.test(name)) delete process.env[name]
  }
  if (process.argv.includes('--test-redaction')) {
    redactionTest()
  } else if (worker) {
    try {
      await runWorker()
      console.log('PASS', manifestDigest)
    } catch {
      console.log(connectionFailed ? 'E_CONNECTION' : stage)
    }
  } else {
    try {
      await runDisposable()
    } catch {
      fatal()
    }
    stage = 'CLEANUP'
    cleanup()
    console.log('A6 J', phase, 'manifest SHA-256', manifestDigest)
    console.log('A6 J PASS', phase, pairs.length, 'pairs,', accepted.length, 'accepted boundaries,', rejects.length, 'rejections')
  }
}
