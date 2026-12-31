import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { bendsInput } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgesChange, patches, revising } from '../undo/restore-connectors.ts'

export const bendConnector = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'bendConnector',
  role: 'editor',
  says: 'Set all the points a connector passes through between its ends. An empty list takes its bends out',
  input: record({ id: Schema.String, bends: bendsInput }),
  stored: patches,
  example: { id: 'e_1', bends: [{ x: 240, y: 180 }] },
  resolve: (state, { id, bends }) => revising(state, [id], { bends }),
})
