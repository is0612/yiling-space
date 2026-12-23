import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmodSync } from 'node:fs'
import { lstatSync, readFileSync, readdirSync, realpathSync, mkdirSync, writeFileSync, statfsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { validateM2Ledger, validateM3Ledger } from './b5-observer.mjs'
import { scenarios } from './b5-templates.mjs'

const root = 'D:\\yiling-space-private\\5b4'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const hex = /^[a-f0-9]{64}$/u
function requireEvidence(ok) {
  if (!ok) throw new Error('E_EVIDENCE')
}
function safePath(base, relative, directory = false) {
  const parts = relative.split('/')
  let current = base
  for (const [i, part] of parts.entries()) {
    requireEvidence(/^[a-zA-Z0-9_-][a-zA-Z0-9_.\p{Script=Han}-]*$/u.test(part) && !part.endsWith('.'))
    current = path.join(current, part)
    const st = lstatSync(current)
    requireEvidence(!st.isSymbolicLink() && (directory || i < parts.length - 1 ? st.isDirectory() : st.isFile() && st.nlink === 1))
  }
  requireEvidence(realpathSync(current) === current)
  return current
}
function checkRoot() {
  requireEvidence(process.platform === 'win32' && safePath('D:\\', 'yiling-space-private/5b4', true) === root)
}
function inventory(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    requireEvidence(!item.isSymbolicLink())
    const full = safePath(dir, item.name, item.isDirectory())
    return item.isDirectory() ? inventory(full, prefix + item.name + '/') : [prefix + item.name]
  })
}
export function verifyM1Archive(batch, digest) {
  checkRoot()
  requireEvidence(/^M1-[a-f0-9]{32}$/u.test(batch) && hex.test(digest))
  const dir = safePath(root, `evidence/${batch}/M1`, true)
  const bytes = name => readFileSync(safePath(dir, name))
  const raw = bytes('manifest.json')
  requireEvidence(sha(raw) === digest && bytes('manifest.json.sha256').equals(Buffer.from(digest + '  manifest.json\n')))
  const manifest = JSON.parse(raw)
  requireEvidence(manifest.stage === 'M1' && manifest.batch === batch && manifest.files.length === 648)
  const files = new Set(inventory(dir))
  requireEvidence(files.delete('manifest.json') && files.delete('manifest.json.sha256'))
  for (const f of manifest.files) {
    requireEvidence(files.delete(f.path))
    const b = bytes(f.path)
    requireEvidence(b.length === f.bytes && sha(b) === f.sha256)
  }
  requireEvidence(!files.size)
  const record = id => JSON.parse(bytes(`worker/${id}/record.json`))
  const registration = record('registration'), index = record('index')
  requireEvidence(registration.batch === batch && index.batch === batch && !index.first &&
    index.files.length === 610 && registration.registration.length === 609 && index.files[0].id === 'registration')
  const ids = new Set()
  const registered = bytes('worker/registration/record.json')
  requireEvidence(registered.length === index.files[0].bytes && sha(registered) === index.files[0].sha256)
  for (const [i, spec] of registration.registration.entries()) {
    const f = index.files[i + 1]
    requireEvidence(!ids.has(spec.id) && f.id === spec.id && (i < 544) === !spec.id.startsWith('C'))
    ids.add(spec.id)
    const b = bytes(`worker/${spec.id}/record.json`), v = JSON.parse(b)
    requireEvidence(b.length === f.bytes && sha(b) === f.sha256 && v.id === spec.id && !v.first &&
      v.registration.id === spec.id && v.registration.sha256 === index.files[0].sha256 &&
      v.trigger === true && v.cleaned === true && v.actual === spec.expected && v.log.every(e => e.released))
  }
  for (const [name, count, ok] of [['protocol', 544, 88], ['encoding', 65, 31]]) {
    const g = index.groups[name]
    requireEvidence(g.registered === count && g.executed === count && g.accepted === ok &&
      g.rejected === count - ok && g.deviations === 0)
  }
  for (const [name, hash] of Object.entries(manifest.scripts)) {
    requireEvidence(sha(bytes(`sources/${name}.mjs`)) === hash)
  }
  const receipt = suffix => readFileSync(safePath(root, `receipts/${batch}-${suffix}.json`))
  const transfer = receipt('transfer'), t = JSON.parse(transfer), custody = JSON.parse(receipt('custody-confirmed'))
  requireEvidence(t.batch === batch && t.sha256 === digest && custody.batch === batch &&
    custody.manifestSha256 === digest && custody.transferSha256 === sha(transfer) &&
    custody.digestSavedByOwner === true && custody.offlineConfirmed === true && t.media === custody.media)
  const drill = receipt('drill')
  requireEvidence(t.checks.files === manifest.files.length && t.checks.verifiedCopies === 3 &&
    t.checks.negativeDrill === sha(drill) && JSON.parse(drill).batch === batch)
  const expected = new Map([['single-byte', 'content'], ['missing', 'count'], ['extra', 'count'],
    ['wrong-batch', 'batch'], ['modified-manifest-and-sidecar', 'anchor']])
  for (const { name, code } of JSON.parse(drill).outcomes) {
    requireEvidence(expected.get(name) === code && expected.delete(name))
  }
  requireEvidence(expected.size === 0)
  // Custody confirmation is not an independent acceptance decision.
  return { environment: registration.environment, registration: registration.registration,
    source: manifest.source, scripts: manifest.scripts, transfer: sha(transfer) }
}

export function validateApproval(record, source, inputs, now) {
  const from = Date.parse(record.issued), to = Date.parse(record.expires)
  if (!(record.repository === 'is0612/yiling-space' && record.stage === 'M2' && record.mode === '--milestone-2' &&
    record.scope === 'local-measurement' && record.uses === 1 && record.approvedBy === 'project-owner' &&
    /^M2-[a-f0-9]{32}$/u.test(record.batch) && record.source === source && hex.test(source) &&
    record.inputs === inputs && hex.test(inputs) && record.m1Accepted === true && hex.test(record.acceptance) &&
    from <= now && now < to && to - from <= 86400000)) throw new Error('E_ADMIT')
}

const upstream = 'b7c2bd0d0d9aabf09cd921d75d932923ec850afa542d3b0de3f59cd2bedc68cf'
const budget = 'e7beb0304d7dcffd61fe9caacd5ae3317eadaa38cb442a8a38a15d6ba7098a45'

function verifyInventory(dir, manifest) {
  requireEvidence(Array.isArray(manifest.files))
  const actual = new Set(inventory(dir))
  requireEvidence(actual.delete('manifest.json') && actual.delete('manifest.json.sha256'))
  const folded = new Set()
  let total = 0
  for (const item of manifest.files) {
    requireEvidence(typeof item.path === 'string' && Number.isSafeInteger(item.bytes) && item.bytes >= 0 &&
      hex.test(item.sha256) && actual.delete(item.path))
    const canonical = item.path.toLowerCase()
    requireEvidence(!folded.has(canonical))
    folded.add(canonical)
    const raw = readFileSync(safePath(dir, item.path))
    requireEvidence(raw.length === item.bytes && sha(raw) === item.sha256)
    total += raw.length
  }
  requireEvidence(!actual.size)
  return total
}

// Historical transfer receipts live outside the sealed batch and must match the burned approval.
export function verifyM2History(dir, approval, transfer, anchor) {
  const record = JSON.parse(approval), raw = readFileSync(safePath(dir, 'manifest.json'))
  const manifest = JSON.parse(raw), digest = sha(raw)
  // The original successful transfer binds the approval inputs instead of copying status.
  const legacySuccess = !Object.hasOwn(transfer, 'status') && manifest.status === 'pending-independent-review' &&
    transfer.formalAcceptance === false && transfer.sha256 === digest && hex.test(record.prior) &&
    transfer.prior === record.prior && transfer.source === record.source && transfer.inputs === record.inputs
  requireEvidence(/^M2-[a-f0-9]{32}$/u.test(record.batch) && manifest.batch === record.batch && manifest.stage === 'M2' &&
    manifest.approval === sha(approval) && manifest.upstream === upstream && record.upstream === upstream &&
    manifest.identity?.source === record.source && manifest.identity?.inputs === record.inputs &&
    (manifest.status === 'pending-independent-review' || /^E_[A-Z]+$/u.test(manifest.status)) &&
    transfer.batch === record.batch && transfer.stage === 'M2' && (transfer.status === manifest.status || legacySuccess) &&
    transfer.approval === manifest.approval && transfer.upstream === upstream &&
    transfer.backup === true && transfer.restored === true &&
    (transfer.sha256 ?? transfer.sha) === digest && anchor === digest &&
    readFileSync(safePath(dir, 'manifest.json.sha256'), 'utf8') === digest + '  manifest.json\n')
  const bytes = verifyInventory(dir, manifest)
  requireEvidence(transfer.files === manifest.files.length && transfer.bytes === bytes)
  return { status: manifest.status, files: manifest.files.length, bytes, digest }
}

// Count the bounded vector output separately from capped host and worker records.
export const evidenceLimits = Object.freeze({
  version: 'm2-retention-v1', vectors: 64 * 1024 * 1024, worker: 64 * 1024 * 1024,
  regular: 64 * 1024 * 1024, reserve: 16 * 1024 * 1024,
  total: (64 + 4 * 64 + 64 + 16) * 1024 * 1024,
})
export function evidenceMeter(regular, reserve) {
  const used = { regular: 0, reserve: 0 }
  const limits = { regular, reserve }
  return {
    used,
    charge(bytes, kind = 'regular') {
      requireEvidence(Object.hasOwn(used, kind) && Number.isSafeInteger(bytes) && bytes >= 0 &&
        bytes <= limits[kind] - used[kind])
      used[kind] += bytes
    },
  }
}

// The final worker JSON contains the already-metered evidence records. Account
// for the serialized file by raising the regular total to max(record bytes,
// final-file bytes), rather than double-counting the same payload twice.
export function chargeFinalEvidence(meter, finalBytes, regularLimit) {
  requireEvidence(Number.isSafeInteger(finalBytes) && finalBytes >= 0 &&
    Number.isSafeInteger(regularLimit) && regularLimit >= 0 &&
    Number.isSafeInteger(meter.used.regular) && meter.used.regular <= regularLimit &&
    finalBytes <= regularLimit)
  const additional = Math.max(0, finalBytes - meter.used.regular)
  if (additional) meter.charge(additional, 'regular')
  return meter.used.regular
}

export function requireSpace(dir, bytes) {
  const { bavail, bsize } = statfsSync(dir, { bigint: true })
  requireEvidence(bavail * bsize >= BigInt(bytes))
}

export function claimM2(source, inputs) {
  checkRoot()
  const approvals = safePath(root, 'approvals', true)
  // Retain consumed approvals. Only a verified, sealed previous attempt may be
  // excluded from the one-candidate check. An incomplete claim blocks admission.
  const evidence = safePath(root, 'evidence', true)
  const existing = new Set(readdirSync(evidence))
  const receipt = name => readFileSync(safePath(root, 'receipts/' + name + '.json'))
  const records = readdirSync(approvals).filter(n => /^M2-[a-f0-9]{32}\.json$/u.test(n)).map(name => {
    const raw = readFileSync(safePath(approvals, name))
    const record = JSON.parse(raw)
    requireEvidence(name === record.batch + '.json')
    return { name, raw, record }
  })
  const history = []
  const candidates = records.filter(({ raw, record: { batch } }) => {
    if (!existing.has(batch)) return true
    const dir = safePath(evidence, batch + '/M2', true)
    const { status } = JSON.parse(readFileSync(safePath(dir, 'manifest.json')))
    const success = status === 'pending-independent-review'
    const transferRaw = receipt(batch + (success ? '-transfer' : '-failure-transfer'))
    const transfer = JSON.parse(transferRaw)
    let anchor
    if (success) {
      const custody = JSON.parse(receipt(batch + '-custody-confirmed'))
      requireEvidence(custody.batch === batch && custody.transferSha256 === sha(transferRaw) &&
        custody.role === 'project owner as custodian' && custody.offlineConfirmed === true && custody.digestSavedByOwner === true)
      anchor = custody.manifestSha256
    } else {
      const following = records.filter(x => x.record.prior === transfer.sha && x.record.batch !== batch)
      requireEvidence(following.length === 1 && following[0].record.stage === 'M2' &&
        following[0].record.approvedBy === 'project-owner')
      anchor = following[0].record.prior
    }
    history.push(verifyM2History(dir, raw, transfer, anchor))
    return false
  })
  if (candidates.length !== 1) throw new Error('E_ADMIT')
  const { raw, record, name } = candidates[0]
  validateApproval(record, source, inputs, Date.now())
  const { batch, m1Batch } = record
  requireEvidence(name === batch + '.json' && record.upstream === upstream && record.budget === budget &&
    /^M1-[a-f0-9]{32}$/u.test(m1Batch))
  requireEvidence(sha(receipt('X4-M2-4ebc8550-b888-406a-9250-2abeba7da199')) === budget)
  const signed = receipt(m1Batch + '-acceptance')
  const acceptance = JSON.parse(signed)
  requireEvidence(sha(signed) === record.acceptance && acceptance.batch === m1Batch &&
    acceptance.manifestSha256 === upstream && acceptance.formalAcceptance === true &&
    acceptance.independentReview === 'passed' && acceptance.approvedBy === 'project-owner')
  const m1 = verifyM1Archive(m1Batch, upstream)
  requireEvidence(acceptance.transferSha256 === m1.transfer && record.d7Parent === m1.scripts['b5-observer'])
  validateApproval(record, source, inputs, Date.now())
  requireEvidence(readFileSync(safePath(approvals, name)).equals(raw))
  requireSpace(evidence, evidenceLimits.total)
  // The permanent exclusive parent consumes the batch even on a failed run.
  const parent = path.join(safePath(root, 'evidence', true), batch)
  mkdirSync(parent, { mode: 0o700 })
  const dir = path.join(parent, 'M2')
  mkdirSync(dir, { mode: 0o700 })
  return { batch, dir, m1, upstream, approval: sha(raw), budget, history, expires: Date.parse(record.expires) }
}

export function exclusive(file, bytes) {
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
}

export function sealM2(claim, identity, status, meter) {
  const { batch, dir, upstream, approval, budget } = claim
  const files = inventory(dir).sort().map(name => {
    const b = readFileSync(safePath(dir, name))
    return { path: name, bytes: b.length, sha256: sha(b), purpose: name.split('/')[0] }
  })
  const bytes = Buffer.from(JSON.stringify({ batch, stage: 'M2', status, upstream, approval, budget,
    evidenceLimits, identity, files }))
  const sidecarBytes = 81
  requireEvidence(files.reduce((sum, f) => sum + f.bytes, 0) + bytes.length + sidecarBytes <= evidenceLimits.total)
  meter.charge(bytes.length + sidecarBytes, status === 'pending-independent-review' ? 'regular' : 'reserve')
  exclusive(path.join(dir, 'manifest.json'), bytes)
  const digest = sha(bytes)
  exclusive(path.join(dir, 'manifest.json.sha256'), digest + '  manifest.json\n')
  requireEvidence(sha(readFileSync(safePath(dir, 'manifest.json'))) === digest)
  for (const f of files) requireEvidence(sha(readFileSync(safePath(dir, f.path))) === f.sha256)
  requireEvidence(inventory(dir).length === files.length + 2)
  return digest
}


export function m2EvidenceControls() {
  const passed = []
  const reject = (id, fn) => {
    try { fn() } catch (err) {
      requireEvidence(err.message === 'E_EVIDENCE' || ['EEXIST','ENOENT','ENOSPC'].includes(err.code))
      passed.push(id)
      return
    }
    throw new Error('E_VECTOR')
  }
  const meter = evidenceMeter(8, 4)
  meter.charge(7)
  meter.charge(1)
  reject('budget-above-maximum', () => meter.charge(1))
  meter.charge(4, 'reserve')
  reject('budget-reserve-exhausted', () => meter.charge(1, 'reserve'))
  reject('budget-invalid-class', () => meter.charge(1, 'bad'))
  requireEvidence(meter.used.regular === 8 && meter.used.reserve === 4)
  const finalMeter = evidenceMeter(8, 4)
  finalMeter.charge(3)
  requireEvidence(chargeFinalEvidence(finalMeter, 7, 8) === 7)
  requireEvidence(chargeFinalEvidence(finalMeter, 8, 8) === 8)
  reject('budget-final-file-over-limit', () => chargeFinalEvidence(finalMeter, 9, 8))
  requireEvidence(finalMeter.used.regular === 8 && finalMeter.used.reserve === 0)
  passed.push('budget-exact-limits', 'budget-final-file-before-write')
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'b5-m2-control-')))
  try {
    const data = Buffer.from('fixture')
    const approvalRecord = { batch: 'M2-' + '1'.repeat(32), upstream, source: '2'.repeat(64), inputs: '3'.repeat(64) }
    const approval = Buffer.from(JSON.stringify(approvalRecord))
    const manifest = { batch: approvalRecord.batch, stage: 'M2', status: 'E_ADMIT', approval: sha(approval), upstream,
      identity: { source: approvalRecord.source, inputs: approvalRecord.inputs },
      files: [{ path: 'data.json', bytes: data.length, sha256: sha(data) }] }
    const digest = sha(Buffer.from(JSON.stringify(manifest)))
    const transfer = { batch: manifest.batch, stage: 'M2', status: manifest.status, approval: manifest.approval, upstream,
      backup: true, restored: true, sha: digest, files: 1, bytes: data.length }
    const fixture = id => {
      const dir = path.join(temp, id)
      mkdirSync(dir)
      const single = path.join(dir, 'data.json')
      exclusive(single, data)
      exclusive(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
      exclusive(path.join(dir, 'manifest.json.sha256'), digest + '  manifest.json\n')
      return { dir, single }
    }
    const change = (id, patch, evidence = transfer, anchor = digest, credentials = approval) => {
      const { dir, single } = fixture(id)
      patch(dir, single)
      reject('history-' + id, () => verifyM2History(dir, credentials, evidence, anchor))
    }
    const { dir, single } = fixture('positive')
    requireEvidence(verifyM2History(dir, approval, transfer, digest).files === 1)
    reject('exclusive-no-overwrite', () => exclusive(single, 'other'))
    requireEvidence(readFileSync(single).equals(data))
    passed.push('history-positive')
    const success = { ...manifest, status: 'pending-independent-review' }
    const legacyRecord = { ...approvalRecord, prior: '5'.repeat(64) }
    const legacyApproval = Buffer.from(JSON.stringify(legacyRecord))
    success.approval = sha(legacyApproval)
    const legacyDigest = sha(Buffer.from(JSON.stringify(success)))
    const legacy = { ...legacyRecord, stage: 'M2', formalAcceptance: false, sha256: legacyDigest,
      approval: success.approval, backup: true, restored: true, files: 1, bytes: data.length }
    const legacyDir = path.join(temp, 'legacy')
    mkdirSync(legacyDir)
    exclusive(path.join(legacyDir, 'data.json'), data)
    exclusive(path.join(legacyDir, 'manifest.json'), JSON.stringify(success))
    exclusive(path.join(legacyDir, 'manifest.json.sha256'), legacyDigest + '  manifest.json\n')
    const verifyLegacy = patch => verifyM2History(legacyDir, legacyApproval, { ...legacy, ...patch }, legacyDigest)
    requireEvidence(verifyLegacy({}).files === 1)
    passed.push('history-legacy-success')
    reject('history-legacy-status', () => verifyLegacy({ status: 'E_ADMIT' }))
    reject('history-legacy-prior', () => verifyLegacy({ prior: digest }))
    reject('history-legacy-source', () => verifyLegacy({ source: digest }))
    change('corrupt', (_dir, file) => writeFileSync(file, 'corrupt'))
    change('missing', (_dir, file) => rmSync(file))
    change('extra', dir => exclusive(path.join(dir, 'extra.json'), 'other'))
    change('digest-missing', () => {}, transfer, null)
    change('approval', () => {}, transfer, digest, Buffer.from(JSON.stringify({ ...approvalRecord, source: '4'.repeat(64) })))
    change('upstream', () => {}, { ...transfer, upstream: '4'.repeat(64) })
    change('pair-replaced', dir => {
      const raw = Buffer.from(JSON.stringify({ ...manifest, status: 'E_ISOLATION' }))
      writeFileSync(path.join(dir, 'manifest.json'), raw)
      writeFileSync(path.join(dir, 'manifest.json.sha256'), sha(raw) + '  manifest.json\n')
    })
    for (const [id, files] of [
      ['duplicate', [...manifest.files, ...manifest.files]],
      ['case-conflict', [...manifest.files, { ...manifest.files[0], path: 'DATA.json' }]],
      ['escape', [{ ...manifest.files[0], path: '../data.json' }]],
    ]) {
      const { dir: sub } = fixture(id)
      const raw = Buffer.from(JSON.stringify({ ...manifest, files }))
      writeFileSync(path.join(sub, 'manifest.json'), raw)
      writeFileSync(path.join(sub, 'manifest.json.sha256'), sha(raw) + '  manifest.json\n')
      reject('history-' + id, () => verifyM2History(sub, approval,
        { ...transfer, sha: sha(raw), files: files.length, bytes: data.length * files.length }, sha(raw)))
    }
    change('linked-dir', dir => {
      symlinkSync(temp, path.join(dir, 'outside'), 'junction')
    })
    reject('host-insufficient-space', () => requireSpace(temp, Number.MAX_SAFE_INTEGER))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  return passed
}

export function verifyReplay(dir, m1, observerHash, pin) {
  const read = id => readFileSync(safePath(dir, id + '/record.json'))
  const indexBytes = read('index')
  pin?.('index', indexBytes)
  const index = JSON.parse(indexBytes), reg = JSON.parse(read('registration'))
  requireEvidence(!index.first && index.batch === reg.batch && reg.scripts['b5-observer'] === observerHash &&
    reg.scripts['b5-templates'] === m1.scripts['b5-templates'] &&
    JSON.stringify(reg.environment) === JSON.stringify(m1.environment) &&
    JSON.stringify(reg.registration) === JSON.stringify(m1.registration) && index.files.length === 610 &&
    index.files[0].id === 'registration' && inventory(dir).length === 611)
  for (const [i, f] of index.files.entries()) {
    const raw = read(f.id)
    requireEvidence(sha(raw) === f.sha256 && raw.length === f.bytes)
    pin?.(f.id, raw)
    if (!i) continue
    const v = JSON.parse(raw), spec = m1.registration[i - 1]
    requireEvidence(f.id === spec.id && v.id === f.id && v.actual === spec.expected && v.trigger === true &&
      v.cleaned === true && !v.first && v.registration.sha256 === index.files[0].sha256 && v.log.every(e => e.released))
  }
}

// M3 consumes exactly the independently reviewed M2 batch. Neither a custody
// statement nor a recovery signature is a substitute for final acceptance.
const m2Batch = 'M2-f35f328dde10a3c462d12b17b2cc23b8'
const m2Digest = '299ce96db4e7ee2a5c847f2b26fd891f859cede07dae155d4827ae380a8cd84b'
const recovery = '74e3369b0cf0485ce5b52906158f8efde82fb51351604595ed83b67be176c96f'
const observerFile = 'scripts/b3-2-isolated/b5-observer.mjs'
const pending = 'pending-independent-review'
const m3Slots = Array.from({ length: 36 }, (_, i) => String(i + 1).padStart(2, '0'))
const x4 = Object.freeze({ workerMs: 450000, attachMs: 465000, instanceMs: 480000, runnerMs: 17460000 })
export const m3EvidenceLimits = Object.freeze({ ...evidenceLimits, version: 'm3-retention-v1',
  total: evidenceLimits.total + (m3Slots.length - 4) * evidenceLimits.worker })

function verifiedBytes(relative, digest, length) {
  const raw = readFileSync(safePath(root, relative))
  requireEvidence(sha(raw) === digest && (length === undefined || raw.length === length))
  return raw
}

function verifyRuns(dir, slots, identity, m1, batch) {
  const read = name => JSON.parse(readFileSync(safePath(dir, name)))
  const systems = new Set(), containers = new Set()
  let releases = 0, cycles = 0
  for (const slot of ['vectors', ...slots]) {
    const life = read(`${slot}/lifecycle.json`)
    requireEvidence(life.slot === slot && !life.failure && !life.cleanupError && life.cleaned === true &&
      life.cleanup?.complete === true && life.assets.length > 0)
    for (const asset of life.assets) {
      requireEvidence(hex.test(asset.id) && !containers.has(asset.id) && asset.removed && asset.absent &&
        asset.args.includes('yiling.b5.batch=' + batch))
      containers.add(asset.id)
    }
    if (slot === 'vectors') {
      const vectors = safePath(dir, 'vectors/worker', true)
      verifyReplay(vectors, m1, identity.scripts[observerFile])
      requireEvidence(read('vectors/worker/index/record.json').batch === 'M1' + batch.slice(2))
      continue
    }
    const raw = readFileSync(safePath(dir, `${slot}/worker/instance.json`))
    const report = JSON.parse(raw)
    if (batch !== m2Batch) {
      const index = m3Slots.indexOf(slot), retained = report.retained
      requireEvidence(report.scenario === scenarios.filter(s => !s.startsWith('probe'))[Math.floor(index / 2)] &&
        report.build === (index % 2 ? 'event' : 'original') && retained.budgetVersion === m3EvidenceLimits.version &&
        retained.finalFileBytes === raw.length && retained.regularAccountedBytes >= raw.length &&
        retained.regularAccountedBytes <= m3EvidenceLimits.worker - m3EvidenceLimits.reserve && retained.recordBytes.reserve === 0)
    }
    requireEvidence(report.instance === slot && report.complete === true && !report.failure &&
      /^[1-9]\d{0,19}$/u.test(report.systemIdentifier) && !systems.has(report.systemIdentifier) &&
      life.systemIdentifier === report.systemIdentifier && life.databaseOid === report.databaseOid &&
      Number.isInteger(report.databaseOid) && report.databaseOid > 0 && life.sessionsRemaining === 0 &&
      JSON.stringify(report.provenance) === JSON.stringify(m1.environment) && report.connections.length > 0)
    systems.add(report.systemIdentifier)
    for (const connection of report.connections) {
      requireEvidence(connection.released && !connection.failure && connection.cycles.length > 0)
      releases++
      cycles += connection.cycles.length
    }
    if (batch === m2Batch) validateM2Ledger(report.connections)
    else validateM3Ledger(report.connections)
  }
  if (batch === m2Batch) requireEvidence(releases === 17 && cycles === 1499 && containers.size === 21)
  return { systems: [...systems], releases, cycles }
}

function verifySources(dir, identity) {
  requireEvidence(sha(JSON.stringify(identity.scripts)) === identity.source && sha(JSON.stringify(identity.frozen)) === identity.inputs)
  const source = safePath(dir, 'source', true)
  const files = new Set(inventory(source))
  for (const [file, digest] of Object.entries(identity.scripts)) {
    requireEvidence(files.delete(file) && sha(readFileSync(safePath(source, file))) === digest)
  }
  for (const [file, spec] of Object.entries(identity.frozen)) {
    if (typeof spec === 'string') continue // image references
    requireEvidence(files.delete(file) && sha(readFileSync(safePath(source, file))) === spec.sha256)
  }
  requireEvidence(!files.size)
}

function verifyM2Acceptance(record, transfer) {
  requireEvidence(record.batch === m2Batch && record.manifestSha256 === m2Digest &&
    record.transferSha256 === transfer && record.recoverySha256 === recovery &&
    record.formalAcceptance === true && record.independentReview === 'passed' && record.approvedBy === 'project-owner')
}

function reviewedM2() {
  const signed = JSON.parse(verifiedBytes('receipts/R07-independent-recovery-signoff-20261222T175008994Z-1fbc4209.json', recovery))
  const anchor = signed.independentDigestAnchor
  requireEvidence(signed.batch === m2Batch && signed.result === 'passed' && signed.recoverySignedOff === true &&
    signed.reviewer.tookPartInFormalExecution === false && signed.reviewer.tookPartInPostHocAddendum === false &&
    anchor.historicalCustodyGapRemains === true)
  const addendum = JSON.parse(verifiedBytes(anchor.path, anchor.sha256))
  const bound = {}
  for (const [name, ref] of Object.entries(signed.boundEvidence)) {
    const item = addendum.sources[name]
    requireEvidence(item.sha256 === ref.sha256 && item.bytes === ref.bytes)
    bound[name] = verifiedBytes(item.sourceRelativeToRestrictedRoot, ref.sha256, ref.bytes)
  }
  const dir = safePath(root, `evidence/${m2Batch}/M2`, true)
  const manifest = JSON.parse(bound.m2Manifest), approval = JSON.parse(bound.m2Approval)
  const transfer = JSON.parse(bound.m2BackupRestoreTransfer)
  const summary = verifyM2History(dir, bound.m2Approval, transfer, m2Digest)
  requireEvidence(summary.status === pending && summary.files === signed.fileCounts.listedFiles &&
    summary.bytes === signed.fileCounts.listedBytes && transfer.handoff === sha(bound.m2ExecutionHandoff) &&
    manifest.budget === budget && approval.budget === budget && approval.d7Parent === sha(bound.m1D7Parent))
  verifiedBytes('receipts/X4-M2-4ebc8550-b888-406a-9250-2abeba7da199.json', budget)
  const m1 = verifyM1Archive(approval.m1Batch, upstream), accepted = JSON.parse(bound.m1Acceptance)
  requireEvidence(accepted.batch === approval.m1Batch && accepted.manifestSha256 === upstream &&
    accepted.transferSha256 === m1.transfer && accepted.formalAcceptance === true && accepted.independentReview === 'passed' &&
    accepted.approvedBy === 'project-owner' && approval.acceptance === sha(bound.m1Acceptance) &&
    m1.scripts['b5-observer'] === approval.d7Parent)
  verifySources(dir, manifest.identity)
  const runs = verifyRuns(dir, ['001', '002', '003', '004'], manifest.identity, m1, m2Batch)
  return { m1, identity: manifest.identity, transfer: sha(bound.m2BackupRestoreTransfer),
    history: [{ batch: m2Batch, ...summary, ...runs, recovery, m1Batch: approval.m1Batch, upstream }] }
}

// Diagnostic only. This deliberately returns neither an acceptance nor a claim.
export function auditM2ForM3() {
  checkRoot()
  return reviewedM2().history[0]
}

export function verifyM3Upstream() {
  checkRoot()
  const chain = reviewedM2()
  const name = m2Batch + '-acceptance.json'
  if (!readdirSync(safePath(root, 'receipts', true)).includes(name)) throw new Error('E_ADMIT')
  const final = readFileSync(safePath(root, `receipts/${name}`))
  verifyM2Acceptance(JSON.parse(final), chain.transfer)
  return { ...chain, acceptance: sha(final) }
}

function verifyWindow(r, now) {
  const from = Date.parse(r.issued), to = Date.parse(r.expires)
  if (!(typeof r.issued === 'string' && typeof r.expires === 'string' && from <= now && now < to &&
    to - from <= 86400000)) throw new Error('E_ADMIT')
}

function validateM3Approval(r, source, inputs, now) {
  verifyWindow(r, now)
  if (!(r.repository === 'is0612/yiling-space' && r.stage === 'M3' && r.mode === '--milestone-3' &&
    r.scope === 'local-measurement' && r.uses === 1 && r.approvedBy === 'project-owner' &&
    /^M3-[a-f0-9]{32}$/u.test(r.batch) && r.source === source && hex.test(source) && r.inputs === inputs &&
    hex.test(inputs) && r.m2Batch === m2Batch && r.upstream === m2Digest && r.m2Accepted === true &&
    r.recovery === recovery && hex.test(r.acceptance) && hex.test(r.budget) && hex.test(r.review) &&
    /^[a-f0-9]{40}$/u.test(r.sourceCommit))) throw new Error('E_ADMIT')
}

function verifyChanges(before, after, changes) {
  const permitted = new Set(['scripts/test-b32-5b4-docker.mjs', 'scripts/test-b3-2-migration-isolation.mjs', observerFile,
    'scripts/b3-2-isolated/b5-evidence.mjs', 'scripts/b3-2-isolated/b5-scenarios.mjs', 'scripts/b3-2-isolated/b5-source.mjs'])
  requireEvidence(before.inputs === after.inputs && sha(JSON.stringify(after.frozen)) === after.inputs &&
    sha(JSON.stringify(after.scripts)) === after.source && Array.isArray(changes))
  const approved = new Map(changes.map(item => [item.path, item]))
  requireEvidence(approved.size === changes.length)
  for (const file of new Set([...Object.keys(before.scripts), ...Object.keys(after.scripts)])) {
    const previous = before.scripts[file], current = after.scripts[file]
    requireEvidence(hex.test(current))
    if (previous === current) continue
    const change = approved.get(file)
    requireEvidence(permitted.has(file) && change?.before === previous && change.after === current && approved.delete(file))
  }
  requireEvidence(approved.size === 0)
}

function candidate(approvals, evidence) {
  const existing = new Set(readdirSync(evidence).map(n => n.toLowerCase()))
  const unused = []
  for (const name of readdirSync(approvals).filter(n => /^M3-[a-f0-9]{32}\.json$/iu.test(n))) {
    const raw = readFileSync(safePath(approvals, name)), { batch } = JSON.parse(raw)
    if (name !== batch + '.json' || !/^M3-[a-f0-9]{32}$/u.test(batch)) throw new Error('E_ADMIT')
    if (!existing.has(batch.toLowerCase())) unused.push(raw)
    else {
      const dir = safePath(evidence, batch + '/M3', true)
      const bytes = readFileSync(safePath(dir, 'manifest.json')), prior = JSON.parse(bytes)
      requireEvidence(prior.batch === batch && prior.stage === 'M3' && prior.approval === sha(raw) && prior.upstream === m2Digest &&
        readFileSync(safePath(dir, 'manifest.json.sha256'), 'utf8') === sha(bytes) + '  manifest.json\n')
      verifyInventory(dir, prior)
    }
  }
  return singleUnused(unused)
}

function singleUnused(unused) {
  if (unused.length !== 1) throw new Error('E_ADMIT')
  return unused[0]
}

const claims = new WeakMap()
function bindBytes(pins, relative, bytes) {
  requireEvidence(!pins.has(relative))
  pins.set(relative, sha(bytes))
}
function comparePin(pins, relative, bytes) {
  requireEvidence(pins.get(relative) === sha(bytes) && pins.delete(relative))
}
export function pinM3Evidence(claim, relative, bytes) {
  const held = claims.get(claim)
  requireEvidence(held && held.dir === claim.dir)
  bindBytes(held.pins, relative, bytes)
}

export const m4RegistrationDigest = '4e5e98718f42c493e28e2cc88318e4e9790a2adfce594cb8f3ee271fbebfbf12'
function m4RegistrationProjection(registration) {
  return registration.map(({ id, expected, clause, input, trigger, protocol, offlineInput }) =>
    ({ id, expected, clause, input, trigger, protocol, offlineInput }))
}
export function m4CreateEvidence({ dir, batch, x4 }) {
  requireEvidence(/^M4-[a-f0-9]{32}$/u.test(batch) && path.resolve(dir) === dir && Number.isFinite(x4?.runnerMs))
  const claim = { dir, batch, x4, meter: evidenceMeter(m3EvidenceLimits.regular, m3EvidenceLimits.reserve) }
  claims.set(claim, { m4: true, dir, pins: new Map() })
  return claim
}
export function m4VerifyEvidence(claim) {
  const held = claims.get(claim)
  requireEvidence(held?.m4 && held.dir === claim.dir)
  for (const [relative, digest] of held.pins) requireEvidence(sha(readFileSync(safePath(claim.dir, relative))) === digest)
  return { files: held.pins.size }
}
export function m4VerifyReplay(dir, identity, pin) {
  const read = id => readFileSync(safePath(dir, id + '/record.json'))
  const registrationBytes = read('registration'), registration = JSON.parse(registrationBytes)
  requireEvidence(/^M1-[a-f0-9]{32}$/u.test(registration.batch) &&
    registration.kind === 'synthetic-loopback' && registration.databaseInstances === 0 &&
    registration.registration?.length === 609 && registration.estimate?.limit === 64 * 1024 * 1024)
  const env = registration.environment
  requireEvidence(env?.version === 'v22.23.5' && env.platform === 'linux' && env.arch === 'x64' &&
    env.execPath === '/usr/local/bin/node' && env.real === env.execPath &&
    env.lock === '1d648d1a649f79bf9f37e6b08b9138720470c8d2675e8ec6c07705bdd93dea26' &&
    env.modules?.pg?.version === '8.23.1' && env.modules?.['pg-protocol']?.version === '1.16.1' &&
    Object.keys(env.files ?? {}).length === 7 && Object.keys(env.hooks ?? {}).length === 7)
  requireEvidence(sha(JSON.stringify(m4RegistrationProjection(registration.registration))) === m4RegistrationDigest)
  const observerKey = 'scripts/b3-2-isolated/b5-observer.mjs', templateKey = 'scripts/b3-2-isolated/b5-templates.mjs'
  requireEvidence(registration.scripts?.['b5-observer'] === identity.scripts[observerKey] &&
    registration.scripts?.['b5-templates'] === identity.scripts[templateKey])
  const baseline = { environment: registration.environment, registration: registration.registration,
    scripts: { 'b5-observer': identity.scripts[observerKey], 'b5-templates': identity.scripts[templateKey] } }
  verifyReplay(dir, baseline, identity.scripts[observerKey], pin)
  return baseline
}
function commonSources(m1, identity) {
  for (const [name, digest] of Object.entries(m1.scripts)) {
    if (name !== 'b5-observer') requireEvidence(identity.scripts[`scripts/b3-2-isolated/${name}.mjs`] === digest)
  }
}

// Only inspect host paths built by the admission and sealing routines. A POSIX
// mkdir mode alone cannot establish or attest a Windows DACL.
function checkWindowsAccess(paths) {
  const script = [
    "$ErrorActionPreference='Stop'",
    '$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    '$allowed=@($me,\'S-1-5-18\')',
    'foreach($p in ([Console]::In.ReadToEnd() | ConvertFrom-Json)) {',
    '  $item=Get-Item -Force -LiteralPath $p',
    '  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 2}',
    '  $rules=(Get-Acl -LiteralPath $p).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])',
    '  if (!$rules.Count) {exit 3}',
    '  foreach($rule in $rules) {',
    '    if ($rule.AccessControlType -ne 0 -or $rule.IdentityReference.Value -notin $allowed) {exit 4}',
    '    if ($item.PSIsContainer -and ($rule.InheritanceFlags -ne 3 -or $rule.PropagationFlags -ne 0)) {exit 5}',
    '  }',
    '}',
    "[Console]::Write('ok')",
  ].join('\n')
  const result = spawnSync(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000,
      input: JSON.stringify(paths).replace(/[^\x20-\x7e]/gu, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')), encoding: 'utf8' })
  requireEvidence(result.status === 0 && result.stdout === 'ok' && !result.stderr)
}
export function auditM3Access() {
  checkRoot()
  checkWindowsAccess([root, ...['receipts', 'approvals', 'evidence'].map(name => safePath(root, name, true)),
    safePath(root, 'receipts/R07-independent-recovery-signoff-20261222T175008994Z-1fbc4209.json')])
}
function requireClaimTime(end, now) {
  if (!Number.isFinite(end) || now >= end) throw new Error('E_TIMEOUT')
}
export function claimM3(source, inputs, identity, admissionEnd) {
  checkRoot()
  const approvals = safePath(root, 'approvals', true), evidence = safePath(root, 'evidence', true)
  const raw = candidate(approvals, evidence), record = JSON.parse(raw)
  validateM3Approval(record, source, inputs, Date.now())
  const { batch, acceptance, review, sourceCommit } = record
  requireEvidence(readFileSync(safePath(approvals, batch + '.json')).equals(raw) &&
    identity.source === source && identity.inputs === inputs && identity.commit === sourceCommit)
  const chain = verifyM3Upstream()
  requireEvidence(chain.acceptance === acceptance)
  commonSources(chain.m1, identity)
  auditM3Access()
  checkWindowsAccess([safePath(approvals, batch + '.json'), ...[m2Batch + '-acceptance', batch + '-source-review', 'X4-' + batch]
    .map(name => safePath(root, 'receipts/' + name + '.json'))])
  const boundRecord = (name, digest) => {
    const data = JSON.parse(verifiedBytes('receipts/' + name + '.json', digest))
    requireEvidence(data.stage === 'M3' && data.batch === batch && data.source === source && data.inputs === inputs)
    return data
  }
  const diff = boundRecord(batch + '-source-review', review)
  requireEvidence(diff.independentReview === 'passed' && diff.sourceCommit === sourceCommit && diff.upstream === m2Digest)
  verifyChanges(chain.identity, identity, diff.changes)
  const timing = boundRecord('X4-' + batch, record.budget)
  requireEvidence(timing.approvedBy === 'project-owner' && Object.entries(x4).every(([k, v]) => timing[k] === v))
  requireSpace(evidence, m3EvidenceLimits.total)
  requireEvidence(candidate(approvals, evidence).equals(raw))
  validateM3Approval(record, source, inputs, Date.now())
  const parent = path.join(evidence, batch), dir = path.join(parent, 'M3')
  requireClaimTime(admissionEnd, performance.now())
  mkdirSync(parent, { mode: 0o700 }) // permanent consumption, including failed attempts
  mkdirSync(dir, { mode: 0o700 })
  checkWindowsAccess([parent, dir])
  const metadata = { batch, upstream: m2Digest, m2Batch, recovery, acceptance, approval: sha(raw),
    budget: record.budget, review, sourceCommit, x4 }
  const claim = { ...metadata, dir, m1: chain.m1, history: chain.history, expires: Date.parse(record.expires) }
  claims.set(claim, { metadata, dir, source, inputs, m1: chain.m1, pins: new Map() })
  return claim
}

function sealStatus(status, deadline, now) {
  return status === pending && !(now < deadline) ? 'E_TIMEOUT' : status
}
export function sealM3(claim, identity, status, meter, deadline) {
  const held = claims.get(claim)
  requireEvidence(held && held.dir === claim.dir && held.source === identity.source && held.inputs === identity.inputs &&
    (status === pending || /^E_[A-Z_]+$/u.test(status)))
  const { metadata, dir, m1, pins } = held
  requireEvidence(safePath(root, `evidence/${metadata.batch}/M3`, true) === dir)
  let runs
  if (status === pending) {
    verifySources(dir, identity)
    runs = verifyRuns(dir, m3Slots, identity, m1, metadata.batch)
  }
  const remaining = new Map(pins)
  const files = inventory(dir).sort().map(name => {
    const raw = readFileSync(safePath(dir, name))
    if (status === pending) comparePin(remaining, name, raw)
    return { path: name, bytes: raw.length, sha256: sha(raw), purpose: name.split('/')[0] }
  })
  if (status === pending) requireEvidence(remaining.size === 0)
  const requested = status
  status = sealStatus(status, deadline, performance.now())
  const manifest = { ...metadata, stage: 'M3', status, identity, runs, evidenceLimits: m3EvidenceLimits, files }
  const bytes = Buffer.from(JSON.stringify(manifest)), digest = sha(bytes), sidecar = Buffer.from(digest + '  manifest.json\n')
  const total = files.reduce((sum, f) => sum + f.bytes, 0)
  requireEvidence(total + bytes.length + sidecar.length <= m3EvidenceLimits.total)
  meter.charge(bytes.length + sidecar.length, status === pending ? 'regular' : 'reserve')
  try {
    exclusive(path.join(dir, 'manifest.json'), bytes)
    exclusive(path.join(dir, 'manifest.json.sha256'), sidecar)
    requireEvidence(readFileSync(safePath(dir, 'manifest.json')).equals(bytes) &&
      readFileSync(safePath(dir, 'manifest.json.sha256')).equals(sidecar) && verifyInventory(dir, manifest) === total)
    const sealed = inventory(dir).map(name => safePath(dir, name))
    checkWindowsAccess([...new Set([dir, ...sealed.map(file => path.dirname(file)), ...sealed])])
    for (const file of sealed) {
      chmodSync(file, 0o400)
      requireEvidence((lstatSync(file).mode & 0o222) === 0)
    }
    if (requested === pending && sealStatus(status, deadline, performance.now()) === 'E_TIMEOUT') throw new Error('E_TIMEOUT')
  } catch (error) {
    // An extra file deliberately invalidates the closed inventory if publication overran or failed.
    if (status === pending) exclusive(path.join(dir, 'seal-failed.json'), Buffer.from(JSON.stringify({
      status: error.message === 'E_TIMEOUT' ? 'E_TIMEOUT' : 'E_EVIDENCE', digest,
    })))
    throw error
  } finally { claims.delete(claim) }
  return digest
}

// No root access, no authorization files and no receipts in offline controls.
export function m3EvidenceControls() {
  const passed = []
  const reject = (name, action, code = 'E_EVIDENCE') => {
    try { action() } catch (error) {
      if (error.message !== code) throw error
      passed.push('m3-' + name)
      return
    }
    throw new Error('E_VECTOR')
  }
  const window = { issued: new Date(0).toISOString(), expires: new Date(100).toISOString() }
  verifyWindow(window, 0)
  requireClaimTime(100, 99)
  reject('preclaim-deadline', () => requireClaimTime(100, 100), 'E_TIMEOUT')
  requireEvidence(sealStatus(pending, 100, 99) === pending && sealStatus(pending, 100, 100) === 'E_TIMEOUT' &&
    sealStatus('E_PROTOCOL', 100, 101) === 'E_PROTOCOL')
  passed.push('m3-seal-deadline')
  reject('expired', () => verifyWindow(window, 100), 'E_ADMIT')
  reject('not-issued', () => verifyWindow(window, -1), 'E_ADMIT')
  reject('overlong', () => verifyWindow({ ...window, expires: new Date(86400001).toISOString() }, 0), 'E_ADMIT')
  reject('wrong-stage', () => validateM3Approval({ ...window, stage: 'M2', repository: 'is0612/yiling-space' }, '', '', 0), 'E_ADMIT')
  reject('consumed-or-absent', () => singleUnused([]), 'E_ADMIT')
  reject('ambiguous', () => singleUnused([1, 2]), 'E_ADMIT')
  requireEvidence(singleUnused([1]) === 1)
  reject('no-acceptance', () => verifyM2Acceptance({}, ''))
  reject('recovery-only', () => verifyM2Acceptance({ batch: m2Batch, manifestSha256: m2Digest,
    transferSha256: '', recoverySha256: recovery, formalAcceptance: false }, ''))
  reject('unclaimed-seal', () => sealM3({}, {}, pending))
  const pins = new Map(), slot = '01/worker/instance.json'
  bindBytes(pins, slot, Buffer.from('I'))
  reject('equal-length-mutation', () => comparePin(pins, slot, Buffer.from('T')))
  reject('duplicate-pin', () => bindBytes(pins, slot, Buffer.from('I')))
  comparePin(pins, slot, Buffer.from('I'))
  const frozen = {}, inputs = sha(JSON.stringify(frozen)), file = 'scripts/b3-2-isolated/b5-templates.mjs'
  const before = { inputs, scripts: { [file]: sha('old') } }
  const scripts = { [file]: sha('changed') }, after = { inputs, frozen, scripts, source: sha(JSON.stringify(scripts)) }
  reject('frozen-input', () => verifyChanges(before, { ...after, inputs: sha('other') }, []))
  reject('undocumented-change', () => verifyChanges(before, after, []))
  reject('common-template', () => verifyChanges(before, after, [{ path: file, before: before.scripts[file], after: scripts[file] }]))
  reject('preclaim-common-source', () => commonSources({ scripts: { 'b5-templates': sha('old') } }, after))
  reject('source-mismatch', () => verifyChanges(before, { ...after, source: sha('other') }, []))
  reject('source-missing', () => verifyChanges(before, { ...after, scripts: {}, source: sha('{}') }, []))
  const meter = evidenceMeter(m3EvidenceLimits.worker - m3EvidenceLimits.reserve, m3EvidenceLimits.reserve)
  meter.charge(m3EvidenceLimits.worker - m3EvidenceLimits.reserve)
  reject('worker-overflow', () => meter.charge(1))
  meter.charge(m3EvidenceLimits.reserve, 'reserve')
  reject('reserve-overflow', () => meter.charge(1, 'reserve'))
  return passed
}
