import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { remove } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const deleteFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'deleteFrame',
  role: 'editor',
  says: 'Delete a frame that holds no other frames, connectors or comments. To delete those with it use deleteFrames',
  stored: remove,
  input: record({ id: z.string() }),
  example: { id: 'b_1' },
  resolve: (state, { id }) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (state.children.has(item.id))
      return refuse('invalid', 'Delete or move the frames inside it first, or use deleteFrames to delete all of it')
    if ([...state.edges.values()].some((edge) => framesOf(edge).includes(item.id)))
      return refuse('invalid', 'Delete its connectors first, or use deleteFrames to delete all of it')
    if (state.margin.comments.some((comment) => comment.at.split('/')[0] === item.id))
      return refuse('invalid', 'Delete its comments first, or use deleteFrames to delete all of it')
    return { kind: 'remove' as const, item }
  },
})
