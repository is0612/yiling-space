import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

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

export function claimM2(source, inputs) {
  checkRoot()
  const approvals = safePath(root, 'approvals', true)
  // Retain consumed approvals. Only a verified, sealed previous attempt may be
  // excluded from the one-candidate check. An incomplete claim blocks admission.
  const evidence = safePath(root, 'evidence', true)
  const existing = new Set(readdirSync(evidence))
  const candidates = readdirSync(approvals).filter(n => /^M2-[a-f0-9]{32}\.json$/u.test(n)).filter(name => {
    const prior = name.slice(0, -5)
    if (!existing.has(prior)) return true
    const dir = safePath(evidence, prior + '/M2', true)
    const bytes = readFileSync(safePath(dir, 'manifest.json'))
    const manifest = JSON.parse(bytes)
    requireEvidence(manifest.batch === prior && manifest.stage === 'M2' &&
      manifest.approval === sha(readFileSync(safePath(approvals, name))) &&
      readFileSync(safePath(dir, 'manifest.json.sha256'), 'utf8') === sha(bytes) + '  manifest.json\n')
    return false
  })
  if (candidates.length !== 1) throw new Error('E_ADMIT')
  const raw = readFileSync(safePath(approvals, candidates[0]))
  const record = JSON.parse(raw)
  validateApproval(record, source, inputs, Date.now())
  const { batch, m1Batch } = record
  requireEvidence(candidates[0] === batch + '.json' && record.upstream === upstream && record.budget === budget &&
    /^M1-[a-f0-9]{32}$/u.test(m1Batch))
  const receipt = name => readFileSync(safePath(root, 'receipts/' + name + '.json'))
  requireEvidence(sha(receipt('X4-M2-4ebc8550-b888-406a-9250-2abeba7da199')) === budget)
  const signed = receipt(m1Batch + '-acceptance')
  const acceptance = JSON.parse(signed)
  requireEvidence(sha(signed) === record.acceptance && acceptance.batch === m1Batch &&
    acceptance.manifestSha256 === upstream && acceptance.formalAcceptance === true &&
    acceptance.independentReview === 'passed' && acceptance.approvedBy === 'project-owner')
  const m1 = verifyM1Archive(m1Batch, upstream)
  requireEvidence(acceptance.transferSha256 === m1.transfer && record.d7Parent === m1.scripts['b5-observer'])
  validateApproval(record, source, inputs, Date.now())
  requireEvidence(readFileSync(safePath(approvals, candidates[0])).equals(raw))
  // The permanent exclusive parent consumes the batch even on a failed run.
  const parent = path.join(safePath(root, 'evidence', true), batch)
  mkdirSync(parent, { mode: 0o700 })
  const dir = path.join(parent, 'M2')
  mkdirSync(dir, { mode: 0o700 })
  return { batch, dir, m1, upstream, approval: sha(raw), budget, expires: Date.parse(record.expires) }
}

export function exclusive(file, bytes) {
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
}

export function sealM2(claim, identity, status) {
  const { batch, dir, upstream, approval, budget } = claim
  const files = inventory(dir).sort().map(name => {
    const b = readFileSync(safePath(dir, name))
    return { path: name, bytes: b.length, sha256: sha(b), purpose: name.split('/')[0] }
  })
  const bytes = Buffer.from(JSON.stringify({ batch, stage: 'M2', status, upstream, approval, budget, identity, files }))
  exclusive(path.join(dir, 'manifest.json'), bytes)
  const digest = sha(bytes)
  exclusive(path.join(dir, 'manifest.json.sha256'), digest + '  manifest.json\n')
  requireEvidence(sha(readFileSync(safePath(dir, 'manifest.json'))) === digest)
  for (const f of files) requireEvidence(sha(readFileSync(safePath(dir, f.path))) === f.sha256)
  requireEvidence(inventory(dir).length === files.length + 2)
  return digest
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
