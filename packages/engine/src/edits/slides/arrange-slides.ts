import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { newOrder, slidesChange } from '../undo/restore-slides.ts'

export const arrangeSlides = defineEdit<BoardReader, Board>()({
  ...slidesChange,
  name: 'arrangeSlides',
  role: 'editor',
  says: 'Choose which top-level frames are the slides of a presentation, and their order. Name all of them each time. With an empty list the sections are the slides, from the top left to the bottom right, or every top-level frame of a board without sections',
  input: exactly({ slides: Schema.Array(Schema.String).check(Schema.isMaxLength(1_000)) }),
  stored: newOrder,
  example: { slides: ['b_2', 'b_1'] },
  resolve: (state, { slides }) => {
    const places = new Map(slides.map((id, index) => [id, index + 1])),
      frames = new Map<string, { readonly parent: string | null }>(state.frames)
    if (places.size !== slides.length) return refuse('invalid', 'Name each slide once')
    for (const id of slides) {
      const item = frames.get(id)
      if (item === undefined) return refuse('deleted', `There is no frame ${id}`)
      if (item.parent !== null)
        return refuse('invalid', `${id} is inside another frame. Only top-level frames are slides`)
    }
    const moves = [...state.frames.values()]
      .map(({ id, slide }) => ({ id, before: slide ?? null, after: places.get(id) ?? null }))
      .filter(({ before, after }) => before !== after)
    return moves.length === 0
      ? refuse('invalid', 'The slides are in this order already')
      : mustBe(newOrder, { kind: 'order', moves })
  },
})
