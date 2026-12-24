import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { connectorIds, lookInput } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgesChange, patches, revising } from '../undo/restore-connectors.ts'

export const styleConnectors = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'styleConnectors',
  role: 'editor',
  says: 'Change how one or many connectors look: colour, width, dashes, how see-through they are, straight, elbow or curved, the heads with those of entity diagrams, what is behind their labels, and dots that move along them (flow). For what is written on them use labelConnector, and to turn them round turnConnectors. What you leave out stays as it is, and null brings back the usual look',
  input: record({ ids: connectorIds, ...lookInput }),
  stored: patches,
  example: { ids: ['e_1', 'e_2'], colour: '#1f5eff', line: 'curved', toHead: 'arrow' },
  resolve: (state, { ids, ...look }) => revising(state, ids, look),
})
