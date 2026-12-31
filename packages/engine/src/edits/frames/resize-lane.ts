import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader, Frame } from '../../model/frame.ts'
import { divider, invalidLane } from '../../model/lane.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const laneIds = Schema.Array(objectId)
export const resizeLane = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizeLane',
  role: 'editor',
  says: 'Move the border between two lanes that touch each other: the lane at index gets this size and the next one the rest. Give all lanes in order. What is in them stays in them',
  stored: divider,
  input: exactly({
    lanes: Schema.Array(Schema.String).check(Schema.isMinLength(2)).annotate({ readOnly: true }),
    axis: Schema.Literals(['x', 'y']),
    index: Schema.Natural,
    size: Schema.Finite.check(Schema.isGreaterThan(0)),
    minimum: Schema.Finite.check(Schema.isGreaterThan(0)),
  }),
  example: { lanes: ['b_1', 'b_2'], axis: 'x', index: 0, size: 200, minimum: 40 },
  resolve: (state, input) => {
    const { lanes, index, axis, size, minimum } = input
    const ids = readAs(laneIds, lanes)
    if (Result.isFailure(ids) || new Set(lanes).size !== lanes.length) return invalidLane()
    const dimension = axis === 'x' ? 'width' : 'height'
    const cross = axis === 'x' ? 'y' : 'x'
    const span = axis === 'x' ? 'height' : 'width'
    let previous: Frame | undefined
    for (const key of ids.success) {
      const lane = state.frames.get(key)
      if (lane === undefined) return refuse('deleted', 'Choose existing lanes')
      if (
        previous !== undefined &&
        (previous.parent !== lane.parent ||
          previous[cross] !== lane[cross] ||
          previous[span] !== lane[span] ||
          previous[axis] + previous[dimension] !== lane[axis])
      )
        return invalidLane()
      previous = lane
    }
    const id = ids.success[index],
      other = ids.success[index + 1]
    if (id === undefined || other === undefined) return invalidLane()
    const first = state.frames.get(id),
      second = state.frames.get(other)
    if (first === undefined || second === undefined) return refuse('deleted', 'Choose existing lanes')
    const before = { first: first[dimension], second: second[dimension], boundary: second[axis] }
    const boundary = first[axis] + size
    const after = { first: size, second: second[axis] + second[dimension] - boundary, boundary }
    const result = readAs(divider, { kind: 'divider', id, other, axis, minimum, before, after })
    return Result.isSuccess(result) ? result.success : invalidLane()
  },
})
