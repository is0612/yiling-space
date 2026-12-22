import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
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
    requireEvidence(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/u.test(part) && !part.endsWith('.'))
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
