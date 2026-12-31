import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { redraw } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setInkPoint = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setInkPoint',
  role: 'editor',
  says: 'Change one point of a pen stroke, counted from the corner of its frame, as it was before it was flipped or turned',
  stored: redraw,
  input: record({
    id: Schema.String,
    index: Schema.Natural,
    x: Schema.Finite,
    y: Schema.Finite,
    pressure: Schema.Finite,
  }),
  example: { id: 'b_1', index: 1, x: 20, y: 10, pressure: 1 },
  resolve: (state, { id, index, ...point }) => {
    const key = readAs(objectId, id)
    const item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined,
      before = item?.artwork
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (before?.kind !== 'ink') return refuse('invalid', `${called(item)} is not a drawing`)
    if (before.samples[index] === undefined)
      return refuse('invalid', `This stroke has the points 0 to ${before.samples.length - 1}`)
    const after = { ...before, samples: before.samples.map((p, i) => (i === index ? point : p)) }
    const result = readAs(redraw, { kind: 'artwork', id, before, after })
    return Result.isSuccess(result)
      ? result.success
      : refuse('invalid', 'Choose local coordinates and positive pressure up to one')
  },
})
