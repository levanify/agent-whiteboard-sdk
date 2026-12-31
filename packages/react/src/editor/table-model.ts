import { cellName as nameOfCell } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'
import { names, type Range } from './table-range.ts'

type Spot = Range['at']
interface Draft {
  /** The cell that it is for. */
  readonly at: Spot
  readonly text: string
  /** What was in the cell when writing in it began. Somebody else can write there too. */
  readonly was: string
  readonly since: number
}
/** The name of a cell that a press put into a formula, which grows to a range while the pointer moves on. */
export interface Naming {
  /** What stands around the name. It stays the same, so a move that comes before the last one is drawn does no harm. */
  readonly before: string
  readonly after: string
  readonly row: number
  readonly column: number
}
/** An edge or a grip of the table in the hand. */
export interface Pull {
  readonly what: 'width' | 'height' | 'moveColumn' | 'moveRow'
  readonly id: string
  readonly from: number
  readonly by: number
}
/** What happens in a table while somebody works in its cells. */
export interface Model {
  readonly draft: Draft | undefined
  /** Words that the board did not take. */
  readonly stranded: string | undefined
  readonly naming: Naming | undefined
  /** The cell with the formula that was just written. */
  readonly result: Spot | undefined
  readonly pull: Pull | undefined
}
export type Command =
  /** Words that are nowhere but here, so that nobody closes the page on them. Nothing once they are safe. */
  | { readonly _tag: 'Remember'; readonly text: string | undefined }
  | { readonly _tag: 'Fill'; readonly at: Spot; readonly text: string; readonly since: number }
  | { readonly _tag: 'Finish'; readonly pull: Pull }
/** The chosen cell, and what is in it now. */
interface Cell {
  readonly at: Spot
  readonly value: string
}
interface Messages {
  readonly Began: Cell & { readonly revision: number }
  readonly Written: Cell & { readonly revision: number; readonly text: string }
  readonly Left: Cell
  readonly Named: Cell & { readonly revision: number; readonly text: string; readonly naming: Naming }
  readonly NamingEnded: Plain
  readonly Kept: Cell
  readonly Filled: { readonly at: Spot; readonly text: string }
  readonly Refused: { readonly text: string }
  /** Other cells are chosen, straight from writing in one or not. */
  readonly Moved: { readonly wrote: boolean }
  readonly PullBegan: { readonly pull: Pull }
  readonly PullMoved: { readonly to: number }
  readonly PullEnded: Plain
  readonly PullLeft: Plain
  readonly LostWritten: { readonly text: string }
  readonly LostLeft: Plain
}
export type Message = MessageOf<Messages>
export const isWritingIn = ({ draft }: Pick<Model, 'draft'>, { row, column }: Spot): boolean =>
  draft !== undefined && draft.at.row === row && draft.at.column === column
/** The formula with the names of the first cell and the one that the pointer is on. */
export function withRange({ before, after, row, column }: Naming, to: Pick<Naming, 'row' | 'column'>): string {
  const [one, last] = [nameOfCell(column, row), nameOfCell(to.column, to.row)]
  return `${before}${one === last ? one : `${one}:${last}`}${after}`
}
const remember = (text: string | undefined): Command => ({ _tag: 'Remember', text })
const writing = (model: Model, { at, value, revision, text }: Messages['Written']): readonly [Model, Command[]] => {
  const begun = model.draft !== undefined && isWritingIn(model, at) ? model.draft : { was: value, since: revision },
    draft = { at, text, was: begun.was, since: begun.since }
  return [{ ...model, draft, naming: undefined, result: undefined }, [remember(text === value ? undefined : text)]]
}
const settled = (model: Model): Model => ({ ...model, draft: undefined, naming: undefined, result: undefined })

export const begin = (): Model => ({
  ...{ draft: undefined, stranded: undefined, naming: undefined },
  ...{ result: undefined, pull: undefined },
})
export const update = updating<Model, Command, Messages>({
  Began: (model, { at, value, revision }) => [
    { ...model, draft: { at, text: value, was: value, since: revision } },
    [],
  ],
  Written: writing,
  Left: (model) => [settled(model), [remember(undefined)]],
  Named(model, message) {
    const [next, commands] = writing(model, message)
    return [{ ...next, naming: message.naming }, commands]
  },
  NamingEnded: (model) => [model.naming === undefined ? model : { ...model, naming: undefined }, []],
  Kept(model, { at, value }) {
    const { draft } = model
    if (draft === undefined || !isWritingIn(model, at)) return [model, []]
    const { text, was, since } = draft,
      isSame = text === value || text === was || (at.row === names && text.trim() === '')
    return [settled(model), [remember(undefined), ...(isSame ? [] : [{ _tag: 'Fill' as const, at, text, since }])]]
  },
  Filled: (model, { at, text }) => [text.startsWith('=') ? { ...model, result: at } : model, []],
  Refused: (model, { text }) => [{ ...model, stranded: text }, [remember(text)]],
  // What a formula gives is said once, with the step away from it.
  Moved: (model, { wrote }) => [wrote || model.result === undefined ? model : { ...model, result: undefined }, []],
  PullBegan: (model, { pull }) => [{ ...model, pull }, []],
  PullMoved: (model, { to }) => [
    model.pull === undefined ? model : { ...model, pull: { ...model.pull, by: to - model.pull.from } },
    [],
  ],
  PullEnded: (model) => [
    model.pull === undefined ? model : { ...model, pull: undefined },
    model.pull === undefined ? [] : [{ _tag: 'Finish', pull: model.pull }],
  ],
  PullLeft: (model) => [model.pull === undefined ? model : { ...model, pull: undefined }, []],
  LostWritten: (model, { text }) => [{ ...model, draft: undefined, stranded: text }, [remember(text)]],
  LostLeft: (model) => [{ ...model, draft: undefined, stranded: undefined }, [remember(undefined)]],
})
