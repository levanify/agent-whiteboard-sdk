import { defineEdit } from '../../kernel/define/edit.ts'
import { diagram, makeDiagram } from '../../model/diagram.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { flowChange } from '../undo/restore-flow.ts'

export const insertDiagram = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'insertDiagram',
  role: 'editor',
  says: 'Insert typed UML, ER or sequence participants and links',
  input: diagram,
  stored: imported,
  example: { kind: 'class', x: 0, y: 0, participants: [{ key: 'A', label: 'Account' }], relations: [] },
  resolve: (_state, input, context) => makeDiagram(input, context),
})
