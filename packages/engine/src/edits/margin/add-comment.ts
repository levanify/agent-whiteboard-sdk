import { addComment as onAnyFile } from '../../drawing/edits/margin/add-comment.ts'
import { defineEditLike } from '../../kernel/define/edit.ts'

export const addComment = defineEditLike({
  name: 'addComment',
  like: onAnyFile,
  example: { at: 'b_1/0.25/0.5', text: 'Review this item' },
})
