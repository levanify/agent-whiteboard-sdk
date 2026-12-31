import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { replaceFormula } from '../../model/frame-change.ts'
import { existing } from '../../model/kanban.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { formulaInput, readFormula } from './add-formula.ts'

export const setFormula = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setFormula',
  role: 'editor',
  says: 'Write another formula in a frame that has one. The frame keeps its size, and the formula gets smaller if it has no room',
  stored: replaceFormula,
  input: record({ id: Schema.String, source: formulaInput }),
  example: { id: 'b_1', source: 'E = mc^2' },
  resolve: (state, { id, source: written }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    if (item.formula === undefined)
      return refuse('invalid', `${called(item)} has no formula. Use addFormula to add one to the board`)
    const source = readFormula(written)
    return typeof source === 'string'
      ? { kind: 'formula' as const, id: item.id, before: item.formula, after: source }
      : source
  },
})
