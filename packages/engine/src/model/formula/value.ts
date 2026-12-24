export type Raw = number | string | boolean | null
/** Why there is no result, in the few words that a cell has room for. */
export class Fault {
  readonly says: string
  /** The cell that it comes from, if that is another one. */
  readonly from: string | undefined
  constructor(says: string, from?: string) {
    this.says = says
    this.from = from
  }
}
export type Known = Raw | Fault
export const longestText = 2000

/** 0.1 + 0.2 is 0.3 for a reader, so the last digit that a computer keeps is left out. */
export const tidy = (n: number): number => Number(n.toPrecision(15)) + 0
export function finite(n: number): Known {
  if (Number.isNaN(n)) return new Fault('Not a number')
  return Number.isFinite(n) ? tidy(n) : new Fault('Too large a number')
}
export function numberOf(value: Raw): number | Fault {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === null) return 0
  return /^\s*[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\s*$/.test(value) &&
    Number.isFinite(Number(value))
    ? Number(value)
    : new Fault('Not a number')
}
export const textOf = (value: Raw): string =>
  value === null ? '' : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value)
export function truthOf(value: Raw): boolean | Fault {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === null) return false
  const word = value.trim().toUpperCase()
  return word === 'TRUE' ? true : word === 'FALSE' ? false : new Fault('Not true or false')
}
export function joinedText(values: readonly Raw[]): string | Fault {
  let all = ''
  for (const value of values) {
    all += textOf(value)
    if (all.length > longestText) return new Fault('Too long a text')
  }
  return all
}
/** Numbers come before words, and words before TRUE and FALSE. Capitals do not matter. */
export function compared(a: Raw, b: Raw): number {
  const ofKind = (value: Raw, other: Raw): number | string | boolean =>
    value ?? (typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0)
  const [left, right] = [ofKind(a, b), ofKind(b, a)],
    order = ['number', 'string', 'boolean']
  if (typeof left !== typeof right) return order.indexOf(typeof left) - order.indexOf(typeof right)
  const plain = (value: number | string | boolean) =>
    typeof value === 'string' ? value.toLowerCase() : typeof value === 'number' ? tidy(value) : Number(value)
  const [x, y] = [plain(left), plain(right)]
  return x < y ? -1 : x > y ? 1 : 0
}
