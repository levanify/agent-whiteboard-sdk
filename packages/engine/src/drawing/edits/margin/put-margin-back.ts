import { defineInverse, undoWith, type Inverse, type Undo } from '../../../kernel/define/edit.ts'
import { refuse } from '../../../kernel/define/refusal.ts'
import { changeMargin, MarginChange, marginTouches } from '../../changing/margin-changes.ts'
import type { HasMargin, WritesMargin } from '../../model/margin.ts'

export const putMarginBack: Inverse<HasMargin, WritesMargin, 'putMarginBack', MarginChange> = defineInverse<HasMargin, WritesMargin>()({
  name: 'putMarginBack', version: 1, stored: MarginChange, refuses: ['deleted'],
  check: (file, { comments = [], links = [], sources = [] }) => {
    const gone = [...comments, ...links, ...sources].some(({ to }) => to !== null && file.addressOf(to.at) === undefined)
    return gone ? refuse('deleted', 'The place it belongs to is not there any more') : undefined
  },
  touches: marginTouches,
  apply: (file, change) => marginUndo(file, change),
})
export const marginUndo = (file: WritesMargin, change: MarginChange): Undo<WritesMargin> => undoWith(putMarginBack, changeMargin(file, change))
