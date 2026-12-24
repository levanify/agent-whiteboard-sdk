import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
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
  stored: z.discriminatedUnion('kind', [redescribe, revisePicture]),
  input: z.strictObject({
    id: z.string(),
    alt: z.string().max(2000).nullable().describe('The description. Null takes it away'),
  }),
  example: { id: 'b_1', alt: 'Orders go from the shop to the store, and from there to the customer' },
  resolve: (state, { id: key, alt }) => {
    const id = objectId.safeParse(key),
      item = id.success ? state.frames.get(id.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const after = alt?.trim() || null,
      face = pictureFaceOf(item)
    return face === undefined
      ? redescribe.parse({ kind: 'alt', id: item.id, before: item.alt ?? null, after })
      : revisePicture.parse({ kind: 'picture', id: item.id, before: face, after: { ...face, alt: after ?? undefined } })
  },
})
