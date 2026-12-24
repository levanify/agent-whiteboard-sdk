import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { flow, imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { flowChange } from '../undo/restore-flow.ts'

export const importFlow = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'importFlow',
  role: 'editor',
  says: 'Import an acyclic Mermaid flow as editable frames and arrows',
  input: record({ source: z.string().min(1).max(131072), x: z.number(), y: z.number() }),
  stored: imported,
  example: { source: 'flowchart LR; A[Draft] --> B[Review]', x: 0, y: 0 },
  resolve: (_state, input, context) => flow(input.source, input.x, input.y, context),
})
