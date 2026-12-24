import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { relink, webLink } from '../../model/link.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const linkFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'linkFrame',
  role: 'editor',
  says: 'Put a web or mail address on a frame, for people to open with a button on it. Null takes it off. For a card that shows a web address by itself, use insertLink',
  stored: relink,
  input: z.strictObject({ id: z.string(), link: z.string().nullable().describe('https, http or mailto') }),
  example: { id: 'b_1', link: 'https://example.com/plan' },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id),
      item = id.success ? state.frames.get(id.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const link = webLink.nullable().safeParse(input.link?.trim() ?? null)
    return link.success
      ? relink.parse({ kind: 'link', id: item.id, before: item.link ?? null, after: link.data })
      : refuse(
          'invalid',
          'Give a whole address that starts with https://, http:// or mailto:, with no user name before the site',
        )
  },
})
