import { z } from 'zod'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, type Frame, frame } from '../../model/frame.ts'
import { slideOrder, speakerNotes } from '../../model/slide.ts'
import { objectId } from '../../model/spatial-index.ts'

const place = slideOrder.nullable()
const script = record({ notes: speakerNotes.nullable(), staged: z.boolean() })
export const newOrder = record({
  kind: z.literal('order'),
  moves: z
    .array(record({ id: objectId, before: place, after: place }))
    .min(1)
    .readonly(),
})
export const newScript = record({ kind: z.literal('script'), id: objectId, before: script, after: script })
const slideChange = z.discriminatedUnion('kind', [newOrder, newScript])
type SlideChange = z.output<typeof slideChange>

export const scriptOf = (item: Frame) => ({ notes: item.speakerNotes ?? null, staged: item.staged ?? false })

function check(state: BoardReader, change: SlideChange) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  const stale = () => refuse('changed_since', 'The slides changed in the meantime. Look at them again first')
  for (const one of change.kind === 'order' ? change.moves : [change]) {
    const item = state.frames.get(one.id)
    if (item === undefined) return refuse('deleted', 'Choose existing frames')
    if ('kind' in one) {
      const now = scriptOf(item)
      if (now.notes !== one.before.notes || now.staged !== one.before.staged) return stale()
    } else if ((item.slide ?? null) !== one.before) return stale()
  }
  return undefined
}
function touches(_state: BoardReader, change: SlideChange): NonEmpty<Touch> {
  if (change.kind === 'script') return [{ writes: placeFrom(`${change.id}/script`), what: 'content' }]
  const [first, ...rest] = change.moves.map(({ id }): Touch => ({ writes: placeFrom(`${id}/slide`), what: 'content' }))
  if (first === undefined) throw new Error('Missing checked slides')
  return [first, ...rest]
}
type Settings = { readonly [Name in 'slide' | 'speakerNotes' | 'staged']?: string | number | true | undefined }
function put(state: Board, id: Frame['id'], settings: Settings): void {
  // Without its undefined fields, a frame with no slide settings is saved as it always was.
  const fields = Object.entries({ ...state.frames.get(id), ...settings }).filter(([, value]) => value !== undefined)
  state.put(frame.parse(Object.fromEntries(fields)))
}
function apply(state: Board, change: SlideChange) {
  if (change.kind === 'order') {
    for (const { id, after } of change.moves) put(state, id, { slide: after ?? undefined })
    const moves = change.moves.map(({ id, before, after }) => ({ id, before: after, after: before }))
    return undoWith(restoreSlides, { ...change, moves })
  }
  const { notes, staged } = change.after
  put(state, change.id, { speakerNotes: notes ?? undefined, staged: staged ? true : undefined })
  return undoWith(restoreSlides, { ...change, before: change.after, after: change.before })
}
export const slidesChange = Object.freeze({
  version: 1,
  check,
  touches,
  refuses: ['invalid', 'locked', 'deleted', 'changed_since'] as const,
  apply,
})
export const restoreSlides: Inverse<BoardReader, Board, 'restoreSlides', SlideChange> = defineInverse<
  BoardReader,
  Board
>()({ ...slidesChange, name: 'restoreSlides', stored: slideChange })
