// 5B-3 §7.2. Input is a Reader field (UTF-8 jsonb::text bytes or SQL NULL).
// Only the derived node key is returned. SQL NULL has no JSON node.
import { isUtf8 } from 'node:buffer'
import { RAW_LIMIT } from './a6-snapshot-codec.mjs'

// A6_DEPTH_CALIBRATION and J CALIBRATION, PG 16.15 Alpine, linux/amd64, stack 2MB.
const MAX_EXPONENT = 1073741823n
const MAX_INTEGER_DIGITS = 131072n
const MAX_SCALE = 16383n

// Dense compact fixtures give upper bounds even without PG output whitespace.
// n one-digit elements occupy 2n+1 bytes. Each encodes to 11 bytes, plus
// the 5-byte array header and one possible extra digit. An empty name and
// one-digit value cost at least 5 bytes per member including separators.
const elements = Math.floor((RAW_LIMIT - 1) / 2)
export const JSONB_LIMITS = Object.freeze({
  inputBytes: RAW_LIMIT,
  depth: 16374,
  nodes: elements + 1,
  objectKeys: Math.floor((RAW_LIMIT - 1) / 5),
  arrayElements: elements,
  keyBytes: 5 + 11 * elements + (RAW_LIMIT - 1) % 2,
})

function syntax(ok) {
  if (!ok) throw new Error('E_JSON_SYNTAX')
}

function numeric(ok) {
  if (!ok) throw new Error('E_JSON_NUM')
}

// The optional budget can only tighten the frozen ceilings.
function budget(overrides) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new Error('E_SCHEMA')
  const limits = { ...JSONB_LIMITS }
  for (const [name, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(limits, name) || !Number.isSafeInteger(value) || value < 0 || value > limits[name]) {
      throw new Error('E_SCHEMA')
    }
    limits[name] = value
  }
  return limits
}

function decimal(match) {
  const [, minus, integer, fraction = '', exponentSign, exponentDigits = ''] = match
  const magnitude = exponentDigits.replace(/^0+/, '')
  numeric(magnitude.length <= 10)
  const shift = BigInt(magnitude || '0')
  numeric(shift <= MAX_EXPONENT)
  const scale = BigInt(fraction.length) - (exponentSign === '-' ? -shift : shift)
  // PG stores the display scale, including trailing zeroes, even for zero.
  numeric(scale <= MAX_SCALE)
  const digits = (integer + fraction).replace(/^0+/, '')
  numeric(!digits || BigInt(digits.length) - scale <= MAX_INTEGER_DIGITS)
  let end = digits.length
  while (end && digits[end - 1] === '0') end--
  const coefficient = digits.slice(0, end) || '0'
  const exponent = digits ? BigInt(digits.length - coefficient.length) - scale : 0n
  const key = Buffer.alloc(10 + coefficient.length)
  key[0] = 3
  key[1] = !digits ? 0 : minus ? 2 : 1
  key.writeUInt32BE(coefficient.length, 2)
  key.write(coefficient, 6, 'ascii')
  // Exact two's-complement i32be after the numeric bounds above.
  key.write(BigInt.asUintN(32, exponent).toString(16).padStart(8, '0'), 6 + coefficient.length, 'hex')
  return key
}

const escapes = new Map([
  ['"', '"'], ['\\', '\\'], ['/', '/'], ['b', '\b'], ['f', '\f'], ['n', '\n'], ['r', '\r'], ['t', '\t'],
])

function parse(text, limits) {
  const number = /(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?)(\d+))?/y
  const stack = []
  const singleDigits = new Map()
  let pos = 0
  let size = 0
  let nodes = 0
  let keys = 0
  let items = 0

  function charge(length) {
    size += length
    if (size > limits.keyBytes) throw new Error('E_LIMIT_BYTES')
  }
  function space() {
    while (text[pos] === ' ' || text[pos] === '\n' || text[pos] === '\r' || text[pos] === '\t') pos++
  }
  function hexUnit() {
    const hex = text.slice(pos, pos + 4)
    syntax(/^[\da-fA-F]{4}$/u.test(hex))
    pos += 4
    return parseInt(hex, 16)
  }
  function unicode() {
    const high = hexUnit()
    if (!high) throw new Error('E_JSON_NUL')
    if (high >= 0xdc00 && high <= 0xdfff) throw new Error('E_JSON_LOW_SURROGATE')
    if (high < 0xd800 || high > 0xdbff) return String.fromCharCode(high)
    if (!text.startsWith('\\u', pos)) throw new Error('E_JSON_HIGH_SURROGATE')
    pos += 2
    const low = hexUnit()
    if (low < 0xdc00 || low > 0xdfff) throw new Error('E_JSON_HIGH_SURROGATE')
    return String.fromCharCode(high, low)
  }
  function string() {
    syntax(text[pos++] === '"')
    let start = pos
    const parts = []
    while (text[pos] !== '"') {
      if (text.charCodeAt(pos) === 0) throw new Error('E_JSON_NUL')
      syntax(text.charCodeAt(pos) >= 32)
      if (text[pos++] !== '\\') continue
      parts.push(text.slice(start, pos - 1))
      const escape = text[pos++]
      syntax(escape === 'u' || escapes.has(escape))
      parts.push(escape === 'u' ? unicode() : escapes.get(escape))
      start = pos
    }
    parts.push(text.slice(start, pos++))
    return parts.join('')
  }
  function member(parent) {
    if (parent.tag === 5) {
      if (++items > limits.arrayElements) throw new Error('E_LIMIT_ELEMENTS')
      return
    }
    if (++keys > limits.objectKeys) throw new Error('E_LIMIT_KEYS')
    parent.name = string()
    charge(4 + Buffer.byteLength(parent.name))
    space()
    syntax(text[pos++] === ':')
    space()
  }
  function scalar() {
    if (text[pos] === '"') {
      const value = string()
      const length = Buffer.byteLength(value)
      const key = Buffer.alloc(5 + length)
      key[0] = 4
      key.writeUInt32BE(length, 1)
      key.write(value, 5)
      return key
    }
    if (text.startsWith('null', pos)) { pos += 4; return Buffer.from([0]) }
    if (text.startsWith('false', pos)) { pos += 5; return Buffer.from([1]) }
    if (text.startsWith('true', pos)) { pos += 4; return Buffer.from([2]) }
    number.lastIndex = pos
    const match = number.exec(text)
    syntax(match)
    pos = number.lastIndex
    if (match[0].length === 1) {
      if (!singleDigits.has(match[0])) singleDigits.set(match[0], decimal(match))
      return singleDigits.get(match[0])
    }
    return decimal(match)
  }

  space()
  for (;;) {
    if (++nodes > limits.nodes) throw new Error('E_LIMIT_NODES')
    const c = text[pos]
    let node
    if (c === '[' || c === '{') {
      if (stack.length >= limits.depth) throw new Error('E_JSON_DEPTH')
      charge(5)
      node = c === '[' ? { tag: 5, end: ']', children: [] } : { tag: 6, end: '}', children: new Map() }
      pos++
      space()
      if (text[pos] !== node.end) {
        stack.push(node)
        member(node)
        continue
      }
      pos++
    } else {
      node = scalar()
      charge(node.length)
    }

    // Complete as many enclosing containers as possible without recursion.
    for (;;) {
      space()
      if (!stack.length) {
        syntax(pos === text.length)
        return { root: node, size }
      }
      const parent = stack.at(-1)
      if (parent.tag === 5) parent.children.push(node)
      else parent.children.set(parent.name, node) // last decoded name wins
      if (text[pos] === parent.end) {
        pos++
        node = stack.pop()
        continue
      }
      syntax(text[pos++] === ',')
      space()
      member(parent)
      break
    }
  }
}

// Write once, avoiding repeated subtree concatenation at the depth limit.
function encode({ root, size }) {
  const output = Buffer.alloc(size)
  const pending = [root]
  let offset = 0
  while (pending.length) {
    const node = pending.pop()
    if (Buffer.isBuffer(node)) {
      offset += node.copy(output, offset)
      continue
    }
    const { tag, children } = node
    output[offset++] = tag
    if (tag === 5) {
      offset = output.writeUInt32BE(children.length, offset)
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i])
    } else {
      offset = output.writeUInt32BE(children.size, offset)
      const entries = Array.from(children, ([name, child]) => [Buffer.from(name), child])
      entries.sort(([a], [b]) => Buffer.compare(a, b))
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, value] = entries[i]
        const length = Buffer.alloc(4)
        length.writeUInt32BE(key.length)
        pending.push(value, key, length)
      }
    }
  }
  // Discarded duplicates were also charged against the resource budget.
  return output.subarray(0, offset)
}

export function jsonbSemanticKey(bytes, overrides = {}) {
  if (bytes === null) return null
  if (!Buffer.isBuffer(bytes)) throw new Error('E_SCHEMA')
  const limits = budget(overrides)
  if (bytes.length > limits.inputBytes) throw new Error('E_LIMIT_BYTES')
  if (!isUtf8(bytes)) throw new Error('E_UTF8')
  return encode(parse(bytes.toString('utf8'), limits))
}
