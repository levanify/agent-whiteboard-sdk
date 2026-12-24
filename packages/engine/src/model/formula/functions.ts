import type { Cell, Node } from './parse.ts'
import { compared, Fault, finite, joinedText, type Known, numberOf, type Raw, tidy, truthOf } from './value.ts'

/** What a formula can see of its table. */
export interface Sheet {
  readonly cell: (at: Cell) => Known
  readonly range: (from: Cell, to: Cell) => readonly Raw[] | Fault
}
const isFault = (value: unknown): value is Fault => value instanceof Fault
/** All of them, or the first fault among them. */
function every<T>(values: readonly (T | Fault)[]): readonly T[] | Fault {
  return values.find(isFault) ?? (values as readonly T[])
}
interface Given {
  readonly value: Raw
  /** In a cell, words are words. Written into the formula itself, "12" is meant as a number. */
  readonly isCell: boolean
}
function givenTo(inside: readonly Node[], sheet: Sheet): readonly Given[] | Fault {
  const all = every(
    inside.map((node): readonly Given[] | Fault => {
      if (node.kind === 'range') {
        const values = sheet.range(node.from, node.to)
        return isFault(values) ? values : values.map((value) => ({ value, isCell: true }))
      }
      const value = workOut(node, sheet)
      return isFault(value) ? value : [{ value, isCell: node.kind === 'cell' }]
    }),
  )
  return isFault(all) ? all : all.flat()
}
const numbersIn = (given: readonly Given[]): readonly number[] | Fault =>
  every(given.flatMap(({ value, isCell }) => (isCell ? (typeof value === 'number' ? value : []) : [numberOf(value)])))
const over = (work: (numbers: readonly number[]) => Known) => (given: readonly Given[]) => {
  const numbers = numbersIn(given)
  return isFault(numbers) ? numbers : work(numbers)
}
const sum = (numbers: readonly number[]): number => numbers.reduce((all, one) => all + one, 0)
const truths = (work: (all: readonly boolean[]) => boolean) => (given: readonly Given[]) => {
  const all = every(
    given.flatMap(({ value, isCell }) =>
      isCell && (value === null || typeof value === 'string') ? [] : [truthOf(value)],
    ),
  )
  return isFault(all) ? all : all.length === 0 ? new Fault('Nothing to check') : work(all)
}
/** Halves go away from zero. 1.005 has two decimals more for a reader than for a computer, so the digits are moved. */
function rounded(n: number, places: number): number {
  const [digits = '', power = '0'] = String(Math.abs(tidy(n))).split('e'),
    moved = Math.round(Number(`${digits}e${Number(power) + places}`)),
    [whole = '', more = '0'] = String(moved).split('e')
  if (!Number.isFinite(moved)) return n
  return Math.sign(n) * Number(`${whole}e${Number(more) - places}`)
}
interface Work {
  readonly least: number
  readonly most: number
  readonly work: (given: readonly Given[]) => Known
}
const many = (work: Work['work']): Work => ({ least: 1, most: 255, work })
const functions: Readonly<Record<string, Work>> = {
  SUM: many(over((numbers) => finite(sum(numbers)))),
  AVERAGE: many(
    over((numbers) => (numbers.length === 0 ? new Fault('No numbers') : finite(sum(numbers) / numbers.length))),
  ),
  MIN: many(over((numbers) => numbers.reduce((least, one) => Math.min(least, one), numbers[0] ?? 0))),
  MAX: many(over((numbers) => numbers.reduce((most, one) => Math.max(most, one), numbers[0] ?? 0))),
  COUNT: many((given) => given.filter(({ value }) => typeof value === 'number').length),
  COUNTA: many((given) => given.filter(({ value }) => value !== null && value !== '').length),
  ROUND: {
    ...{ least: 1, most: 2 },
    work: ([{ value } = nothing, { value: to } = nothing]) => {
      const n = numberOf(value),
        places = numberOf(to)
      if (isFault(n) || isFault(places)) return isFault(n) ? n : places
      return finite(rounded(n, Math.max(-15, Math.min(15, Math.trunc(places)))))
    },
  },
  ABS: {
    ...{ least: 1, most: 1 },
    work: ([{ value } = nothing]) => {
      const n = numberOf(value)
      return isFault(n) ? n : Math.abs(n)
    },
  },
  AND: many(truths((all) => all.every((one) => one))),
  OR: many(truths((all) => all.some((one) => one))),
  CONCAT: many((given) => joinedText(given.map(({ value }) => value))),
}
const nothing: Given = { value: null, isCell: false }
export const functionNames: readonly string[] = [...Object.keys(functions), 'IF']

function called(name: string, inside: readonly Node[], sheet: Sheet): Known {
  const needs = (text: string) => new Fault(`${name} needs ${text}`)
  if (name === 'IF') {
    const [check, yes, no] = inside
    if (check === undefined || yes === undefined || inside.length > 3) return needs('2 or 3 values')
    const value = workOut(check, sheet),
      isTrue = isFault(value) ? value : truthOf(value)
    if (isFault(isTrue)) return isTrue
    const chosen = isTrue ? yes : no
    return chosen === undefined ? null : workOut(chosen, sheet)
  }
  const known = Object.hasOwn(functions, name) ? functions[name] : undefined
  if (known === undefined) return new Fault(`No function ${name.slice(0, 20)}`)
  const { least, most, work } = known
  if (inside.length < least || inside.length > most)
    return needs(most > 2 ? 'a value' : least === most ? '1 value' : `${least} or ${most} values`)
  if (most <= 2 && inside.some(({ kind }) => kind === 'range')) return needs('one cell')
  const given = givenTo(inside, sheet)
  return isFault(given) ? given : work(given)
}
function signed(sign: string, left: Raw, right: Raw): Known {
  if (sign === '&') return joinedText([left, right])
  const order = compared(left, right)
  switch (sign) {
    case '=':
      return order === 0
    case '<>':
      return order !== 0
    case '<':
      return order < 0
    case '>':
      return order > 0
    case '<=':
      return order <= 0
    case '>=':
      return order >= 0
  }
  const [a, b] = [numberOf(left), numberOf(right)]
  if (isFault(a) || isFault(b)) return isFault(a) ? a : b
  switch (sign) {
    case '+':
      return finite(a + b)
    case '-':
      return finite(a - b)
    case '*':
      return finite(a * b)
    case '/':
      return b === 0 ? new Fault('Divided by 0') : finite(a / b)
    default:
      return a === 0 && b < 0 ? new Fault('Divided by 0') : finite(a ** b)
  }
}
export function workOut(node: Node, sheet: Sheet): Known {
  switch (node.kind) {
    case 'value':
      return node.value
    case 'cell':
      return sheet.cell(node.at)
    case 'range':
      return new Fault('A range needs SUM')
    case 'call':
      return called(node.name, node.inside, sheet)
    case 'sign': {
      const left = workOut(node.left, sheet)
      if (isFault(left)) return left
      const right = workOut(node.right, sheet)
      return isFault(right) ? right : signed(node.sign, left, right)
    }
  }
}
