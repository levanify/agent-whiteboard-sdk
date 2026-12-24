import type { Preset } from '../../model/shape.ts'

export interface Drawn {
  readonly preset: Preset
  readonly flipX?: true
  /** What of the shape in the text is not to be seen. */
  readonly lost?: string
}
const ring = 'The second line around a step'
/** Brackets around the words of a step. The longer openings first, because they begin with a shorter one. */
export const brackets: readonly (readonly [open: string, close: string, drawn: Drawn])[] = [
  ['(((', ')))', { preset: 'ellipse', lost: ring }],
  ['([', '])', { preset: 'terminator' }],
  ['[(', ')]', { preset: 'cylinder' }],
  ['[[', ']]', { preset: 'subprocess' }],
  ['((', '))', { preset: 'ellipse' }],
  ['(-', '-)', { preset: 'ellipse' }],
  ['{{', '}}', { preset: 'hexagon' }],
  ['[/', '/]', { preset: 'parallelogram' }],
  ['[/', '\\]', { preset: 'trapezoid' }],
  ['[\\', '\\]', { preset: 'parallelogram', flipX: true }],
  ['[\\', '/]', { preset: 'manualOperation' }],
  ['[', ']', { preset: 'rect' }],
  ['(', ')', { preset: 'rounded' }],
  ['{', '}', { preset: 'diamond' }],
  ['>', ']', { preset: 'step' }],
]
/** The names in A@{ shape: … }. */
const names: Readonly<Record<string, string>> = {
  rect: 'rect rectangle proc process div-rect div-proc divided-process divided-rectangle tag-rect tag-proc tagged-process tagged-rectangle st-rect procs processes stacked-rectangle',
  rounded: 'rounded event',
  terminator: 'stadium pill terminal',
  subprocess:
    'subproc subprocess subroutine fr-rect framed-rectangle lin-rect lin-proc lined-process lined-rectangle shaded-process',
  cylinder: 'cyl cylinder database db lin-cyl disk lined-cylinder',
  ellipse:
    'circle circ dbl-circ double-circle fr-circ framed-circle stop f-circ filled-circle junction sm-circ small-circle start ellipse',
  diamond: 'diam diamond decision question',
  hexagon: 'hex hexagon prepare',
  parallelogram: 'lean-r lean-right in-out lean-l lean-left out-in',
  trapezoid: 'trap-b trapezoid trapezoid-bottom priority',
  manualOperation: 'trap-t inv-trapezoid trapezoid-top manual',
  document: 'doc document lin-doc lined-document tag-doc tagged-document',
  documents: 'docs documents st-doc stacked-document',
  step: 'odd',
  card: 'card notch-rect notched-rectangle',
  collate: 'hourglass collate',
  delay: 'delay half-rounded-rectangle',
  storedData: 'bow-rect bow-tie-rectangle stored-data h-cyl das horizontal-cylinder',
  display: 'curv-trap curved-trapezoid display',
  triangle: 'tri triangle extract',
  merge: 'flip-tri flipped-triangle manual-file',
  internalStorage: 'win-pane window-pane internal-storage',
  manualInput: 'sl-rect sloped-rectangle manual-input',
  pentagon: 'notch-pent notched-pentagon loop-limit',
  summing: 'cross-circ crossed-circle summary',
  tape: 'flag paper-tape',
  cloud: 'cloud',
  text: 'text',
  note: 'brace comment brace-l brace-r braces',
}
const byName = new Map(
  Object.entries(names).flatMap(([preset, all]) => all.split(' ').map((name) => [name, preset as Preset])),
)
const isFlipped = new Set(['lean-l', 'lean-left', 'out-in']),
  hasMore = new Set(
    'dbl-circ double-circle fr-circ framed-circle stop div-rect div-proc divided-process divided-rectangle st-rect procs processes stacked-rectangle lin-cyl disk lined-cylinder lin-doc lined-document tag-doc tagged-document tag-rect tag-proc tagged-process tagged-rectangle'.split(
      ' ',
    ),
  )
export function namedShape(name: string): Drawn {
  const preset = byName.get(name)
  if (preset === undefined) return { preset: 'rect', lost: `The shape ${name.slice(0, 40)}, drawn as a rectangle` }
  return {
    preset,
    ...(isFlipped.has(name) && { flipX: true }),
    ...(hasMore.has(name) && { lost: `The extra lines of the shape ${name}` }),
  }
}
