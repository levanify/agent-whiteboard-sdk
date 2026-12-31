import { Schema } from 'effect'
import { listOf, type NonEmpty, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { roomForTags } from '../layout/card.ts'
import { ancestry, Board, type BoardReader, type Frame, type FrameId, frame, heldBy } from './frame.ts'
import { kanbanOf, laid } from './kanban.ts'
import { differing, isAt, patched, row, rowsAround, update } from './rework.ts'
import { objectId } from './spatial-index.ts'
import { colour } from './style.ts'
import { mostTags, type Tag, tagName } from './tag.ts'

/** The colour that a tag has on a frame before and after. Null is for a tag that is not on it. */
const step = record({ id: objectId, name: tagName, before: Schema.NullOr(colour), after: Schema.NullOr(colour) })
export const retag = record({
  kind: Schema.Literal('tags'),
  steps: Schema.Array(step).check(Schema.isMinLength(1), Schema.isMaxLength(20_000)).annotate({ readOnly: true }),
  /** On the way back: how the cards were before they made room, for a kanban that nobody changed since. */
  room: Schema.optional(record({ rows: listOf(row), moved: listOf(update) })),
})
type Retag = typeof retag.Type

const isAsLeft = (state: BoardReader, { rows, moved }: NonNullable<Retag['room']>): boolean =>
  moved.every((one) => isAt(state.frames.get(one.id), one)) &&
  JSON.stringify(
    rowsAround(
      state,
      rows.map(({ id }) => id),
    ),
  ) === JSON.stringify(rows)
const colourOn = (item: Frame, name: string) => item.tags?.find((tag) => tag.name === name)?.colour ?? null
const framesIn = ({ steps }: Retag) => new Set(steps.map(({ id }) => id))

/**
 * The frames that are different with these tags. A card gets as much higher as its tags need and its kanban makes room
 * for it. That is worked out from the board as it is, so that two people can tag the same card at the same moment.
 */
function retagged(state: BoardReader, { steps, room }: Retag): ReadonlyMap<FrameId, Frame> {
  if (room !== undefined && isAsLeft(state, room))
    return new Map(
      room.moved.flatMap(({ id, after }) => {
        const item = state.frames.get(id)
        return item === undefined ? [] : [[id, patched(item, after)] as const]
      }),
    )
  const after = new Map<FrameId, Frame>()
  for (const { id, name, after: colour } of steps) {
    const item = after.get(id) ?? state.frames.get(id)
    if (item === undefined) throw new Error('Missing checked frame')
    const { tags = [], ...rest } = item,
      others: readonly Tag[] = tags.filter((tag) => tag.name !== name),
      next = colour === null ? others : [...others, { name, colour }]
    after.set(id, mustBe(frame, next.length === 0 ? rest : { ...rest, tags: next }))
  }
  const grown = [...after.values()].filter((item) => {
    const before = state.frames.get(item.id),
      height = before === undefined ? 0 : item.height + roomForTags(item) - roomForTags(before)
    if (height === item.height || height <= 0) return false
    after.set(item.id, mustBe(frame, { ...item, height }))
    return true
  })
  const seated = grown.filter(({ id }) => kanbanOf(state, id) !== undefined)
  if (seated.length === 0) return after
  const next = new Board('', [...state.frames.values()])
  for (const item of after.values()) next.put(item)
  for (const { id } of seated) {
    const kanban = kanbanOf(next, id)
    for (const item of kanban === undefined ? [] : laid(kanban)) {
      next.put(item)
      if (JSON.stringify(state.frames.get(item.id)) !== JSON.stringify(item)) after.set(item.id, item)
    }
  }
  return after
}

export function checkRetag(state: BoardReader, edit: Retag) {
  if (new Set(edit.steps.map(({ id, name }) => JSON.stringify([id, name]))).size !== edit.steps.length)
    return refuse('invalid', 'Name each tag once for each frame')
  for (const id of framesIn(edit)) {
    const chain = ancestry(state, id),
      item = state.frames.get(id)
    if (isRefusal(chain)) return chain
    const held = heldBy(chain)
    if (held !== undefined) return held
    const mine = edit.steps.filter((one) => one.id === id)
    if (item === undefined || mine.some(({ name, before }) => colourOn(item, name) !== before))
      return refuse('changed_since', 'Read the current tags before changing them')
    const more = mine.reduce((sum, { before, after }) => sum + Number(after !== null) - Number(before !== null), 0)
    if ((item.tags?.length ?? 0) + more > mostTags) return refuse('invalid', `A frame holds at most ${mostTags} tags`)
  }
  return heldBy([...retagged(state, edit).values()])
}
/** One place for each tag, so that two people can put different ones on one frame. */
export function retagTouches(state: BoardReader, edit: Retag): NonEmpty<Touch> {
  const touches = edit.steps.map(
    ({ id, name }): Touch => ({ writes: placeFrom(`${id}/tags/${encodeURIComponent(name)}`), what: 'content' }),
  )
  for (const id of framesIn(edit)) {
    touches.push({ uses: placeFrom(`${id}/kind`), what: 'content' })
    const chain = ancestry(state, id)
    if (!isRefusal(chain))
      for (const item of chain)
        touches.push(
          { uses: placeFrom(`${item.id}/locked`), what: 'content' },
          { uses: placeFrom(`${item.id}/parent`), what: 'content' },
        )
  }
  const [first, ...rest] = touches
  if (first === undefined) throw new Error('Missing checked tag')
  return [first, ...rest]
}
export function applyRetag(state: Board, edit: Retag): Retag {
  const moved: (typeof update.Type)[] = []
  for (const item of retagged(state, edit).values()) {
    const now = state.frames.get(item.id),
      made = now && differing(now, item)
    if (made !== undefined) moved.push(mustBe(update, { id: item.id, before: made.after, after: made.before }))
    state.put(item)
  }
  const back = edit.steps.map(({ before, after, ...step }) => ({ ...step, before: after, after: before }))
  // Tags that took no room only come off again.
  return moved.every(({ before }) => Object.keys(before).join() === 'tags')
    ? { kind: 'tags', steps: back }
    : mustBe(retag, {
        kind: 'tags',
        steps: back,
        room: {
          rows: rowsAround(
            state,
            moved.map(({ id }) => id),
          ),
          moved,
        },
      })
}
