// The two J queries always bind exactly one parameter, including the text[] pair.
export const SINGLE = 'SELECT $1::jsonb::text'
export const PAIR = 'SELECT a::text, b::text, a = b FROM (SELECT ($1::text[])[1]::jsonb AS a, ($1::text[])[2]::jsonb AS b) AS pair'

function input(value) {
  return value === null || (typeof value === 'string' && value.isWellFormed()
    && !value.includes('\0') && Buffer.byteLength(value) <= 1024 * 1024)
}

export function goldenQuery(sql, parameters, state) {
  if (state !== 'T' || !Array.isArray(parameters) || parameters.length !== 1) throw new Error('E_TEMPLATE')
  const value = parameters[0]
  if (sql === SINGLE && input(value)) return { text: SINGLE, values: [value], rowMode: 'array' }
  if (sql === PAIR && Array.isArray(value) && value.length === 2) {
    const [left, right] = [value[0], value[1]]
    if (input(left) && input(right)) return { text: PAIR, values: [[left, right]], rowMode: 'array' }
  }
  throw new Error('E_TEMPLATE')
}
