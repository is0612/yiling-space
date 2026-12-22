import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync, mkdirSync, writeFileSync, statfsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'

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

export function verifyReplay(dir, m1, observerHash) {
  const read = id => readFileSync(safePath(dir, id + '/record.json'))
  const index = JSON.parse(read('index')), reg = JSON.parse(read('registration'))
  requireEvidence(!index.first && index.batch === reg.batch && reg.scripts['b5-observer'] === observerHash &&
    reg.scripts['b5-templates'] === m1.scripts['b5-templates'] &&
    JSON.stringify(reg.environment) === JSON.stringify(m1.environment) &&
    JSON.stringify(reg.registration) === JSON.stringify(m1.registration) && index.files.length === 610 &&
    index.files[0].id === 'registration' && inventory(dir).length === 611)
  for (const [i, f] of index.files.entries()) {
    const raw = read(f.id)
    requireEvidence(sha(raw) === f.sha256 && raw.length === f.bytes)
    if (!i) continue
    const v = JSON.parse(raw), spec = m1.registration[i - 1]
    requireEvidence(f.id === spec.id && v.id === f.id && v.actual === spec.expected && v.trigger === true &&
      v.cleaned === true && !v.first && v.registration.sha256 === index.files[0].sha256 && v.log.every(e => e.released))
  }
}
