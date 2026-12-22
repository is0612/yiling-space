// M2 only. Each invocation binds one isolated instance, never a caller-supplied SQL string.
import { createHash, randomUUID } from 'node:crypto'
import { admission, plan } from './b5-templates.mjs'
import { frozenStatements, managementTemplates } from './b5-source.mjs'
import { goldenQuery, SINGLE, PAIR } from './a6-jsonb-golden-templates.mjs'
import { jsonbSemanticKey } from './a6-jsonb-semantic.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')
const issued = new Set()
function requireStep(ok) {
  if (!ok) throw new Error('E_ASSERT')
}

const mirror = ['B6-6', 'B15-19', 'B22-41', 'B227-236', 'B310-310', 'B311-311', 'B319-319']
const catalogs = ['CAT_attributes', 'CAT_labels', 'CAT_locale', 'CAT_mirrorRelations', 'CAT_mirrorFunctions',
  'CAT_mirrorTriggers', 'TR', 'CK', 'IX', 'ACL', 'PR']

// M0 §§10, 12.4. The index is in frozen dispatch order, not source line order.
export function managementPrograms(instance, schema, reader) {
  requireStep(['001', '002', '003', '004'].includes(instance) && typeof schema === 'string' &&
    typeof reader === 'string' && /^a6_[a-f0-9]{32}$/u.test(schema) && /^r6_[a-f0-9]{32}$/u.test(reader))
  const dict = managementTemplates(), statements = frozenStatements(), ids = [...statements.keys()]
  const full = instance === '001'
  const acl = [...dict.keys()].filter(id => id.startsWith('acl.'))
  const directory = [...catalogs, 'ACL:reader', 'PR:reader', ...acl]
  requireStep(directory.length === 23 && ids[65] === 'D39-42' && ids[100] === 'D645-661' &&
    ids[121] === 'D406-414' && ids[122] === 'R329-413' && ids[253] === 'R249-249')
  const readers = Array.from({ length: 9 }, (_, i) => i + 1)
  const bounded = list => list.flatMap(id => ['SET', 'RESET'].includes(statements.get(id).tag) ? ['BD', id, 'BD'] : [id])
  const build = ['B', 'BD', 'NS', 'NR', 'BD', 'RT', 'BD', 'PATH0', 'PUB', 'GSL',
    ...full ? ids.slice(0, 65) : mirror, 'D39-42', 'EMPTY', ...full ? bounded(ids.slice(253, 255)) : [],
    ...ids.slice(66, 100), ...full ? ids.slice(100, 121) : [], 'D406-414',
    ...full ? bounded(ids.slice(122, 253).concat(ids.slice(255))) : [],
    ...readers.flatMap(i => ['F' + i, 'N' + i]), ...directory, 'C']
  const start = ['B', 'BD', 'RT', 'BD']
  function program(purpose, body, count) {
    const tokens = [...admission.split(' '), ...body]
    requireStep(body.length === count)
    let role = 'L', state = 'I'
    return Object.freeze(tokens.map((token, i) => {
      const [id, target] = token.split(':')
      const source = statements.get(id)
      const spec = source ? { id, sql: source.sql, hash: source.digest, roles: source.role, states: 'TT',
        terminal: source.tag, types: Object.freeze([]) } : dict.get(id)
      requireStep(spec && spec.states[0] === state && (spec.roles === 'ALL' || spec.roles.includes(role)) &&
        spec.hash === sha(spec.sql) && spec.types.length <= 1)
      const sql = spec.sql.replace(/\bs0\b/gu, schema).replace(/\br0\b/gu, reader)
      const params = spec.types.length ? [target === 'reader' ? reader : schema] : []
      const step = Object.freeze({ ...spec, canonical: spec.hash, hash: sha(sql), sql, schema,
        params: Object.freeze(params), scenario: instance, purpose, build: 'original', role, login: 'L',
        token, ordinal: i + 1, before: state, after: spec.states[1], savepoint: null, error: null,
        notices: Object.freeze([]), next: tokens[i + 1] ?? null })
      state = step.after
      if (id === 'RT' || sql === 'SET LOCAL ROLE b3_2_table_owner;') role = 'T'
      if (sql === 'SET LOCAL ROLE b3_2_writer;') role = 'W'
      if (sql === 'RESET ROLE;' || state === 'I') role = 'L'
      return step
    }))
  }
  return Object.freeze({ build: program('build', build, full ? 368 : 96),
    catalog: full ? program('directory', [...start, ...directory, 'C'], 28) : null,
    cleanup: program('cleanup', [...start, ...readers.map(i => 'Y' + i), 'DR', 'ABSENT', ...acl, 'C'], 26) })
}

export function probePrograms(instance, schema, proofRelationOid) {
  requireStep(/^00[234]$/u.test(instance) && typeof instance === 'string' &&
    typeof schema === 'string' && /^a6_[a-f0-9]{32}$/u.test(schema))
  const n = Number(instance) - 1
  const { writers, verifier } = plan('probe' + n, 'original', proofRelationOid)
  const bind = (steps, proof) => Object.freeze(steps.map(step => {
    requireStep(step.login === 'L' && !step.notices.length && step.hash === sha(step.sql))
    const sql = step.sql.replace(/\bs0\./gu, schema + '.')
    const params = [...step.params]
    if (step.id === 'PH' || step.id === 'PP') {
      requireStep(proof && step.types[0] === 'uuid')
      params[0] = proof
    }
    return Object.freeze({ ...step, schema, canonical: step.hash, hash: sha(sql), sql, params: Object.freeze(params) })
  }))
  const programs = writers.map(steps => {
    const proof = randomUUID()
    requireStep(!issued.has(proof) && steps.filter(s => s.id === 'PH').length === 1)
    issued.add(proof)
    return bind(steps, proof)
  })
  requireStep(programs.reduce((sum, w) => sum + w.length, verifier.length) === [97, 110, 158][n - 1])
  return Object.freeze({ writers: Object.freeze(programs), verifier: bind(verifier) })
}

// Fixed pairs from test-a6-jsonb-golden L35–54. The legacy worker is not imported.
const pairs = [
  ['J01', '1.0', '1', true], ['J02', '1.00', '1e0', true],
  ['J03', '9007199254740992', '9007199254740993', false],
  ['J04', '0.123456789012345678901', '0.123456789012345678902', false],
  ['J05', '{"a":1,"b":2}', '{"b":2,"a":1}', true], ['J06', '[1,2]', '[2,1]', false],
  ['J07', '{"a":1,"a":2}', '{"a":2}', true], ['J08', '{"a":1,"\\u0061":2}', '{"a":2}', true],
  ['J09', '"é"', '"e\\u0301"', false], ['J10', '-0', '0', true], ['J11', 'null', 'null', true],
  ['J12', 'true', '1', false], ['J13', '{"a":[{"b":1}]}', '{"a":[{"b":1.0}]}', true],
  ['J14', '{"a":1}', '{"a":"1"}', false], ['J_SQL_NULL', null, 'null', null],
  ['J_SURROGATE_PAIR', '"\\uD83D\\uDE00"', '"😀"', true],
  ['J_SIGN', '-0.012300', '-123e-4', true], ['J_SCALE', '12300e-4', '1.23', true],
]
const arrayItem = value => value === null ? 'NULL' : '"' + value.replace(/["\\]/gu, '\\$&') + '"'
const semantic = value => jsonbSemanticKey(value === null ? null : Buffer.from(value))

export function goldenProgram() {
  const dict = managementTemplates(), steps = []
  function append(id, params = [], sample = null) {
    const spec = dict.get(id)
    requireStep((spec.roles === 'ALL' || spec.roles.includes('L')) && spec.types.length === params.length &&
      spec.states[0] === (steps.at(-1)?.after ?? 'I'))
    steps.push({ ...spec, canonical: spec.hash, purpose: 'J', scenario: 'catalog', build: 'original',
      token: id, ordinal: steps.length + 1, login: 'L', role: 'L', before: spec.states[0], after: spec.states[1],
      params: Object.freeze(params), notices: Object.freeze([]), error: null, savepoint: null, sample })
  }
  for (const id of admission.split(' ')) append(id)
  for (const [sample, left, right] of pairs) {
    for (const value of [left, right, [left, right]]) {
      const pair = Array.isArray(value), id = pair ? 'JPAIR' : 'JSINGLE'
      const query = goldenQuery(pair ? PAIR : SINGLE, [value], 'T')
      requireStep(query.text === dict.get(id).sql)
      append('JB')
      append('JR')
      // Bind the canonical text[] representation as one text parameter on both wire paths.
      append(id, [pair ? '{' + value.map(arrayItem).join(',') + '}' : value], sample)
      append('C')
    }
  }
  requireStep(steps.length === 229 && steps.at(-1).after === 'I')
  return Object.freeze(steps.map((s, i) => Object.freeze({ ...s, next: steps[i + 1]?.id ?? null })))
}

export function goldenResults() {
  let index = 0
  const singles = []
  return {
    accept(step, { rows, fields }) {
      if (step.id === 'JR') {
        requireStep(rows.length === 1 && rows[0].length === 1 && rows[0][0] === 'on')
        return
      }
      if (!step.sample) return
      const [id, left, right, expected] = pairs[index]
      const types = step.id === 'JSINGLE' ? [25] : [25, 25, 16]
      requireStep(step.sample === id && rows.length === 1 && rows[0].length === types.length &&
        fields.length === types.length && fields.every((f, i) => f.dataTypeID === types[i] && f.format === 'text'))
      const [x, y, equal] = rows[0]
      if (step.id === 'JSINGLE') {
        const input = singles.length ? right : left
        requireStep(singles.length < 2 && (input === null ? x === null : semantic(input).equals(semantic(x))))
        singles.push(x)
        return
      }
      requireStep(step.id === 'JPAIR' && singles.length === 2 && x === singles[0] && y === singles[1] &&
        equal === (expected === null ? null : expected ? 't' : 'f') &&
        (expected === null ? x === null && semantic(y).equals(Buffer.from([0])) : semantic(x).equals(semantic(y)) === expected))
      singles.length = 0
      index++
    },
    finish() { requireStep(index === pairs.length && !singles.length) },
  }
}
