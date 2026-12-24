import { perLanguage, phrase } from '../language/phrase.ts'
export interface Pen {
  readonly name: string
  readonly colour: string
  readonly width: number
  readonly highlighter: boolean
}
/** What is in the hand while drawing. Each pen keeps the colour and width it was given last. */
export interface Brush {
  readonly pens: readonly Pen[]
  readonly chosen: number
  readonly erases: boolean
  /** Turns a clear stroke into the shape it was meant to be. */
  readonly shapes: boolean
  /** Only a stylus draws, and touch moves the board. Set by itself when a stylus is first seen. */
  readonly stylus: boolean
  /** A stylus draws while no tool is out. Not after somebody took the arrow by hand, so that it can also choose. */
  readonly atOnce: boolean
}
/** What is in the hand until somebody chooses. */
export const finePen: Pen = perLanguage(() => ({
  name: phrase('Pen'),
  colour: '#192738',
  width: 3,
  highlighter: false,
}))
export const firstBrush: Brush = perLanguage(() => ({
  pens: [
    finePen,
    { name: phrase('Marker'), colour: '#c92a3b', width: 8, highlighter: false },
    { name: phrase('Highlighter'), colour: '#ffd43b', width: 24, highlighter: true },
  ],
  chosen: 0,
  erases: false,
  shapes: false,
  stylus: false,
  atOnce: false,
}))
export const penOf = (brush: Brush): Pen => brush.pens[brush.chosen] ?? finePen
export const withPen = (brush: Brush, change: Partial<Pen>): Brush => ({
  ...brush,
  pens: brush.pens.map((pen, index) => (index === brush.chosen ? { ...pen, ...change } : pen)),
})
export const penChoices = perLanguage(
  () =>
    ({
      ink: {
        colours: ['#192738', '#c92a3b', '#1f5eff', '#11734a', '#d9730d', '#7048c6'],
        widths: [
          [phrase('Thin'), 3],
          [phrase('Medium'), 8],
          [phrase('Thick'), 16],
        ],
      },
      highlighter: {
        colours: ['#ffd43b', '#69db7c', '#66d9e8', '#faa2c1', '#ffa94d', '#b197fc'],
        widths: [
          [phrase('Thin'), 14],
          [phrase('Medium'), 24],
          [phrase('Thick'), 40],
        ],
      },
    }) as const,
)
