import { isRefusal, type Viewport, viewport } from '@agent-whiteboard/engine'
import type { Step } from '../controls/model.ts'
import { phrase } from '../language/phrase.ts'
import type { OwnNote } from '../private-writing.ts'
import type { Ready } from './aiming.ts'
import type { Tip } from './chart-editor.tsx'
import { type Chosen, nothing, type Point } from './chosen.ts'
import type { MenuPlace } from './context-menu.tsx'
import type { LineWords } from './line-words.ts'
import type { Over } from './over-canvas.tsx'
import { type Brush, firstBrush } from './pens.ts'
import type { Cropping } from './picture-steps.ts'
import type { Placing } from './placing.ts'
import type { Tab } from './properties.tsx'
import type { Camera, Size } from './sight.ts'
import type { Form } from './steps.ts'
import type { Range } from './table-range.ts'
import type { Tool } from './tools.ts'

/** The list that is open to choose from by a name. */
export type Finding = 'actions' | 'frames' | 'lines'
/** The chosen cells of the one table that is chosen. */
export interface Cells {
  readonly table: string
  readonly range: Range
}
/** A place that somebody pointed at to comment on. */
export interface Remark extends Point {
  /** The line that was chosen then. */
  readonly on: string | undefined
  readonly at: string
}
/** All that the editor of one board knows and the board itself does not. */
export interface Model {
  /** Where the board is seen from, and how large the canvas is. */
  readonly sight: Camera
  readonly size: Size
  readonly chosen: Chosen
  readonly cells: Cells | undefined
  /** Each press adds to the choice. */
  readonly adds: boolean

  readonly tool: Tool
  readonly keepsTool: boolean
  /** What is in the hand while drawing. */
  readonly pens: Brush
  /** The press of a pen that took the tool by itself, so that its stroke starts there. */
  readonly contact: PointerEvent | undefined
  /** What the tool `ready` puts down. */
  readonly ready: Ready | undefined
  readonly holdsSpace: boolean
  readonly grid: boolean
  /** The last press was with a finger. */
  readonly touches: boolean
  readonly presenting: boolean

  /** The frame that is written on. */
  readonly writing: string | undefined
  /** The label of a line that is written. */
  readonly line: LineWords | undefined
  /** A new text. The board gets it with its first words, and without any it was never there. */
  readonly draft: Placing | undefined
  /** The private note that is written, as it was before. */
  readonly secret: OwnNote | undefined
  /** The note that the last paste made from a text. */
  readonly pasted: string | undefined
  readonly crop: Cropping | undefined

  readonly panel: boolean
  readonly tab: Tab
  /** Where the next comment goes. Without it that is what is chosen, or the middle of the view. */
  readonly remark: Remark | undefined
  readonly branch: string | undefined
  /** What was refused. The same words twice are two refusals, and a screen reader has to read both. */
  readonly wrong: { readonly says: string; readonly turn: number } | undefined
  readonly over: Over
  readonly showsMap: boolean
  readonly menu: MenuPlace | undefined
  readonly showsShortcuts: boolean
  readonly finding: Finding | undefined
  readonly form: Form | undefined
  readonly tip: Tip | undefined
}

/** What has to be done outside the model. */
export type Command =
  /** For a screen reader. */
  | { readonly _tag: 'Say'; readonly words: string; readonly topic: string }
  /** Tells the page around the editor what is chosen. */
  | { readonly _tag: 'TellChosen'; readonly ids: Chosen }
  /** Gives the focus to the first of these in the editor, once it is there. */
  | { readonly _tag: 'Focus'; readonly on: string }
  | { readonly _tag: 'FocusCanvas' }
  | { readonly _tag: 'FocusFind' }
  | { readonly _tag: 'KeepMap'; readonly shows: boolean }
  | { readonly _tag: 'StopFollowing' }
export type Change = Step<Model, Command>

/** What is known when the editor opens. */
export interface Start {
  /** What a link leads to. */
  readonly destination: string | undefined
  readonly isLost: boolean
  readonly center: Point
  readonly touches: boolean
  /** Fingers can touch this screen, so a pen is for drawing. Elsewhere it is a kind of mouse. */
  readonly hasFingers: boolean
  readonly panel: boolean
  readonly showsMap: boolean
}
export const begin = ({ destination, isLost, center, touches, hasFingers, panel, showsMap }: Start): Model => ({
  sight: { center, zoom: 1 },
  size: { width: 1, height: 1 },
  chosen: destination === undefined ? nothing : new Set([destination]),
  cells: undefined,
  adds: false,
  tool: 'select',
  keepsTool: false,
  pens: { ...firstBrush, atOnce: hasFingers },
  contact: undefined,
  ready: undefined,
  holdsSpace: false,
  grid: false,
  touches,
  presenting: false,
  writing: undefined,
  line: undefined,
  draft: undefined,
  secret: undefined,
  pasted: undefined,
  crop: undefined,
  panel,
  tab: 'properties',
  remark: undefined,
  branch: undefined,
  wrong: isLost ? { says: phrase('What this link leads to is no longer on the board'), turn: 0 } : undefined,
  over: undefined,
  showsMap,
  menu: undefined,
  showsShortcuts: false,
  finding: undefined,
  form: undefined,
  tip: undefined,
})

/** The view of the board from where the model looks, or the start if there is nowhere to look from. */
export function viewOf({ sight, size }: Pick<Model, 'sight' | 'size'>): Viewport {
  const camera = viewport({ ...sight, ...size })
  if (!isRefusal(camera)) return camera
  const start = viewport({ center: { x: 0, y: 0 }, zoom: 1, width: 1, height: 1 })
  if (isRefusal(start)) throw new Error(start.message)
  return start
}
/** The model with other words for what was refused, or none. */
export const refusing = (model: Model, says: string | undefined): Model =>
  says === undefined
    ? model.wrong === undefined
      ? model
      : { ...model, wrong: undefined }
    : { ...model, wrong: { says, turn: (model.wrong?.turn ?? 0) + 1 } }
