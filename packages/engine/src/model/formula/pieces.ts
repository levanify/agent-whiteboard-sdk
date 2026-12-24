export type Kind = 'space' | 'words' | 'held' | 'gone' | 'cell' | 'number' | 'name' | 'sign' | 'other'
export interface Piece {
  readonly kind: Kind
  readonly text: string
}
const parts: readonly (readonly [Kind, string])[] = [
  ['space', String.raw`\s+`],
  ['words', '"(?:[^"]|"")*"'],
  // A cell by the IDs of its column and its row, which is how a formula is kept.
  ['held', String.raw`\{\$?c_[0-9A-Za-z]+ \$?r_[0-9A-Za-z]+\}`],
  ['gone', '#REF!'],
  ['cell', String.raw`\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,5}(?![\w.(])`],
  ['number', String.raw`(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?`],
  ['name', String.raw`[A-Za-z_][\w.]*`],
  ['sign', '<=|>=|<>|[-+*/^&%=<>(),;:]'],
  ['other', String.raw`[\s\S]`],
]
const pattern = new RegExp(parts.map(([kind, shape]) => `(?<${kind}>${shape})`).join('|'), 'gu')

/** The formula in parts, with nothing left out: put together they are the same text again. */
export const piecesOf = (text: string): readonly Piece[] =>
  Array.from(text.matchAll(pattern), ({ 0: whole, groups = {} }) => ({
    kind: parts.find(([kind]) => groups[kind] !== undefined)?.[0] ?? 'other',
    text: whole,
  }))
