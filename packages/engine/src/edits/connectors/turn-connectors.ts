import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { connectorIds, turned } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { changing, edgesChange, patches } from '../undo/restore-connectors.ts'

export const turnConnectors = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'turnConnectors',
  role: 'editor',
  says: 'Turn connectors round, so that each runs from where it ended to where it started: an arrow from A to B becomes one from B to A. The heads change places on the board, and bends and labels stay where they are',
  input: record({ ids: connectorIds }),
  stored: patches,
  example: { ids: ['e_1'] },
  resolve: (state, { ids }) => changing(state, ids, ['from', 'to'], turned),
})
