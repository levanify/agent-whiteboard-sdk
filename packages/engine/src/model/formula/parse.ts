import { type Piece, piecesOf } from './pieces.ts'
import { heldCell } from './references.ts'
import { Fault, finite, type Raw } from './value.ts'

export interface Cell {
  readonly column: string
  readonly row: string
}
export type Node =
  | { readonly kind: 'value'; readonly value: Raw | Fault }
  | { readonly kind: 'cell'; readonly at: Cell }
  | { readonly kind: 'range'; readonly from: Cell; readonly to: Cell }
  | { readonly kind: 'call'; readonly name: string; readonly inside: readonly Node[] }
  | { readonly kind: 'sign'; readonly sign: string; readonly left: Node; readonly right: Node }

const deepest = 60,
  mostSteps = 1000
const compares = ['=', '<>', '<', '>', '<=', '>=']
/** From what is worked out last to what is worked out first. */
const levels = [compares, ['&'], ['+', '-'], ['*', '/'], ['^']] as const
const value = (value: Raw | Fault): Node => ({ kind: 'value', value })
const unreadable = () => new Fault('Not a formula')

class Reader {
  readonly #pieces: readonly Piece[]
  #at = 0
  #deep = 0
  #steps = 0
  #fault: Fault | undefined
  constructor(text: string) {
    this.#pieces = piecesOf(text).filter(({ kind }) => kind !== 'space')
  }
  all(): Node {
    const node = this.#level(0)
    if (this.#at < this.#pieces.length) this.#fail(unreadable())
    return this.#fault === undefined ? node : value(this.#fault)
  }
  #fail(fault: Fault): Node {
    this.#fault ??= fault
    this.#at = this.#pieces.length + 1
    return value(fault)
  }
  #takes(...signs: readonly string[]): string | undefined {
    const piece = this.#pieces[this.#at]
    if (piece?.kind !== 'sign' || !signs.includes(piece.text)) return undefined
    this.#at++
    return piece.text
  }
  #level(level: number): Node {
    const signs = levels[level]
    if (signs === undefined) return this.#signed()
    let left = this.#level(level + 1)
    for (let sign = this.#takes(...signs); sign !== undefined; sign = this.#takes(...signs))
      left =
        ++this.#steps > mostSteps
          ? this.#fail(new Fault('Too long a formula'))
          : { kind: 'sign', sign, left, right: this.#level(level + 1) }
    return left
  }
  #signed(): Node {
    let isNegative = false,
      isSigned = false
    for (let sign = this.#takes('-', '+'); sign !== undefined; sign = this.#takes('-', '+')) {
      isSigned = true
      if (sign === '-') isNegative = !isNegative
    }
    let node = this.#one()
    while (this.#takes('%') !== undefined)
      node =
        ++this.#steps > mostSteps
          ? this.#fail(new Fault('Too long a formula'))
          : { kind: 'sign', sign: '/', left: node, right: value(100) }
    return isSigned ? { kind: 'sign', sign: '*', left: value(isNegative ? -1 : 1), right: node } : node
  }
  #one(): Node {
    const piece = this.#pieces[this.#at++]
    if (piece === undefined) return this.#fail(unreadable())
    switch (piece.kind) {
      case 'number':
        return value(finite(Number(piece.text)))
      case 'words':
        return value(piece.text.slice(1, -1).replaceAll('""', '"'))
      case 'gone':
        return this.#fail(new Fault('Cell is gone'))
      case 'cell':
        return this.#fail(new Fault(`No cell ${piece.text}`))
      case 'held':
        return this.#cell(heldCell(piece.text))
      case 'name':
        return this.#called(piece.text.toUpperCase())
      case 'sign':
        return piece.text === '(' ? this.#nested(() => this.#closed(this.#level(0))) : this.#fail(unreadable())
      default:
        return this.#fail(unreadable())
    }
  }
  #cell(from: Cell): Node {
    if (this.#takes(':') === undefined) return { kind: 'cell', at: from }
    const piece = this.#pieces[this.#at++]
    if (piece?.kind === 'held') return { kind: 'range', from, to: heldCell(piece.text) }
    if (piece?.kind === 'cell') return this.#fail(new Fault(`No cell ${piece.text}`))
    return this.#fail(piece?.kind === 'gone' ? new Fault('Cell is gone') : unreadable())
  }
  #closed(node: Node): Node {
    return this.#takes(')') === undefined ? this.#fail(new Fault('A bracket is missing')) : node
  }
  #nested(read: () => Node): Node {
    if (++this.#deep > deepest) return this.#fail(new Fault('Too many brackets'))
    const node = read()
    this.#deep--
    return node
  }
  #called(name: string): Node {
    if (this.#takes('(') === undefined)
      return name === 'TRUE' || name === 'FALSE' ? value(name === 'TRUE') : this.#fail(new Fault(`What is ${name}?`))
    return this.#nested(() => {
      const inside: Node[] = []
      if (this.#takes(')') !== undefined) return { kind: 'call', name, inside }
      do inside.push(this.#level(0))
      while (this.#takes(',', ';') !== undefined)
      return this.#closed({ kind: 'call', name, inside })
    })
  }
}
/** Reads what comes after the "=". What cannot be read is a value too: the fault that the cell shows. */
export const parse = (formula: string): Node => new Reader(formula.replace(/^\s*=/, '')).all()
