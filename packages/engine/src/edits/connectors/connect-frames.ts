import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import {
  alongInput,
  bendsInput,
  connected,
  connector,
  endInput,
  lookInput,
  moreLabelsInput,
} from '../../model/connector.ts'
import { type Board, type BoardReader, frameInWorld } from '../../model/frame.ts'
import { lineLook } from '../../model/theme-look.ts'
import { edgeChange } from '../undo/restore-connector.ts'

export const connectFrames = defineEdit<BoardReader, Board>()({
  ...edgeChange,
  name: 'connectFrames',
  role: 'editor',
  says: 'Draw an arrow or line between two frames. An end can also be a point on the board, x and y, so that a line stands alone. It can have several labels, such as 1 and n at its ends (moreLabels), and dots that move along it (flow)',
  input: record({
    id: Schema.optional(
      Schema.String.check(Schema.isPattern(/^e_[A-Za-z0-9]{1,60}$/)).annotate({
        description: 'Your own ID for it, so that later edits in the same batch can use it',
      }),
    ),
    from: endInput,
    to: endInput,
    label: Schema.optional(Schema.String.check(isUpTo(32767))),
    labelAt: alongInput,
    moreLabels: Schema.optional(moreLabelsInput),
    bends: Schema.optional(bendsInput),
    ...lookInput,
  }),
  stored: record({ before: Schema.Null, after: connector }),
  example: {
    from: { id: 'b_1', side: 'auto' },
    to: { id: 'b_2', side: 'auto' },
    label: 'Next',
    moreLabels: [{ text: 'n', at: 0.9 }],
    dash: 'dashed',
  },
  resolve: (state, { moreLabels, ...input }, context) => {
    const id = input.id ?? 'e_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    const after = connected(
      { ...lineLook(state.theme), ...input, id, moreLabels: moreLabels?.map((is, at) => ({ id: `w_${at + 1}`, is })) },
      (frame) => frameInWorld(state, frame),
    )
    return isRefusal(after) ? after : { before: null, after }
  },
})
