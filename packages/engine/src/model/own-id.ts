import { Schema } from 'effect'
import type { Context } from '../kernel/define/edit.ts'
import { refuse } from '../kernel/define/refusal.ts'
import type { BoardReader } from './frame.ts'

/** An ID that the author of a batch chooses, so that later edits in it can name the new frame. */
export const ownId = Schema.optional(
  Schema.String.check(Schema.isPattern(/^b_[A-Za-z0-9]{1,60}$/)).annotate({
    description: 'Your own ID for it, so that later edits in the same batch can use it',
  }),
)

/** The ID for a new frame: that of the author of the batch, or a fresh one. */
export function newFrameId(state: BoardReader, own: string | undefined, context: Context) {
  if (own === undefined) return `b_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`
  return new Set<string>(state.frames.keys()).has(own)
    ? refuse('invalid', 'Use an ID that is not on the board yet')
    : own
}
