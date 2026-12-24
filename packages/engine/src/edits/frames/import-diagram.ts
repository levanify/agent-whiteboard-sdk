import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { parseDiagram } from '../../model/diagram.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { flowChange } from '../undo/restore-flow.ts'

export const importDiagram = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'importDiagram',
  role: 'editor',
  says: 'Import a static Mermaid class or ER diagram',
  input: record({ source: z.string().min(1).max(131072), x: z.number(), y: z.number() }),
  stored: imported,
  example: { source: 'classDiagram; Account --> Owner', x: 0, y: 0 },
  resolve: (_state, input, context) => parseDiagram(input.source, input.x, input.y, context),
})
