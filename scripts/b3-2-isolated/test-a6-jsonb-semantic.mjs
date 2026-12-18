// Synthetic parser fixtures, independent of the J input and PG output channel.
import { JSONB_LIMITS, jsonbSemanticKey } from './a6-jsonb-semantic.mjs'
import { SINGLE, PAIR, goldenQuery } from './a6-jsonb-golden-templates.mjs'

let stage = 'INIT'
let checks = 0
let negatives = 0
function check(ok) {
  if (ok !== true) throw new Error('E_TEST')
  checks++
}

function reject(expected, run) {
  try {
    run()
  } catch (error) {
    check(error instanceof Error && error.message === expected
      && Reflect.ownKeys(error).every(name => name === 'message' || name === 'stack'))
    negatives++
    return
  }
  throw new Error('E_MISSING_REJECTION')
}

const key = (text, limits) => jsonbSemanticKey(Buffer.from(text), limits)
const same = (a, b) => key(a).equals(key(b))
function invalid(category, values) {
  for (const value of values) reject(category, () => key(value))
}

function encoding() {
  stage = 'KEYS'
  check(jsonbSemanticKey(null) === null)
  for (const [text, hex] of [
    ['null', '00'], ['false', '01'], ['true', '02'], ['-0.00', '0300000000013000000000'],
    ['1.23', '030100000003313233fffffffe'], ['-1200', '030200000002313200000002'],
    ['""', '0400000000'], ['"é"', '0400000002c3a9'],
    ['[false,true,null]', '0500000003010200'],
    ['{"b":false,"aa":true}', '060000000200000002616102000000016201'],
    ['{"𐀀":[],"":{}}', '060000000200000003ee8080060000000000000004f09080800500000000'],
  ]) check(key(text).equals(Buffer.from(hex, 'hex')))
  check(!same('1', '"1"') && !same('1', 'true') && !same('null', '"null"'))
  check(!same('["ab","c"]', '["a","bc"]') && !same('[1,2]', '[2,1]'))
  check(!same('{"a":1}', '{"a":"1"}') && !same('{}', '[]'))
  check(same('{"b":[1.0],"a":true}', '{"a":true,"b":[1]}'))
  check(same('{"a":{"b":true},"\\u0061":[false]}', '{"a":[false]}'))
  check(same('{"__proto__":1,"__proto__":2}', '{"__proto__":2}'))
  check(same('"\\ud83d\\ude00"', '"😀"') && same('"\\uFEFF"', '"\uFEFF"'))
  check(!same('"é"', '"e\\u0301"') && !same('{"é":1}', '{"e\\u0301":1}'))
  check(same('"\\b\\f\\n\\r\\t\\/\\\\\\""', '"\\u0008\\u000c\\u000a\\u000d\\u0009\\u002f\\u005c\\u0022"'))
  const input = Buffer.from(' \t\r\n{"b":1.00,"a":"忆"}\n')
  const original = Buffer.from(input)
  const first = jsonbSemanticKey(input)
  check(first.equals(jsonbSemanticKey(input)))
  first.fill(0)
  check(input.equals(original) && !first.equals(jsonbSemanticKey(input)))
}

function numbers() {
  stage = 'DECIMAL'
  for (const value of ['1.0', '1.00', '1e0', '0.0100E+02', '100000e-5']) check(same(value, '1'))
  for (const value of ['-0', '-0.00', '0e-16383', '0e1073741823']) check(same(value, '0'))
  check(same('-0.012300', '-123e-4') && !same('1', '-1'))
  check(!same('9007199254740992', '9007199254740993'))
  check(!same('0.123456789012345678901', '0.123456789012345678902'))
  check(key('9'.repeat(131072)).readUInt32BE(2) === 131072)
  check(key('1' + '0'.repeat(131070) + '1').readUInt32BE(2) === 131072)
  check(key('0.' + '1'.repeat(16383)).readInt32BE(16389) === -16383)
  check(same('1e131071', '1' + '0'.repeat(131071)))
  check(same('1e-16383', '0.' + '0'.repeat(16382) + '1'))
  check(same('1e+' + '0'.repeat(50000) + '2', '100'))
  check(same('0.1e131072', '1e131071'))
  invalid('E_JSON_NUM', [
    '9'.repeat(131073), '0.' + '1'.repeat(16384), '1.' + '0'.repeat(16384),
    '1e131072', '1e-16384', '0e-16384', '0e1073741824', '0e-1073741824',
    '1e' + '9'.repeat(200000), '-9.1e-16383', '-10e131071',
  ])
}

function malformed() {
  stage = 'MALFORMED'
  invalid('E_JSON_SYNTAX', [
    '', ' ', '01', '-01', '+1', '.5', '1.', '-', '1e', '1e+', 'NaN', 'Infinity', '-Infinity',
    '[1,]', '[,]', '[0 1]', '["x"', '[}', '{"x":1,}', '{1:2}', '{"a" true}', 'true false',
    'nullx', '\uFEFF1', '\u00a01', 'TRUE', '"\\x"', '"\\u1b"', '"\\uZZZZ"', '"\n"', '"\\', '"',
    '{"private-marker":[1,]}',
  ])
  invalid('E_JSON_NUL', ['"\\u0000"', '"\0"', '{"\\u0000":1}'])
  invalid('E_JSON_HIGH_SURROGATE', ['"\\ud800"', '"\\ud800\\u0001"', '{"\\udbff":0}'])
  invalid('E_JSON_LOW_SURROGATE', ['"\\udfff"', '"\\udc00\\ud800"'])
  for (const hex of ['ff', '22c08022', '22eda08022', '22f490808022', '22e282']) {
    reject('E_UTF8', () => jsonbSemanticKey(Buffer.from(hex, 'hex')))
  }
  for (const value of [undefined, true, '1', 1n, {}, new Uint8Array()]) {
    reject('E_SCHEMA', () => jsonbSemanticKey(value))
  }
}

function resources() {
  stage = 'DEPTH'
  check(JSONB_LIMITS.depth === 16374)
  for (const [open, close, count] of [
    ['[', ']', 16374], ['{"a":', '}', 16374], ['[{"a":', '}]', 8187], ['{"a":[', ']}', 8187],
  ]) {
    const text = open.repeat(count) + '0' + close.repeat(count)
    check(key(text).length === 11 + (open === '[' ? 5 : open === '{"a":' ? 10 : 15) * count)
    invalid('E_JSON_DEPTH', ['[' + text + ']', '{"a":' + text + '}'])
  }
  stage = 'BUDGET'
  // The final space fills the input budget without adding a key byte.
  const arrayPrefix = '[' + '0,'.repeat(524286)
  const array = arrayPrefix + '0] '
  const overKeyBudget = arrayPrefix + '11]'
  const object = '{' + '"":0,'.repeat(209714) + '"":0}'
  check(JSONB_LIMITS.inputBytes === 1048576 && array.length === 1048576
    && overKeyBudget.length === array.length && object.length === 1048576)
  const encoded = key(array)
  check(key('0').length === 11 && key('11').length === 12)
  check(encoded.readUInt32BE(1) === 524287 && encoded.length === 5767162)
  check(JSONB_LIMITS.arrayElements === 524287 && JSONB_LIMITS.nodes === 524288
    && JSONB_LIMITS.objectKeys === 209715 && JSONB_LIMITS.keyBytes === encoded.length)
  check(same(object, '{"":0}'))
  invalid('E_LIMIT_BYTES', [overKeyBudget, array + ' ', object + ' '])
  check(key('[0,0]', { nodes: 3, arrayElements: 2, keyBytes: 27, depth: 1 }).length === 27)
  check(key('"忆"', { inputBytes: 5 }).length === 8)
  for (const [text, limit, code] of [
    ['"忆"', { inputBytes: 4 }, 'E_LIMIT_BYTES'], ['[0,0]', { keyBytes: 26 }, 'E_LIMIT_BYTES'],
    ['[0,0]', { nodes: 2 }, 'E_LIMIT_NODES'], ['[[0],0]', { arrayElements: 2 }, 'E_LIMIT_ELEMENTS'],
    ['{"a":0,"a":1}', { objectKeys: 1 }, 'E_LIMIT_KEYS'], ['{"a":{"b":0}}', { objectKeys: 1 }, 'E_LIMIT_KEYS'],
    ['{"":0,"":1}', { keyBytes: 34 }, 'E_LIMIT_BYTES'], ['[{}]', { depth: 1 }, 'E_JSON_DEPTH'],
    ['0', { depth: 16375 }, 'E_SCHEMA'], ['0', { nodes: -1 }, 'E_SCHEMA'],
    ['0', { unknown: 0 }, 'E_SCHEMA'], ['0', null, 'E_SCHEMA'],
  ]) reject(code, () => key(text, limit))
}

function templates() {
  stage = 'TEMPLATES'
  const pair = [null, 'null']
  const query = goldenQuery(PAIR, [pair], 'T')
  pair[0] = 'changed'
  check(query.text === PAIR && query.values.length === 1 && query.values[0][0] === null)
  check(goldenQuery(SINGLE, ['null'], 'T').values[0] === 'null')
  for (const [sql, params, state = 'T'] of [
    ['unregistered-marker', ['private-marker']], [SINGLE + ' ', ['1']], [PAIR, [['1', '2']], 'I'],
    [SINGLE, ['1'], 'E'], [SINGLE, []], [SINGLE, ['1', '2']], [PAIR, ['1', '2']],
    [PAIR, [['1']]], [PAIR, [['1', '2', '3']]], [PAIR, [[false, '1']]], [SINGLE, [undefined]],
    [SINGLE, [{ toPostgres() { throw new Error('private-marker') } }]], [SINGLE, ['\0']],
    [SINGLE, ['\ud800']], [SINGLE, ['忆'.repeat(349526)]],
  ]) reject('E_TEMPLATE', () => goldenQuery(sql, params, state))
}

try {
  encoding()
  numbers()
  malformed()
  resources()
  templates()
  console.log('A6 JSONB PASS', checks, 'checks,', negatives, 'fixed rejections')
} catch {
  console.error('A6 JSONB FAIL', stage, 'E_TEST')
  process.exitCode = 1
}
