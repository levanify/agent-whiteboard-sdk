import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { connectorIds, framesOf, relocated } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { changing, edgesChange, patches } from '../undo/restore-connectors.ts'

export const moveConnectors = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'moveConnectors',
  role: 'editor',
  says: 'Move the ends of connectors that are points on the board, and their bends, by a distance. An end on a frame stays there',
  input: record({ ids: connectorIds, x: Schema.Finite, y: Schema.Finite }),
  stored: patches,
  example: { ids: ['e_1'], x: 40, y: 0 },
  resolve: (state, { ids, x, y }) => {
    if (Array.from(state.edges.values()).some((edge) => framesOf(edge).length === 2 && ids.includes(edge.id)))
      return refuse('invalid', 'Choose connectors with an end on the board. Others move with their frames')
    return changing(
      state,
      ids,
      [],
      (edge) =>
        relocated(edge, (id) => id, { x, y }) ??
        refuse('invalid', 'Choose a place on the board that numbers can reach'),
    )
  },
})
