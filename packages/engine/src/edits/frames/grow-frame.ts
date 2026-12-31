import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { selfGrowth } from '../../model/frame-change.ts'
import { existing } from '../../model/kanban.ts'
import { notFitting } from '../../model/section.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const growFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'growFrame',
  role: 'editor',
  says: 'Let a section get larger by itself when something is put into it near its side, or stop that. It never gets smaller by itself: use fitFrame for that',
  input: record({ id: Schema.String, grows: Schema.Boolean }),
  stored: selfGrowth,
  example: { id: 'b_1', grows: true },
  resolve: (state, { id, grows }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const no = grows ? notFitting(state, item) : undefined
    return no ?? mustBe(selfGrowth, { kind: 'grows', id: item.id, before: item.grows ?? false, after: grows })
  },
})
