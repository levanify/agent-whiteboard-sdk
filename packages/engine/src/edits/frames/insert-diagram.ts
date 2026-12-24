import { defineEdit } from '../../kernel/define/edit.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import { drawnDiagram } from '../../layout/drawn-diagram.ts'
import { diagram } from '../../model/diagram.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { dressed } from '../../model/theme-look.ts'
import { flowChange } from '../undo/restore-flow.ts'

export const insertDiagram = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'insertDiagram',
  role: 'editor',
  says: 'Draw a class, ER or sequence diagram from its participants and the relations between them. Members are the lines under the name of a class or an entity. The places are found by themselves',
  input: diagram,
  stored: imported,
  example: { kind: 'class', x: 0, y: 0, participants: [{ key: 'A', label: 'Account' }], relations: [] },
  resolve: (state, input, context) => {
    const change = drawnDiagram(input, context)
    return isRefusal(change) ? change : dressed(change, state.theme)
  },
})
