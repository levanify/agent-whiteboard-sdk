import { defineInverse, type Inverse, type Undo, undoWith } from '../../../kernel/define/edit.ts'
import { refuse } from '../../../kernel/define/refusal.ts'
import { commentThere } from '../../changing/margin-asks.ts'
import { changeMargin, MarginChange, marginTouches } from '../../changing/margin-changes.ts'
import type { HasMargin, WritesMargin } from '../../model/margin.ts'

export const putMarginBack: Inverse<HasMargin, WritesMargin, 'putMarginBack', MarginChange> = defineInverse<
  HasMargin,
  WritesMargin
>()({
  name: 'putMarginBack',
  version: 1,
  stored: MarginChange,
  refuses: ['deleted'],
  check: (file, { comments = [] }) => {
    const gone = comments.some(({ to }) => to !== null && file.addressOf(to.at) === undefined)
    if (gone) return refuse('deleted', 'The place it belongs to is not there any more')
    return comments
      .filter(({ from, to }) => from && to)
      .map(({ id }) => commentThere(file, id))
      .find((problem) => problem !== undefined)
  },
  touches: marginTouches,
  apply: (file, change) => marginUndo(file, change),
})
export const marginUndo = (file: WritesMargin, change: MarginChange): Undo<WritesMargin> =>
  undoWith(putMarginBack, changeMargin(file, change))
