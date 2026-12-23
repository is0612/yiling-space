// Local M3 only. The worker has no CLI mode and receives ephemeral credentials on stdin.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { chargeFinalEvidence, evidenceMeter, exclusive, m4CreateEvidence, m4VerifyEvidence, m4VerifyReplay, pinM3Evidence, verifyReplay } from './b3-2-isolated/b5-evidence.mjs'
import { scenarios, plan } from './b3-2-isolated/b5-templates.mjs'
import { frozenFiles, auditLayers } from './b3-2-isolated/b5-source.mjs'
import { consumeContainer, dataDir, imageTag } from './b3-2-isolated/disposable.mjs'

const nodeImage = 'node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
const policyImage = 'alpine@sha256:be2656061b536c1883c4034790e21d0a09c5aaaf51968b89368a3c0371ea2c9a'
const runner = 'scripts/test-b32-5b4-docker.mjs'
const observer = 'scripts/b3-2-isolated/b5-observer.mjs'
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const nonce = () => randomBytes(16).toString('hex')
const secret = () => randomBytes(32).toString('hex')
const clock = () => performance.now()
const codes = new Set(['E_ARG', 'E_ADMIT', 'E_ENV', 'E_ISOLATION', 'E_UNKNOWN', 'E_EVIDENCE', 'E_PROTOCOL',
  'E_TIMEOUT', 'E_ASSERT', 'E_CLEANUP', 'E_REDACT', 'E_VECTOR', 'E_INTERNAL'])
function check(ok, code = 'E_ASSERT') { if (!ok) throw new Error(code) }
function category(e) { return codes.has(e?.message) ? e.message : 'E_INTERNAL' }
export function argumentsOnly(args) { check(args.length === 1 && args[0] === '--milestone-3', 'E_ARG') }
export function m4ArgumentsOnly(args) { check(args.length === 0, 'E_ARG') }
const matrix = Object.freeze(scenarios.filter(name => !name.startsWith('probe')).flatMap((scenario, i) =>
  ['original', 'event'].map((build, j) => Object.freeze({ scenario, build, instance: String(i * 2 + j + 1).padStart(2, '0') }))))
function descriptor(instance) {
  const row = matrix.find(entry => entry.instance === instance)
  check(row, 'E_ADMIT')
  return row
}
export function m3RunnerControls() {
  argumentsOnly(['--milestone-3'])
  const reject = (fn, code) => {
    try { fn() } catch (e) { check(e.message === code, 'E_VECTOR'); return }
    throw new Error('E_VECTOR')
  }
  for (const args of [[], ['--milestone-2'], ['--full'], ['--milestone-3', '01'], ['--milestone-3', '--milestone-3']]) {
    reject(() => argumentsOnly(args), 'E_ARG')
  }
  for (const slot of ['00', '001', '37', 1, 'vectors']) reject(() => descriptor(slot), 'E_ADMIT')
  for (const kind of ['container', 'network']) {
    reject(() => batchCleanup('test', 0, (_bin, args) => ({ status: 0, stdout: args[0] === kind ? 'late' : '' })), 'E_CLEANUP')
  }
  reject(() => batchCleanup('test', 0, () => ({ status: 1, stdout: '' })), 'E_CLEANUP')
  const names = 'A B C1 C2 C3-rollback C3-release C4 C5 D-rollback D-no-rollback E-main E-alt E-positive-main E-positive-alt F1 F2 F-extra 5B-M'.split(' ')
  check(matrix.length === 36, 'E_VECTOR')
  const cycles = matrix.map(({ instance, scenario, build }, i) => {
    check(descriptor(String(i + 1).padStart(2, '0')).instance === instance && scenario === names[i >> 1] &&
      build === (i % 2 ? 'event' : 'original'), 'E_VECTOR')
    const { writers, verifier } = plan(scenario, build, 1)
    const commands = [...writers, verifier].flat()
    check(commands.every(c => c.scenario === scenario && c.build === build) &&
      commands.length === [145,131,132,144,144,132,131,143,132,119,281,281,118,118,137,120,121,124][i >> 1], 'E_VECTOR')
    return commands.length
  })
  return { instances: matrix.length, cycles, rejectedArguments: 5, rejectedSlots: 5, cleanupControls: 3 }
}
function batchCleanup(batch, end, run = command) {
  const result = {}
  for (const kind of ['container', 'network']) {
    const args = [kind, 'ls', ...(kind === 'container' ? ['--all'] : []), '--quiet', '--no-trunc', '--filter', `label=${batchLabel}=${batch}`]
    const listing = run('docker', args, end)
    check(listing.status === 0 && !listing.stderr?.length && !listing.stdout.toString().trim(), 'E_CLEANUP')
    result[kind] = 0
  }
  return result
}
const folder = dir => { mkdirSync(dir, { mode: 0o700 }); return dir }
function save(dir, name, data, claim, kind = 'regular') {
  const raw = Buffer.from(JSON.stringify(data))
  claim.meter.charge(raw.length, kind)
  const file = path.join(dir, name + '.json')
  exclusive(file, raw)
  pinM3Evidence(claim, path.relative(claim.dir, file).split(path.sep).join('/'), raw)
}
function environment() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(?:PATH|PATHEXT|SystemRoot|USERPROFILE|HOME|TEMP|TMP|APPDATA|LOCALAPPDATA|ProgramFiles)$/iu.test(k)))
}
function command(bin, args, end, input, extra = {}) {
  const timeout = Math.floor(end - clock())
  check(timeout > 0, 'E_TIMEOUT')
  const r = spawnSync(bin, args, { windowsHide: true, timeout, input, env: { ...environment(), ...extra }, maxBuffer: 8 << 20 })
  if (bin === 'docker' && !r.pid && r.error?.syscall === 'spawnSync docker' &&
    ['ENOENT', 'EACCES'].includes(r.error.code)) return r
  check(!r.error && clock() < end, 'E_TIMEOUT')
  return r
}
const sources = [runner, 'scripts/test-b3-2-migration-isolation.mjs', ...['b5-observer', 'b5-templates', 'b5-source',
  'b5-scenarios', 'b5-evidence', 'disposable', 'test-b0', 'paths', 'a6-jsonb-semantic', 'a6-jsonb-golden-templates',
  'a6-multiset', 'a6-snapshot-codec', 'a6-snapshot-adapter'].map(s => `scripts/b3-2-isolated/${s}.mjs`)]
export function measureInputs() {
  check(realpathSync(runner) === fileURLToPath(import.meta.url), 'E_ENV')
  const files = new Map(), scripts = {}, inputs = { nodeImage, imageTag, policyImage }
  for (const name of sources) {
    let b = readFileSync(name)
    if (name.endsWith('/b5-templates.mjs')) {
      const original = command('git', ['cat-file', 'blob', '5492e34b243b469a68d38e0772a030fdbb427f06'], clock() + 5000)
      check(original.status === 0 && hash(original.stdout) === 'ecff592ec5c9896852cc5524d963f508b8221caf9c147f556a79ad64aceb8f27' &&
        Buffer.from(b.toString().replaceAll('\r\n', '\n')).equals(original.stdout), 'E_ENV')
      b = original.stdout
    }
    scripts[name] = hash(b)
    files.set(name, b)
  }
  for (const [file, blob] of Object.entries({ ...frozenFiles, 'yarn.lock': 'fbf75f53bcfe99933b6aa1c41cafc72c98523313' })) {
    const r = command('git', ['cat-file', 'blob', blob], clock() + 5000)
    check(r.status === 0 && createHash('sha1').update('blob ' + r.stdout.length + '\0').update(r.stdout).digest('hex') === blob, 'E_ENV')
    check(Buffer.from(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).equals(r.stdout), 'E_ENV')
    files.set(file, r.stdout)
    inputs[file] = { blob, sha256: hash(r.stdout) }
  }
  const head = command('git', ['rev-parse', '--verify', 'HEAD'], clock() + 5000)
  const commit = head.stdout.toString().trim()
  check(head.status === 0 && /^[a-f0-9]{40}$/u.test(commit), 'E_ENV')
  const identity = { commit, scripts, frozen: inputs, source: hash(JSON.stringify(scripts)), inputs: hash(JSON.stringify(inputs)) }
  return { identity, files }
}

// CI compares reviewed Git blobs with the checkout's actual bytes. Only CRLF/LF
// normalization is permitted; every semantic byte still has its own digest.
export function measureM4Inputs() {
  check(realpathSync(runner) === fileURLToPath(import.meta.url), 'E_ENV')
  const files = new Map(), scripts = {}, inputs = { nodeImage, imageTag, policyImage }
  const blob = object => {
    const result = command('git', ['cat-file', 'blob', object], clock() + 5000)
    check(result.status === 0, 'E_ENV')
    return result.stdout
  }
  for (const name of sources) {
    const bytes = blob('HEAD:' + name)
    if (name.endsWith('/b5-templates.mjs')) {
      check(hash(bytes) === 'ecff592ec5c9896852cc5524d963f508b8221caf9c147f556a79ad64aceb8f27', 'E_ENV')
    }
    check(Buffer.from(readFileSync(name, 'utf8').replaceAll('\r\n', '\n')).equals(bytes), 'E_ENV')
    scripts[name] = hash(bytes); files.set(name, bytes)
  }
  for (const [file, blobHash] of Object.entries({ ...frozenFiles, 'yarn.lock': 'fbf75f53bcfe99933b6aa1c41cafc72c98523313' })) {
    const bytes = blob(blobHash)
    check(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') === blobHash, 'E_ENV')
    check(Buffer.from(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).equals(bytes), 'E_ENV')
    files.set(file, bytes); inputs[file] = { blob: blobHash, sha256: hash(bytes) }
  }
  const head = command('git', ['rev-parse', '--verify', 'HEAD'], clock() + 5000)
  const commit = head.stdout.toString().trim()
  check(head.status === 0 && /^[a-f0-9]{40}$/u.test(commit), 'E_ENV')
  const identity = { commit, scripts, frozen: inputs, source: hash(JSON.stringify(scripts)), inputs: hash(JSON.stringify(inputs)) }
  return { identity, files }
}

export function m4Context(env = process.env) {
  const workflow = 'is0612/yiling-space/.github/workflows/b32-5b4-main.yml@refs/heads/main'
  check((env.CI === 'true' || env.CI === '1') && env.GITHUB_ACTIONS === 'true' &&
    env.GITHUB_REPOSITORY === 'is0612/yiling-space' && env.GITHUB_EVENT_NAME === 'push' &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_JOB === 'n5-disposable-docker' &&
    env.GITHUB_WORKFLOW_REF === workflow && /^[a-f0-9]{40}$/u.test(env.GITHUB_SHA ?? '') &&
    /^[1-9]\d*$/u.test(env.GITHUB_RUN_ID ?? '') && /^[1-9]\d*$/u.test(env.GITHUB_RUN_ATTEMPT ?? ''), 'E_ADMIT')
  const approved = env.B5_M4_APPROVED_SHA
  check(typeof approved === 'string' && /^[a-f0-9]{40}$/u.test(approved) && approved === env.GITHUB_SHA, 'E_ADMIT')
  const batch = 'M4-' + hash(env.GITHUB_RUN_ID + '/' + env.GITHUB_RUN_ATTEMPT + '/' + env.GITHUB_SHA).slice(0, 32)
  check(env.B5_M4_BATCH === batch, 'E_ADMIT')
  return Object.freeze({ batch, sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT })
}

function checkSecrets(bytes, secrets) {
  check(!secrets.some(s => bytes.includes(s) || bytes.includes(Buffer.from(s).toString('base64'))) &&
    !/postgres(?:ql)?:\/\/|(?:password|authorization)\s*[:=]|SCRAM-SHA-256\$/iu.test(bytes), 'E_REDACT')
}
export function offlineControls() {
  const marker = 'B5_PRIVATE_SENTINEL'
  const rejects = (fn, expected) => {
    try { fn() } catch (e) { check(category(e) === expected, 'E_VECTOR'); return }
    throw new Error('E_VECTOR')
  }
  for (const channel of ['stdout', 'stderr', 'error', 'log', 'evidence']) {
    rejects(() => checkSecrets(JSON.stringify({ [channel]: marker }), [marker]), 'E_REDACT')
  }
  check(category(new Error(marker)) === 'E_INTERNAL', 'E_REDACT')
  const id = 'a'.repeat(64), label = 'unit', start = 'fixed'
  const info = { Id: id, Config: { Labels: { 'yiling.b5.m3': label } }, State: { StartedAt: start }, RestartCount: 0 }
  owned(info, id, label, start)
  rejects(() => owned(info, 'b'.repeat(64), label, start), 'E_CLEANUP')
  rejects(() => owned(info, id, 'other', start), 'E_CLEANUP')
  rejects(() => owned(info, id, label, 'other'), 'E_CLEANUP')
  for (const failure of ['id', 'label', 'inspect', 'timeout', 'missing']) {
    rejects(() => gone(failure === 'id' ? id : '', failure === 'label' ? label : '',
      failure !== 'inspect', failure !== 'timeout', failure !== 'missing'), 'E_CLEANUP')
  }
  return { B91: true, B92: true }
}
function gone(id, label, inspected, timely, removed) {
  check(id === '' && label === '' && inspected && timely && removed, 'E_CLEANUP')
}

function dockerControls() {
  const passed = []
  const ref = 'a'.repeat(64), media = 'test-batch', label = 'test-slot', resource = 'test-object'
  const success = { state: 'pending' }
  check(acceptCreateResult(success, { status: 0, stdout: Buffer.from(ref), stderr: Buffer.alloc(0) }) === ref &&
    success.state === 'created' && success.id === ref, 'E_VECTOR')
  for (const [id, response] of [
    ['not-spawned', { status: null, pid: 0, error: { syscall: 'spawnSync docker', code: 'ENOENT' } }],
    ['daemon-prefix-unknown', { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('Error response from daemon: rejected') }],
    ['cli-failure-unknown', { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('docker client failure') }],
    ['timeout-unknown', { status: null, stdout: Buffer.alloc(0), stderr: Buffer.from('timeout') }],
    ['invalid-output-unknown', { status: 0, stdout: Buffer.from('not-an-id'), stderr: Buffer.alloc(0) }],
  ]) {
    const intent = { state: 'pending' }
    try { acceptCreateResult(intent, response); check(false, 'E_VECTOR') } catch (error) {
      check(error.message === 'E_ISOLATION', 'E_VECTOR')
    }
    check(intent.state === (id === 'not-spawned' ? 'rejected' : 'pending'), 'E_VECTOR')
    passed.push('docker-create-' + id)
  }
  passed.push('docker-create-success')
  const cases = ['known', 'rejected', 'timeout-found', 'timeout-empty', 'delayed-found', 'ambiguous', 'inspect', 'remove', 'recheck', 'foreign']
  for (const type of ['container','network']) {
    for (const test of cases) {
      const now = Date.now(), created = new Date(now).toISOString()
      const state = ['known','inspect','remove','recheck','foreign'].includes(test) ? 'created'
        : test === 'rejected' ? 'rejected' : 'pending'
      const intent = { type, state, from: now, resource, name: 'test-net', image: 'test-image' }
      if (state === 'created') intent.id = ref
      let exists = !['timeout-empty','rejected'].includes(test)
      let deletes = 0, delayedAssetListings = 0, delayedBatchListings = 0
      const docker = args => {
        if (args[0] !== type) return ''
        if (args[1] === 'ls') {
          if (test === 'recheck' && deletes) throw new Error('E_CLEANUP')
          if (test === 'ambiguous') return ref + '\n' + 'b'.repeat(64)
          const filter = args[args.indexOf('--filter') + 1] ?? ''
          if (test === 'delayed-found' && filter === 'label=' + assetLabel + '=' + resource) {
            delayedAssetListings++
            return delayedAssetListings === 1 ? '' : ref
          }
          if (test === 'delayed-found' && filter === 'label=yiling.b5.m3=' + label) {
            delayedBatchListings++
            return delayedBatchListings === 1 ? '' : ref
          }
          return exists ? ref : ''
        }
        if (args[1] === 'inspect') {
          check(test !== 'inspect', 'E_CLEANUP')
          const labels = { [batchLabel]: test === 'foreign' ? 'different-batch' : media,
            [assetLabel]: resource, 'yiling.b5.m3': label }
          return JSON.stringify([{ Id: ref, Name: intent.name, Created: created, Driver: 'bridge', Containers: {},
            Labels: labels, Config: { Image: intent.image, Labels: labels }, State: {} }])
        }
        check(args[1] === 'rm' && args.at(-1) === ref, 'E_CLEANUP')
        deletes++
        check(test !== 'remove', 'E_CLEANUP')
        exists = false
        return ref
      }
      const result = reconcileResources({ intents: [intent], docker, label, batch: media })
      check(result.complete === ['known','rejected'].includes(test) &&
        deletes === (['known','timeout-found','remove','recheck'].includes(test) ? 1 : 0), 'E_VECTOR')
      if (test === 'timeout-found') check(!exists && !result.complete && result.results[0].removed, 'E_VECTOR')
      if (test === 'rejected') check(result.results[0].state === 'rejected' && result.results[0].absent, 'E_VECTOR')
      if (test === 'delayed-found') check(!result.complete && !deletes &&
        result.results[0].residual[0] === ref && delayedAssetListings === 2 && delayedBatchListings === 2, 'E_VECTOR')
      passed.push('docker-' + type + '-' + test)
    }
  }
  return passed
}

export async function m2DirectedControls() {
  const { m2ObserverControls, m2SocketControls } = await import('./b3-2-isolated/b5-observer.mjs')
  const { m2ScenarioControls, m2CatalogDigests } = await import('./b3-2-isolated/b5-scenarios.mjs')
  const { m2EvidenceControls } = await import('./b3-2-isolated/b5-evidence.mjs')
  const observerCases = [...m2ObserverControls(), ...await m2SocketControls()]
  const scenarioCases = m2ScenarioControls()
  const dockerCases = dockerControls()
  const archiveCases = m2EvidenceControls()
  const calls = []
  try {
    await admission({}, async () => { throw new Error('E_VECTOR') }, () => calls.push('claim'))
    calls.push('provision')
  } catch (e) { check(category(e) === 'E_VECTOR', 'E_VECTOR') }
  check(!calls.length, 'E_VECTOR')
  archiveCases.push('directed-before-claim')
  for (const mode of ['success','overflow','write-error','primary-overflow','primary-write']) {
    const meter = evidenceMeter(512, 512), writes = []
    meter.charge(13)
    const primary = mode.startsWith('primary')
    const evidence = { instance: '001', text: '测'.repeat(mode.includes('overflow') ? 200 : 1),
      failure: primary ? 'E_PROTOCOL' : undefined }
    let code
    try {
      finishEvidence(evidence, meter, [], bytes => {
        writes.push(bytes)
        if (mode.includes('write')) throw new Error('E_EVIDENCE')
      }, 512, 512)
    } catch (e) { code = category(e) }
    check(writes.length === 1 && code === (primary ? 'E_PROTOCOL' : mode === 'success' ? undefined : 'E_EVIDENCE'), 'E_VECTOR')
    const result = JSON.parse(writes[0]), size = Buffer.byteLength(writes[0])
    if (mode.includes('overflow')) check(!result.text && result.failure === code && meter.used.reserve === size &&
      result.retained.reserve === size && meter.used.regular === 13, 'E_VECTOR')
    else check(result.retained.finalFileBytes === size && meter.used.regular === size &&
      result.retained.regularAccountedBytes === size && result.retained.remainingRegularBytes === 512 - size &&
      meter.used.reserve === 0, 'E_VECTOR')
    archiveCases.push('final-' + mode)
  }
  return { observerCases, scenarioCases, dockerCases, archiveCases, projections: m2CatalogDigests }
}

async function admission(identity, controls, claimOnce) {
  const directed = await controls()
  return { directed, claim: claimOnce(identity.source, identity.inputs, identity) }
}

function finalize(primary, action) {
  try { action() } catch (error) {
    if (!primary) throw error
    throw Object.assign(new Error(primary), { secondary: category(error) })
  }
}

async function m2Worker() {
  const { m2Environment } = await import('./b3-2-isolated/b5-observer.mjs')
  const { evidenceLimits } = await import('./b3-2-isolated/b5-evidence.mjs')
  const provenance = await m2Environment()
  const dir = `/var/lib/yiling-space/5b4-private/evidence/${process.env.B5_BATCH}/M2/worker`
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const { instance, bootstrap, marker, systemIdentifier, remaining } = input
  check(['001', '002', '003', '004'].includes(instance) && /^[a-f0-9]{64}$/u.test(bootstrap) &&
    /^[1-9]\d{0,19}$/u.test(systemIdentifier) && /^yiling-b3-2-isolated:[a-f0-9]{32}$/u.test(marker) &&
    remaining > 0 && remaining <= 300000 && JSON.stringify(provenance) === JSON.stringify(input.environment), 'E_ADMIT')
  const started = -process.uptime() * 1000 + clock() - (300000 - remaining)
  const { testB0 } = await import('./b3-2-isolated/test-b0.mjs')
  const { executeInstance } = await import('./b3-2-isolated/b5-scenarios.mjs')
  const { default: pg } = await import('pg')
  const evidence = { instance, provenance, systemIdentifier, bootstrapSteps: [] }
  const retained = evidenceMeter(evidenceLimits.worker - evidenceLimits.reserve, evidenceLimits.reserve)
  const charge = value => retained.charge(Buffer.byteLength(JSON.stringify(value)))
  const passwords = [], secrets = [bootstrap]
  let stepId
  try {
    await testB0({ target: { host: '127.0.0.1', port: 5432, marker, systemIdentifier }, bootstrap,
      password() {
        const value = secret()
        secrets.push(value)
        if (stepId === 'B50') passwords.push(value)
        return value
      },
      async step(code, _identity, _expected, action, expectedState = '00000') {
        stepId = code
        check(clock() < started + 300000, 'E_TIMEOUT')
        let state = '00000'
        try {
          const result = await action()
          if (code === 'B08') evidence.databaseOid = result.databaseOid
        } catch (e) {
          check(e instanceof pg.DatabaseError && expectedState !== '00000' && e.code === expectedState, 'E_ADMIT')
          state = e.code
        }
        check(state === expectedState, 'E_ADMIT')
        evidence.bootstrapSteps.push({ code, state })
      } })
    check(passwords.length === 8 && new Set(passwords).size === 8 && Number.isInteger(evidence.databaseOid) && evidence.databaseOid > 0, 'E_ADMIT')
    await executeInstance({ instance, password: passwords[0], started, evidence, charge })
    evidence.complete = true
  } catch (e) {
    evidence.failure = evidence.connections?.some(x => x.failure?.unknown) ? 'E_UNKNOWN' : category(e)
    throw new Error(evidence.failure)
  } finally {
    finishEvidence(evidence, retained, secrets, bytes => exclusive(path.join(dir, 'instance.json'), bytes),
      evidenceLimits.worker - evidenceLimits.reserve, evidenceLimits.reserve, evidenceLimits.version)
  }
}

async function m3Worker() {
  const { m3Environment } = await import('./b3-2-isolated/b5-observer.mjs')
  const { m3EvidenceLimits: evidenceLimits } = await import('./b3-2-isolated/b5-evidence.mjs')
  const provenance = await m3Environment()
  check(/^M3-[a-f0-9]{32}$/u.test(process.env.B5_BATCH), 'E_ADMIT')
  const dir = `/var/lib/yiling-space/5b4-private/evidence/${process.env.B5_BATCH}/M3/worker`
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const { instance, bootstrap, marker, systemIdentifier, remaining } = input
  const row = descriptor(instance)
  check(/^[a-f0-9]{64}$/u.test(bootstrap) &&
    /^[1-9]\d{0,19}$/u.test(systemIdentifier) && /^yiling-b3-2-isolated:[a-f0-9]{32}$/u.test(marker) &&
    remaining > 0 && remaining <= 300000 && JSON.stringify(provenance) === JSON.stringify(input.environment), 'E_ADMIT')
  const started = -process.uptime() * 1000 + clock() - (300000 - remaining)
  const { testB0 } = await import('./b3-2-isolated/test-b0.mjs')
  const { executeM3Instance } = await import('./b3-2-isolated/b5-scenarios.mjs')
  const { default: pg } = await import('pg')
  const evidence = { ...row, provenance, systemIdentifier, bootstrapSteps: [] }
  const retained = evidenceMeter(evidenceLimits.worker - evidenceLimits.reserve, evidenceLimits.reserve)
  const charge = value => retained.charge(Buffer.byteLength(JSON.stringify(value)))
  const passwords = [], secrets = [bootstrap]
  let stepId
  try {
    await testB0({ target: { host: '127.0.0.1', port: 5432, marker, systemIdentifier }, bootstrap,
      password() {
        const value = secret()
        secrets.push(value)
        if (stepId === 'B50') passwords.push(value)
        return value
      },
      async step(code, _identity, _expected, action, expectedState = '00000') {
        stepId = code
        check(clock() < started + 300000, 'E_TIMEOUT')
        let state = '00000'
        try {
          const result = await action()
          if (code === 'B08') evidence.databaseOid = result.databaseOid
        } catch (e) {
          check(e instanceof pg.DatabaseError && expectedState !== '00000' && e.code === expectedState, 'E_ADMIT')
          state = e.code
        }
        check(state === expectedState, 'E_ADMIT')
        evidence.bootstrapSteps.push({ code, state })
      } })
    check(passwords.length === 8 && new Set(passwords).size === 8 && Number.isInteger(evidence.databaseOid) && evidence.databaseOid > 0, 'E_ADMIT')
    const password = { L: passwords[0], O: passwords[1], M: passwords[2] }
    await executeM3Instance({ ...row, password, started, evidence, charge })
    evidence.complete = true
  } catch (e) {
    evidence.failure = evidence.connections?.some(x => x.failure?.unknown) ? 'E_UNKNOWN' : category(e)
    throw new Error(evidence.failure)
  } finally {
    finishEvidence(evidence, retained, secrets, bytes => exclusive(path.join(dir, 'instance.json'), bytes),
      evidenceLimits.worker - evidenceLimits.reserve, evidenceLimits.reserve, evidenceLimits.version)
  }
}

async function worker() {
  if (/^M2-[a-f0-9]{32}$/u.test(process.env.B5_BATCH ?? '')) return m2Worker()
  if (/^M3-[a-f0-9]{32}$/u.test(process.env.B5_BATCH ?? '')) return m3Worker()
  throw new Error('E_ADMIT')
}

function finishEvidence(evidence, retained, secrets, write,
  regularLimit, reserveLimit, budgetVersion = 'control') {
  finalize(evidence.failure, () => {
    evidence.retained = {
      recordBytes: { ...retained.used }, finalFileBytes: 0,
      regularAccountedBytes: retained.used.regular,
      remainingRegularBytes: regularLimit - retained.used.regular,
      regularLimit, reserveLimit, budgetVersion,
    }
    let bytes = '', size = 0, fits = true, stable = false
    // The accounting fields are part of the file, so converge the serialized
    // byte count before writing. Four passes are ample for the decimal widths.
    for (let attempt = 0; attempt < 4; attempt++) {
      bytes = JSON.stringify(evidence)
      size = Buffer.byteLength(bytes)
      if (size > regularLimit || retained.used.regular > regularLimit) {
        fits = false
        break
      }
      const accounted = Math.max(size, retained.used.regular)
      evidence.retained.finalFileBytes = size
      evidence.retained.regularAccountedBytes = accounted
      evidence.retained.remainingRegularBytes = regularLimit - accounted
      const next = JSON.stringify(evidence)
      if (Buffer.byteLength(next) === size) {
        bytes = next
        stable = true
        break
      }
    }
    if (fits && stable && Buffer.byteLength(bytes) <= regularLimit) {
      checkSecrets(bytes, secrets)
      chargeFinalEvidence(retained, size, regularLimit)
      write(bytes)
    } else {
      const summary = { instance: evidence.instance, failure: evidence.failure ?? 'E_EVIDENCE',
        evidenceError: 'E_EVIDENCE', retained: { ...retained.used }, attemptedBytes: size,
         regularLimit, reserveLimit, budgetVersion }
      let failure = JSON.stringify(summary)
      for (let i = 0; i < 4; i++) {
        summary.retained.reserve = retained.used.reserve + Buffer.byteLength(failure)
        failure = JSON.stringify(summary)
      }
      check(summary.retained.reserve === retained.used.reserve + Buffer.byteLength(failure), 'E_EVIDENCE')
      retained.charge(Buffer.byteLength(failure), 'reserve')
      write(failure)
      throw new Error('E_EVIDENCE')
    }
  })
}

// Dedicated peer and policy helper only. Neither shares a filesystem with the database.
const peerScript = [
  "const net=require('net'),udp=require('dgram'),counts=[0,0,0,0]",
  "let listeners=0;function ready(){if(++listeners===4)net.createServer(s=>s.end(JSON.stringify(counts))).listen(16432,'127.0.0.1')}",
  "for(const host of ['0.0.0.0','::']){const i=host==='::'?2:0",
  "net.createServer(s=>{counts[i]++;s.end('ok')}).listen({host,port:15432,ipv6Only:i===2},ready)",
  "const d=udp.createSocket(i===2?{type:'udp6',ipv6Only:true}:'udp4');d.on('message',(b,r)=>{counts[i+1]++;b[2]=129;b[3]=131;d.send(b,r.port,r.address)});d.bind(53,host,ready)}",
  'setTimeout(()=>process.exit(1),480000)',
].join('\n')
const probeScript = [
  "const net=require('net'),udp=require('dgram');setTimeout(()=>process.exit(2),4000).unref()",
  "function tcp(host,port){return new Promise(resolve=>{let b='';net.connect(port,host).on('data',v=>b+=v).once('end',()=>resolve(b)).once('error',e=>resolve(e.code))})}",
  "function dns(host){return new Promise(resolve=>{const d=udp.createSocket(net.isIP(host)===6?'udp6':'udp4');function done(v){d.close();resolve(v)}d.once('error',e=>done(e.code));d.once('message',b=>done(b[3]===131?'ok':'bad'));d.send(Buffer.from('12340100000100000000000001610000010001','hex'),53,host,e=>{if(e)done(e.code)})})}",
  "const [v4,v6,mode]=process.argv.slice(1);const tasks=mode==='count'?[tcp('127.0.0.1',16432)]:[tcp(v4,15432),dns(v4),tcp(v6,15432),dns(v6)]",
  "if(mode==='blocked')tasks.push(tcp('127.0.0.11',53),dns('127.0.0.11'));Promise.all(tasks).then(v=>console.log(JSON.stringify(v)))",
].join('\n')

export function owned(info, id, label, start) {
  check(/^[0-9a-f]{64}$/u.test(id) && info.Id === id && info.Config.Labels['yiling.b5.m3'] === label &&
    (!start || info.State.StartedAt === start) && !info.RestartCount, 'E_CLEANUP')
}

const batchLabel = 'yiling.b5.batch'
const assetLabel = 'yiling.b5.resource'
const idPattern = /^[a-f0-9]{64}$/u
let runtimeUser = '1000:1000'
export function setM4RuntimeUser(uid, gid) {
  check(Number.isInteger(uid) && uid > 0 && Number.isInteger(gid) && gid >= 0, 'E_ADMIT')
  runtimeUser = `${uid}:${gid}`
  return runtimeUser
}
export function m4RuntimeUser() { return runtimeUser }

function acceptCreateResult(intent, response) {
  if (response.status !== 0) {
    // CLI diagnostics cannot prove daemon convergence. Only a failed spawn proves no request.
    if (!response.pid && response.status === null && response.error?.syscall === 'spawnSync docker' &&
      ['ENOENT','EACCES'].includes(response.error.code)) {
      intent.state = 'rejected'
    }
    check(false, 'E_ISOLATION')
  }
  const id = response.stdout.toString().trim()
  check(idPattern.test(id), 'E_ISOLATION')
  intent.state = 'created'
  intent.id = id
  return id
}

// Enumerate by both labels even if the create CLI never delivered an ID.
function reconcileResources({ intents, docker, label, batch }) {
  const listed = (kind, key, value) => {
    const text = docker([kind === 'network' ? 'network' : 'container', 'ls', ...(kind === 'network' ? ['-q'] : ['-aq']),
      '--no-trunc', '--filter', 'label=' + key + '=' + value])
    const ids = text ? text.split(/\r?\n/u) : []
    check(ids.every(id => idPattern.test(id)) && new Set(ids).size === ids.length, 'E_CLEANUP')
    return ids
  }
  let complete = true
  const results = []
  for (const kind of ['container', 'network']) {
    const registered = intents.filter(intent => intent.type === kind)
    let candidates
    try {
      candidates = listed(kind, 'yiling.b5.m3', label)
    } catch {
      complete = false
      candidates = []
    }
    const recognized = new Set()
    for (const intent of [...registered].reverse()) {
      const result = { resource: intent.resource, state: intent.state, candidates: [] }
      results.push(result)
      let ids = []
      try {
        ids = listed(kind, assetLabel, intent.resource)
        check(ids.length <= 1 && (!intent.id || !ids.length || ids[0] === intent.id), 'E_CLEANUP')
      } catch {
        complete = false
        result.failure = 'E_CLEANUP'
        continue
      }
      if (intent.state !== 'created' && intent.state !== 'rejected') complete = false
      if (intent.state === 'rejected' && (ids.length || intent.id)) {
        complete = false
        result.failure = 'E_CLEANUP'
        continue
      }
      const found = ids[0] ?? (intent.id && candidates.includes(intent.id) ? intent.id : undefined)
      if (found) {
        recognized.add(found)
        result.candidates.push(found)
        try {
          const [x] = JSON.parse(docker([kind, 'inspect', found]))
          const labels = kind === 'network' ? x.Labels : x.Config.Labels
          const created = Date.parse(x.Created)
          check(x.Id === found && labels[assetLabel] === intent.resource && labels[batchLabel] === batch &&
            labels['yiling.b5.m3'] === label && created >= intent.from - 2000 && created <= Date.now() + 2000, 'E_CLEANUP')
          if (kind === 'network') {
            check(x.Name === intent.name && x.Driver === 'bridge' && !Object.keys(x.Containers).length, 'E_CLEANUP')
          } else {
            check(x.Config.Image === intent.image &&
              (!intent.started || x.State.StartedAt === intent.started), 'E_CLEANUP')
          }
          result.owned = true
          docker(kind === 'network' ? ['network', 'rm', found] : ['container', 'rm', '-f', found])
          result.removed = true
        } catch {
          complete = false
          result.failure = 'E_CLEANUP'
        }
      }
      try {
        result.residual = listed(kind, assetLabel, intent.resource)
        if (found) {
          const byId = docker([kind, 'ls', ...(kind === 'network' ? ['-q'] : ['-aq']), '--no-trunc', '--filter', 'id=' + found])
          result.absent = !byId && !result.residual.length
        } else result.absent = !result.residual.length
        if (!result.absent) complete = false
      } catch {
        complete = false
        result.failure = 'E_CLEANUP'
      }
    }
    try {
      if (candidates.some(id => !recognized.has(id)) || listed(kind, 'yiling.b5.m3', label).length) complete = false
    } catch { complete = false }
  }
  return { complete, results }
}

async function isolated(claim, slot, deadline, task) {
  const dir = folder(path.join(claim.dir, slot)), label = nonce(), tag = 'yiling.b5.m3=' + label
  const fixedBatch = batchLabel + '=' + claim.batch
  const assets = [], intents = [], lifecycle = { slot, label, assets, intents, deadline, started: clock() }
  function makeIntent(type, props) {
    const intent = { type, resource: nonce(), from: Date.now(), state: 'pending', ...props }
    intents.push(intent)
    save(dir, 'intent-' + intents.length, { ...intent, batch: claim.batch, slot, label }, claim)
    return intent
  }
  function created(intent, args, env) {
    // Spawn/CLI timeout or any ambiguous response leaves the intent pending.
    return acceptCreateResult(intent, invoke(args, undefined, env))
  }
  let network, cleaning = false
  function invoke(args, input, env, timeout = 10000) {
    return command('docker', args, Math.min(deadline - (cleaning ? 0 : 15000), clock() + timeout), input, env)
  }
  function docker(args, input, env) {
    const r = invoke(args, input, env)
    check(r.status === 0, cleaning ? 'E_CLEANUP' : 'E_ISOLATION')
    return r.stdout.toString().trim()
  }
  const inspect = id => JSON.parse(docker(['inspect', id]))[0]
  function create(kind, image, options, cmd, env) {
    const pg = kind === 'pg', policy = kind === 'policy'
    const intent = makeIntent('container', { kind, image })
    const args = ['create', '--pull=never', '--label', tag, '--label', fixedBatch, '--label', assetLabel + '=' + intent.resource, '--log-driver=none', '--security-opt=no-new-privileges',
      '--cpus=2', '--memory=1g', '--memory-swap=1g', '--pids-limit=80', '--shm-size=64m',
      ...pg ? [] : ['--read-only', '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m', '--cap-drop=ALL',
        ...policy ? ['--cap-add=NET_ADMIN'] : ['--user=' + runtimeUser]], ...options, image, ...cmd]
    const id = created(intent, args, env), asset = { kind, id, image, args, resource: intent.resource }
    assets.push(asset)
    const info = inspect(id), h = info.HostConfig
    owned(info, id, label)
    const expected = JSON.parse(docker(['image', 'inspect', image]))[0]
    check(expected.Os === 'linux' && expected.Architecture === 'amd64' && expected.Id === info.Image &&
      expected.RepoDigests.some(x => x.endsWith('@' + image.split('@')[1])) && !h.Privileged &&
      h.NanoCpus === 2e9 && h.Memory === 1073741824 && h.PidsLimit === 80 && h.LogConfig.Type === 'none' &&
      h.NetworkMode === options[options.indexOf('--network') + 1] && !Object.keys(h.PortBindings ?? {}).length &&
      (pg || (h.ReadonlyRootfs && h.CapDrop.includes('ALL') && (policy || (info.Config.User === runtimeUser && !h.CapAdd?.length)))), 'E_ISOLATION')
    asset.imageId = info.Image
    asset.mounts = info.Mounts.map(m => [m.Destination, m.RW])
    check(info.Mounts.every(m => m.Type === 'tmpfs' || (m.Type === 'bind' && !m.Destination.includes('docker.sock') &&
      (!m.RW || m.Destination.endsWith('/worker')))), 'E_ISOLATION')
    return asset
  }
  function started(asset) {
    const x = inspect(asset.id)
    owned(x, asset.id, label)
    asset.start = x.State.StartedAt
    intents.find(i => i.resource === asset.resource).started = asset.start
    check(asset.start && !asset.start.startsWith('0001-'), 'E_ISOLATION')
    return x
  }
  function start(asset) {
    check(docker(['start', asset.id]) === asset.id)
    const x = started(asset)
    check(x.State.Running, 'E_ISOLATION')
    return x
  }
  function attach(asset, input, timeout) {
    const r = invoke(['start', '-ai', asset.id], input, undefined, timeout)
    const x = started(asset)
    asset.exit = x.State.ExitCode
    asset.finished = x.State.FinishedAt
    check(!x.State.OOMKilled && x.State.Status === 'exited' && r.status === asset.exit, 'E_TIMEOUT')
    return { exit: asset.exit, output: r.stdout.toString().trim(), error: r.stderr.toString().trim() }
  }
  function makeNetwork() {
    const intent = makeIntent('network', { name: 'm3-' + label })
    network = created(intent, ['network', 'create', '--ipv6', '--label', tag, '--label', fixedBatch,
      '--label', assetLabel + '=' + intent.resource, intent.name])
    lifecycle.network = network
    check(/^[a-f0-9]{64}$/u.test(network), 'E_ISOLATION')
    return network
  }
  try {
    await task({ dir, label, lifecycle, docker, invoke, create, start, attach, inspect, makeNetwork })
  } catch (e) {
    lifecycle.failure = category(e)
    throw e
  } finally {
    cleaning = true
    try {
      lifecycle.cleanup = reconcileResources({ intents, docker, label, batch: claim.batch })
      for (const asset of assets) {
        const result = lifecycle.cleanup.results.find(r => r.resource === asset.resource)
        asset.removed = !!result?.removed
        asset.absent = !!result?.absent
      }
      lifecycle.cleaned = lifecycle.cleanup.complete && clock() < deadline
      check(lifecycle.cleaned, 'E_CLEANUP')
    } catch (error) {
      lifecycle.cleanupError = 'E_CLEANUP'
      if (!lifecycle.failure) throw error
    } finally {
      lifecycle.finished = clock()
      const primary = lifecycle.failure ?? lifecycle.cleanupError
      finalize(primary, () => save(dir, 'lifecycle', lifecycle, claim, primary ? 'reserve' : 'regular'))
    }
  }
}

function nodeTask(ctx, claim, network, vectors, suite = 'M3') {
  const stage = vectors ? 'M1' : suite
  const batch = stage + claim.batch.slice(2)
  const workerDir = folder(path.join(ctx.dir, 'worker'))
  const source = path.join(claim.dir, 'source')
  const mounts = [[path.join(source, 'scripts', 'b3-2-isolated'), '/app/scripts/b3-2-isolated'],
    [path.resolve('node_modules'), '/app/node_modules'], [path.join(source, 'yarn.lock'), '/app/yarn.lock']]
  if (!vectors) for (const name of [runner, 'docs', 'prisma']) mounts.push([path.join(source, name), '/app/' + name])
  const target = `/var/lib/yiling-space/5b4-private/evidence/${batch}/${stage}/worker`
  const options = ['--network', network, '-i', '-w', '/app', '-e', 'B5_BATCH=' + batch, '-e', 'B5_IMAGE=' + nodeImage,
    ...mounts.flatMap(([src, dst]) => ['--mount', `type=bind,src=${src},dst=${dst},readonly`]),
    '--mount', `type=bind,src=${workerDir},dst=${target}`, '--entrypoint=node']
  const asset = ctx.create(vectors ? 'vectors' : 'worker', nodeImage, options, vectors ? [observer, '--vectors'] : [runner])
  check(asset.mounts.length === mounts.length + 1 && asset.mounts.every(([dst, rw]) => rw ? dst === target : mounts.some(m => m[1] === dst)), 'E_ISOLATION')
  return { asset, workerDir }
}

function replay(ctx, claim, identity) {
  const { asset, workerDir } = nodeTask(ctx, claim, 'none', true)
  const result = ctx.attach(asset, '', 120000)
  check(result.exit === 0 && !result.error && result.output === [
    'B5 protocol executed 544 accepted 88 rejected 456', 'B5 encoding executed 65 accepted 31 rejected 34',
  ].join('\n'), 'E_VECTOR')
  verifyReplay(workerDir, claim.m1, identity.scripts[observer], (id, raw) => pinM3Evidence(claim, `vectors/worker/${id}/record.json`, raw))
}

function m4Replay(ctx, claim, identity) {
  const { asset, workerDir } = nodeTask(ctx, claim, 'none', true)
  const result = ctx.attach(asset, '', 120000)
  check(result.exit === 0 && !result.error && result.output === [
    'B5 protocol executed 544 accepted 88 rejected 456', 'B5 encoding executed 65 accepted 31 rejected 34',
  ].join('\n'), 'E_VECTOR')
  const baseline = m4VerifyReplay(workerDir, identity, (id, raw) =>
    pinM3Evidence(claim, `vectors/worker/${id}/record.json`, raw))
  claim.m1 = baseline
}

function networkProof(ctx, pg, peer, addresses) {
  const { create, start, docker } = ctx
  const shared = 'container:' + pg.id
  const agent = create('control', nodeImage, ['--network', shared, '--entrypoint=node'], ['-e', 'setTimeout(()=>{},480000)'])
  start(agent)
  const policy = create('policy', policyImage, ['--network', shared, '--entrypoint=/bin/sleep'], ['480'])
  start(policy)
  const probe = (id, mode) => JSON.parse(docker(['exec', id, 'node', '-e', probeScript, ...addresses, mode]))
  const count = () => JSON.parse(probe(peer.id, 'count')[0])
  const proof = ctx.lifecycle.x3 = { baseline: count(), direct: probe(agent.id, 'positive') }
  proof.before = count()
  check(JSON.stringify(proof.baseline) === '[0,0,0,0]' && proof.direct.length === 4 && proof.direct.every(s => s === 'ok') &&
    JSON.stringify(proof.before) === '[1,1,1,1]', 'E_ISOLATION')
  proof.rules = docker(['exec', policy.id, 'sh', '-ec', [
    'ip route add prohibit default table 201', 'ip -6 route add prohibit default table 201',
    'ip rule add pref 101 lookup 201', 'ip -6 rule add pref 101 lookup 201',
    'ip route add prohibit 127.0.0.11/32 table local', 'ip rule', 'ip -6 rule',
    'ip route show table all', 'ip -6 route show table all',
  ].join('\n')])
  check((proof.rules.match(/prohibit default/gu) ?? []).length >= 2 && proof.rules.includes('prohibit 127.0.0.11'), 'E_ISOLATION')
  proof.denied = probe(agent.id, 'blocked')
  proof.after = count()
  check(proof.denied.length === 6 && proof.denied.every(s => s === 'EACCES') &&
    JSON.stringify(proof.after) === JSON.stringify(proof.before), 'E_ISOLATION')
  check(docker(['exec', agent.id, 'node', '-e',
    "require('net').connect(5432,'127.0.0.1',function(){this.destroy();console.log('ok')})"]) === 'ok', 'E_ISOLATION')
  proof.loopback = true
}

async function startPeer(ctx) {
  const { makeNetwork, start, create, lifecycle, inspect, invoke } = ctx
  lifecycle.phase = 'peer-create'
  const network = makeNetwork()
  const peer = create('peer', nodeImage, ['--network', network, '--entrypoint=node'], ['-e', peerScript])
  lifecycle.phase = 'peer-start'
  const link = Object.values(start(peer).NetworkSettings.Networks).find(n => n.NetworkID === network)
  check(link?.IPAddress && link.GlobalIPv6Address, 'E_ISOLATION')
  const addresses = [link.IPAddress, link.GlobalIPv6Address]
  lifecycle.phase = 'peer-ready'
  const end = clock() + 5000
  for (;;) {
    const x = inspect(peer.id)
    owned(x, peer.id, ctx.label, peer.start)
    check(x.State.Running && clock() < end, 'E_ISOLATION')
    const r = invoke(['exec', peer.id, 'node', '-e', probeScript, ...addresses, 'count'], undefined, undefined, end - clock())
    check(r.status === 0 && !r.stderr.length, 'E_ISOLATION')
    const [result] = JSON.parse(r.stdout)
    if (result === '[0,0,0,0]') break
    check(result === 'ECONNREFUSED', 'E_ISOLATION')
    await wait(100)
  }
  lifecycle.peerReady = true
  return { peer, network, addresses }
}

async function provision(ctx, claim, slot, seen, suite = 'M3') {
  const { start, create, docker, invoke, lifecycle, inspect } = ctx
  const instance = suite === 'M2' ? slot.slice(3) : slot
  const row = suite === 'M2' ? null : descriptor(instance)
  const scenario = row?.scenario, build = row?.build
  Object.assign(lifecycle, suite === 'M2' ? { suite, instance } : { suite, instance, scenario, build })
  const { peer, network, addresses } = await startPeer(ctx)
  lifecycle.phase = 'pg-create'
  const marker = 'yiling-b3-2-isolated:' + nonce(), bootstrap = secret()
  const pg = create('pg', imageTag, ['--network', network, '--label', 'yiling.b32.disposable=' + marker,
    '--tmpfs', dataDir + ':rw,size=256m', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_INITDB_ARGS'],
  ['-c', 'listen_addresses=127.0.0.1', '-c', 'log_statement=none', '-c', 'log_min_error_statement=panic',
    '-c', 'log_error_verbosity=terse', '-c', 'max_stack_depth=2MB', '-c', 'statement_timeout=20000', '-c', 'b3_2.m1_marker=' + marker],
  { POSTGRES_PASSWORD: bootstrap, POSTGRES_INITDB_ARGS: '--auth-host=scram-sha-256 --auth-local=trust --encoding=UTF8 --locale=C' })
  const started = start(pg)
  check(started.Config.Labels['yiling.b32.disposable'] === marker && started.HostConfig.Tmpfs[dataDir] === 'rw,size=256m' &&
    !Object.keys(started.HostConfig.PortBindings ?? {}).length && pg.mounts.every(([dst]) => dst === dataDir), 'E_ISOLATION')
  const end = clock() + 30000
  while (invoke(['exec', pg.id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status !== 0) {
    check(clock() < end, 'E_TIMEOUT')
    await wait(300)
  }
  const query = sql => docker(['exec', '-i', '--user', 'postgres', pg.id, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres'], sql)
  const identity = query(`SELECT system_identifier, current_setting('b3_2.m1_marker'),current_setting('server_version_num'),
    current_setting('server_encoding'),current_setting('data_directory'),datcollate,datctype,
    (SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres') FROM pg_control_system(),pg_database WHERE datname='postgres'`)
  const [systemIdentifier] = identity.split('|')
  check(/^[1-9]\d{0,19}$/u.test(systemIdentifier) && identity === [systemIdentifier, marker, '160015', 'UTF8', dataDir, 'C', 'C', '0'].join('|'), 'E_ADMIT')
  check(docker(['exec', '--user', 'postgres', pg.id, 'sh', '-ec',
    'test ! -L "$PGDATA/pg_wal" && test -z "$(ls -A "$PGDATA/pg_tblspc")" && stat -f -c %T "$PGDATA"']) === 'tmpfs', 'E_ISOLATION')
  check(!seen.has(systemIdentifier) && consumeContainer(pg.id, systemIdentifier, docker) === 'owned', 'E_ADMIT')
  seen.add(systemIdentifier)
  lifecycle.systemIdentifier = systemIdentifier
  lifecycle.phase = 'network-proof'
  networkProof(ctx, pg, peer, addresses)
  lifecycle.phase = 'worker'
  const { asset, workerDir } = nodeTask(ctx, claim, 'container:' + pg.id, false, suite)
  const remaining = Math.floor(lifecycle.started + 300000 - clock())
  check(remaining > 0, 'E_TIMEOUT')
  lifecycle.workerStarted = clock()
  const result = ctx.attach(asset, JSON.stringify({ marker, bootstrap, systemIdentifier, instance, remaining,
    environment: claim.m1.environment }), claim.x4.attachMs)
  lifecycle.workerFinished = clock()
  if (result.exit !== 0) {
    const match = /^B5 (E_[A-Z]+)$/u.exec(result.error)
    throw new Error(match && codes.has(match[1]) ? match[1] : 'E_INTERNAL')
  }
  check(!result.error && !result.output, 'E_REDACT')
  const bytes = readFileSync(path.join(workerDir, 'instance.json'))
  checkSecrets(bytes, [bootstrap])
  const report = JSON.parse(bytes)
  check(report.complete === true && !report.failure &&
    report.instance === instance && report.systemIdentifier === systemIdentifier && report.connections.length > 0 &&
    JSON.stringify(report.provenance) === JSON.stringify(claim.m1.environment) &&
    report.connections.every(e => e.released && !e.failure), 'E_EVIDENCE')
  if (suite === 'M2') {
    const { validateM2Ledger } = await import('./b3-2-isolated/b5-observer.mjs')
    validateM2Ledger(report.connections)
  } else {
    check(report.scenario === scenario && report.build === build, 'E_EVIDENCE')
    const { validateM3Ledger } = await import('./b3-2-isolated/b5-observer.mjs')
    validateM3Ledger(report.connections)
  }
  pinM3Evidence(claim, `${slot}/worker/instance.json`, bytes)
  owned(inspect(pg.id), pg.id, ctx.label, pg.start)
  const final = query(`SELECT oid, shobj_description(oid,'pg_database'),
    (SELECT count(*) FROM pg_stat_activity WHERE datname='yiling_b3_2_foundation' AND backend_type='client backend')
    FROM pg_database WHERE datname='yiling_b3_2_foundation'`)
  check(final === [report.databaseOid, marker, '0'].join('|'), 'E_CLEANUP')
  lifecycle.databaseOid = report.databaseOid
  lifecycle.sessionsRemaining = 0
}

export async function m3DirectedControls() {
  const { m3ObserverControls, m3SocketControls } = await import('./b3-2-isolated/b5-observer.mjs')
  const { m3ScenarioControls } = await import('./b3-2-isolated/b5-scenarios.mjs')
  const { m3EvidenceControls } = await import('./b3-2-isolated/b5-evidence.mjs')
  const { auditM3Sources } = await import('./b3-2-isolated/b5-source.mjs')
  const runnerCases = m3RunnerControls()
  const inherited = await m2DirectedControls()
  const layers = auditM3Sources()
  const observerCases = [...m3ObserverControls(), ...await m3SocketControls()]
  const scenarioCases = await m3ScenarioControls(), archiveCases = m3EvidenceControls()
  check(layers.instances === 36 && layers.controls > 0 && [observerCases, scenarioCases, archiveCases].every(list =>
    Array.isArray(list) && list.length && list.every(id => typeof id === 'string' && id.length) && new Set(list).size === list.length), 'E_VECTOR')
  return { runnerCases, layers, inherited, observerCases, scenarioCases, archiveCases }
}

export const m4Budget = Object.freeze({ workerMs: 450000, attachMs: 465000, instanceMs: 480000, runnerMs: 19380000 })
export function m4RunnerControls() {
  const savedRuntimeUser = runtimeUser
  m4ArgumentsOnly([])
  const reject = (fn, code) => {
    try { fn() } catch (e) { check(e.message === code, 'E_VECTOR'); return }
    throw new Error('E_VECTOR')
  }
  for (const args of [['--milestone-3'], ['--full'], ['01'], ['--milestone-3', '01']]) reject(() => m4ArgumentsOnly(args), 'E_ARG')
  const sha = 'a'.repeat(40)
  const base = { CI: 'true', GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'is0612/yiling-space',
    GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_JOB: 'n5-disposable-docker',
    GITHUB_WORKFLOW_REF: 'is0612/yiling-space/.github/workflows/b32-5b4-main.yml@refs/heads/main',
    GITHUB_SHA: sha, GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1', B5_M4_APPROVED_SHA: sha }
  const batch = 'M4-' + hash('1/1/' + sha).slice(0, 32)
  check(m4Context({ ...base, B5_M4_BATCH: batch }).batch === batch, 'E_VECTOR')
  for (const [key, value] of [['CI', false], ['GITHUB_ACTIONS', 'false'], ['GITHUB_REPOSITORY', 'other/repo'],
    ['GITHUB_EVENT_NAME', 'pull_request'], ['GITHUB_REF', 'refs/heads/docs/project-blueprint'],
    ['GITHUB_REF', 'refs/heads/main\n'], ['GITHUB_JOB', 'validate'], ['GITHUB_WORKFLOW_REF', 'other'],
    ['GITHUB_SHA', 'a'.repeat(39)], ['GITHUB_RUN_ID', ''], ['GITHUB_RUN_ATTEMPT', '0'],
    ['B5_M4_APPROVED_SHA', 'b'.repeat(40)], ['B5_M4_BATCH', 'M4-' + '0'.repeat(32)]]) {
    reject(() => m4Context({ ...base, B5_M4_BATCH: batch, [key]: value }), 'E_ADMIT')
  }
  reject(() => m4Context({ ...base }), 'E_ADMIT')
  check(setM4RuntimeUser(1001, 1001) === '1001:1001', 'E_VECTOR')
  reject(() => setM4RuntimeUser(0, 1001), 'E_ADMIT')
  reject(() => setM4RuntimeUser(1001, -1), 'E_ADMIT')
  reject(() => setM4RuntimeUser(undefined, 1001), 'E_ADMIT')
  runtimeUser = savedRuntimeUser
  check(m4RuntimeUser() === savedRuntimeUser, 'E_VECTOR')
  check(m4Budget.runnerMs === 40 * m4Budget.instanceMs + 180000 &&
    m4Budget.runnerMs / 60000 === 323 && m4Budget.attachMs < m4Budget.instanceMs, 'E_VECTOR')
  return { contexts: 14, arguments: 5, nonRootUserControls: 4, budgetSeconds: m4Budget.runnerMs / 1000 }
}

function preflight(identity, deadline) {
  const clean = command('git', ['diff', '--quiet', identity.commit, '--', ...sources, ...Object.keys(frozenFiles), 'yarn.lock'], deadline)
  check(clean.status === 0, 'E_ENV')
  const images = [nodeImage, imageTag, policyImage]
  const result = command('docker', ['image', 'inspect', ...images], deadline)
  check(result.status === 0, 'E_ENV')
  const metadata = JSON.parse(result.stdout)
  check(metadata.length === images.length && metadata.every((item, i) => item.Os === 'linux' && item.Architecture === 'amd64' &&
    item.RepoDigests?.some(x => x.endsWith('@' + images[i].split('@')[1]))), 'E_ENV')
}

async function m4Host() {
  m4ArgumentsOnly(process.argv.slice(2))
  const context = m4Context(process.env)
  check(process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true', 'E_ADMIT')
  setM4RuntimeUser(process.getuid(), process.getgid())
  const begin = clock(), deadline = begin + m4Budget.runnerMs
  const { identity, files } = measureM4Inputs()
  check(identity.commit === context.sha, 'E_ADMIT')
  const directed = await m3DirectedControls()
  directed.m4 = m4RunnerControls()
  preflight(identity, begin + 30000)
  check(clock() < begin + 30000, 'E_TIMEOUT')
  const base = process.env.RUNNER_TEMP
  check(typeof base === 'string' && path.isAbsolute(base), 'E_ENV')
  const realBase = realpathSync(base)
  check(!realBase.startsWith(realpathSync(process.cwd()) + path.sep), 'E_ENV')
  const claim = m4CreateEvidence({ dir: realpathSync(mkdtempSync(path.join(realBase, 'b5-m4-'))),
    batch: context.batch, x4: m4Budget })
  let status = 'E_INTERNAL'
  try {
    const source = folder(path.join(claim.dir, 'source'))
    for (const [file, bytes] of files) {
      const target = path.join(source, file)
      mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      claim.meter.charge(bytes.length)
      exclusive(target, bytes)
      pinM3Evidence(claim, 'source/' + file, bytes)
      check(readFileSync(target).equals(bytes), 'E_EVIDENCE')
    }
    save(claim.dir, 'controls', { baseline: offlineControls(), directed }, claim)
    await isolated(claim, 'vectors', begin + 150000, ctx => m4Replay(ctx, claim, identity))
    const seen = new Set(), durations = []
    const m2Slots = ['001', '002', '003', '004'].map(instance => 'm2-' + instance)
    for (const slot of [...m2Slots, ...matrix.map(row => row.instance)]) {
      const start = clock(), end = start + m4Budget.instanceMs
      check(end <= deadline - 30000, 'E_TIMEOUT')
      await isolated(claim, slot, end, ctx => provision(ctx, claim, slot, seen,
        slot.startsWith('m2-') ? 'M2' : 'M3'))
      durations.push({ slot, elapsedMs: clock() - start })
    }
    check(seen.size === 40, 'E_EVIDENCE')
    const residual = batchCleanup(context.batch, Math.min(deadline, clock() + 10000))
    save(claim.dir, 'matrix', { durations, residual,
      slowest: durations.reduce((a, b) => a.elapsedMs > b.elapsedMs ? a : b) }, claim)
    m4VerifyEvidence(claim)
    check(clock() < deadline, 'E_TIMEOUT')
    let connections = 0, cycles = 0, snapshots = 0, containers = 0, networks = 0
    for (const slot of ['vectors', ...m2Slots, ...matrix.map(row => row.instance)]) {
      const life = JSON.parse(readFileSync(path.join(claim.dir, slot, 'lifecycle.json')))
      check(life.cleaned === true && life.cleanup?.complete === true && !life.failure, 'E_CLEANUP')
      containers += life.assets?.length ?? 0
      networks += life.network ? 1 : 0
      if (slot === 'vectors') continue
      const report = JSON.parse(readFileSync(path.join(claim.dir, slot, 'worker', 'instance.json')))
      for (const connection of report.connections) {
        check(connection.released && !connection.failure, 'E_EVIDENCE')
        connections++; cycles += connection.cycles.length
      }
      snapshots += report.snapshots?.length ?? 0
    }
    status = 'passed'
    console.log('B5 M4 ' + JSON.stringify({ status, instances: 40, m2Instances: 4, m3Instances: 36,
      vectors: 609, systems: seen.size, connections, cycles, snapshots, containers, networks,
      slowestMs: Math.round(durations.reduce((a, b) => a.elapsedMs > b.elapsedMs ? a : b).elapsedMs),
      elapsedMs: Math.round(clock() - begin) }))
  } finally {
    rmSync(claim.dir, { recursive: true, force: true })
    if (status !== 'passed') process.exitCode = 1
  }
}

async function host() {
  argumentsOnly(process.argv.slice(2))
  check(process.platform === 'win32' && !process.env.CI && !process.env.GITHUB_ACTIONS &&
    !Object.keys(process.env).some(k => /^(PG|POSTGRES|YILING_B3_2_ISOLATED_|DATABASE_URL|NODE_OPTIONS|NODE_PATH|NODE_DEBUG)/iu.test(k)), 'E_ENV')
  const begin = clock()
  const { identity, files } = measureInputs()
  const { claimM3, sealM3, m3EvidenceLimits: evidenceLimits } = await import('./b3-2-isolated/b5-evidence.mjs')
  const { directed, claim } = await admission(identity, async () => {
    const controls = await m3DirectedControls()
    preflight(identity, begin + 30000)
    return controls
  }, (source, inputs, measured) => claimM3(source, inputs, measured, begin + 30000))
  const deadline = begin + claim.x4.runnerMs
  claim.meter = evidenceMeter(evidenceLimits.regular, evidenceLimits.reserve)
  let status = 'E_INTERNAL'
  try {
    const source = folder(path.join(claim.dir, 'source'))
    for (const [file, bytes] of files) {
      const target = path.join(source, file)
      mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
      claim.meter.charge(bytes.length)
      exclusive(target, bytes)
      pinM3Evidence(claim, 'source/' + file, bytes)
      check(readFileSync(target).equals(bytes), 'E_EVIDENCE')
    }
    save(claim.dir, 'layers', auditLayers(), claim)
    save(claim.dir, 'controls', { baseline: offlineControls(), directed }, claim)
    save(claim.dir, 'history', claim.history, claim)
    check(clock() < begin + 30000, 'E_TIMEOUT')
    await isolated(claim, 'vectors', begin + 150000, ctx => replay(ctx, claim, identity))
    const seen = new Set(), durations = []
    for (const { instance } of matrix) {
      const start = clock(), end = start + claim.x4.instanceMs
      check(Date.now() < claim.expires && end <= deadline - 30000, 'E_TIMEOUT')
      await isolated(claim, instance, end, ctx => provision(ctx, claim, instance, seen))
      durations.push({ instance, elapsedMs: clock() - start })
    }
    check(seen.size === 36, 'E_EVIDENCE')
    const residual = batchCleanup(claim.batch, Math.min(deadline, clock() + 10000))
    save(claim.dir, 'matrix', { matrix, durations, residual, slowest: durations.reduce((a, b) => a.elapsedMs > b.elapsedMs ? a : b) }, claim)
    check(clock() < deadline, 'E_TIMEOUT')
    status = 'pending-independent-review'
  } catch (e) {
    status = category(e)
    throw e
  } finally {
    finalize(status === 'pending-independent-review' ? null : status, () => sealM3(claim, identity, status, claim.meter, deadline))
  }
  console.log('B5 M3 36/36 pending review')
}

if (import.meta.main) {
  const internal = process.platform === 'linux' && process.argv.length === 2 && fileURLToPath(import.meta.url) === '/app/' + runner
  const fatal = e => { console.error('B5 ' + category(e)); process.exit(1) }
  process.once('uncaughtException', fatal)
  process.once('unhandledRejection', fatal)
  const timer = internal ? setTimeout(() => fatal(new Error('E_TIMEOUT')), 450000) : null
  const entry = internal ? worker() : process.argv.slice(2).length === 0 ? m4Host() : host()
  entry.then(() => clearTimeout(timer), fatal)
}
