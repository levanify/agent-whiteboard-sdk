import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { oneBy } from '../../kernel/define/one-by.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { redescribe } from '../../model/about.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { pictureFaceOf, revisePicture } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const describeFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'describeFrame',
  role: 'editor',
  says: 'Say in words what a frame of any kind shows, for people who listen to the board and for other agents. Screen readers read it, exports carry it, and it is not drawn on the board. Say what one learns from it: "Sales doubled from May to July" for a chart. For a picture it is the same as alt of setPicture',
  stored: oneBy('kind', [redescribe, revisePicture]),
  input: exactly({
    id: Schema.String,
    alt: Schema.NullOr(Schema.String.check(isUpTo(2000))).annotate({
      description: 'The description. Null takes it away',
    }),
  }),
  example: { id: 'b_1', alt: 'Orders go from the shop to the store, and from there to the customer' },
  resolve: (state, { id: key, alt }) => {
    const id = readAs(objectId, key),
      item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const after = alt?.trim() || null,
      face = pictureFaceOf(item)
    return face === undefined
      ? mustBe(redescribe, { kind: 'alt', id: item.id, before: item.alt ?? null, after })
      : mustBe(revisePicture, {
          kind: 'picture',
          id: item.id,
          before: face,
          after: { ...face, alt: after ?? undefined },
        })
  },
})
