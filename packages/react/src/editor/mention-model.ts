import type { Member } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'

/** A comment that is being written, with the list of people behind an @. */
export interface Model {
  readonly text: string
  readonly cursor: number
  /** The place in the list of people. */
  readonly at: number
  /** The list was closed for this word. */
  readonly isShut: boolean
}
export type Command = { readonly _tag: 'PutCursor'; readonly at: number }
interface Messages {
  readonly Typed: { readonly text: string; readonly cursor: number }
  readonly CursorMoved: { readonly cursor: number }
  readonly Stepped: { readonly by: 1 | -1; readonly members: readonly Member[] }
  readonly Mentioned: { readonly name: string }
  readonly ListShut: Plain
  readonly Sent: Plain
}
export type Message = MessageOf<Messages>
const mostOffered = 6
/** The @word that is being written just before the cursor. */
const asking = /(?:^|[^\p{L}\p{N}_])@([^@\n]{0,60})$/u
const begunIn = ({ text, cursor, isShut }: Model): string | undefined =>
  isShut ? undefined : asking.exec(text.slice(0, cursor))?.[1]?.toLowerCase()

/** Who can be meant by the word at the cursor, and the one of them that Enter takes. */
export function offeredIn(
  model: Model,
  members: readonly Member[],
): { readonly offered: readonly Member[]; readonly chosen: Member | undefined } {
  const begun = begunIn(model)
  if (begun === undefined) return { offered: [], chosen: undefined }
  const offered = members.filter(({ name }) => name.toLowerCase().startsWith(begun)).slice(0, mostOffered)
  return { offered, chosen: offered[Math.min(model.at, offered.length - 1)] }
}
export const begin = (text: string): Model => ({ text, cursor: 0, at: 0, isShut: false })
export const update = updating<Model, Command, Messages>({
  Typed: (_model, { text, cursor }) => [{ ...begin(text), cursor }, []],
  CursorMoved: (model, { cursor }) => [model.cursor === cursor ? model : { ...model, cursor }, []],
  Stepped(model, { by, members }) {
    const { length } = offeredIn(model, members).offered
    return [length === 0 ? model : { ...model, at: (model.at + by + length) % length }, []]
  },
  Mentioned(model, { name }) {
    const { text, cursor } = model,
      before = `${text.slice(0, cursor - (begunIn(model)?.length ?? 0))}${name} `
    return [
      { ...model, text: before + text.slice(cursor), cursor: before.length, at: 0 },
      [{ _tag: 'PutCursor', at: before.length }],
    ]
  },
  ListShut: (model) => [{ ...model, isShut: true }, []],
  Sent: (model) => [{ ...model, text: '' }, []],
})
