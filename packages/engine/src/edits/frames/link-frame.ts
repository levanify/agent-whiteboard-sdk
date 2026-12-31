import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { relink, webLink } from '../../model/link.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const linkIfAny = Schema.NullOr(webLink)
export const linkFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'linkFrame',
  role: 'editor',
  says: 'Put a web or mail address on a frame, for people to open with a button on it. Null takes it off. For a card that shows a web address by itself, use insertLink',
  stored: relink,
  input: exactly({
    id: Schema.String,
    link: Schema.NullOr(Schema.String).annotate({ description: 'https, http or mailto' }),
  }),
  example: { id: 'b_1', link: 'https://example.com/plan' },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id),
      item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const link = readAs(linkIfAny, input.link?.trim() ?? null)
    return Result.isSuccess(link)
      ? mustBe(relink, { kind: 'link', id: item.id, before: item.link ?? null, after: link.success })
      : refuse(
          'invalid',
          'Give a whole address that starts with https://, http:// or mailto:, with no user name before the site',
        )
  },
})
