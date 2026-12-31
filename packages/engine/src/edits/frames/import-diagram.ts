import { Schema } from 'effect'
import { readMermaid } from '../../import/mermaid/read.ts'
import { mostLetters } from '../../import/mermaid/source.ts'
import { type Context, defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import { drawnMermaid } from '../../layout/drawn-mermaid.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { dressed } from '../../model/theme-look.ts'
import { flowChange } from '../undo/restore-flow.ts'

/** Both imports read every kind of Mermaid text. There are two because changes with either name are stored. */
export const fromMermaid = {
  ...flowChange,
  role: 'editor',
  input: record({
    source: Schema.String.check(Schema.isMinCodePoints(1), isUpTo(mostLetters)),
    x: Schema.Finite,
    y: Schema.Finite,
  }),
  stored: imported,
  resolve: (
    state: BoardReader,
    input: { readonly source: string; readonly x: number; readonly y: number },
    context: Context,
  ) => {
    const read = readMermaid(input.source)
    if (isRefusal(read)) return read
    const change = drawnMermaid(state, read, input, context)
    return isRefusal(change) ? change : dressed(change, state.theme)
  },
} as const

export const importDiagram = defineEdit<BoardReader, Board>()({
  ...fromMermaid,
  name: 'importDiagram',
  says: 'Draw a Mermaid text as frames and connectors, laid out by itself: a flowchart, sequenceDiagram, classDiagram, erDiagram, stateDiagram-v2, mindmap, gantt (a schedule) or pie (a table with a chart). Classes have members, as in class A { +name }, entities have attributes, as in A { string name PK }, each on its own line, and sequence diagrams have notes and boxes such as loop and alt. What a board has no place for is left out, and the answer says so',
  example: { source: 'classDiagram; Account : +close(); Account --> Owner', x: 0, y: 0 },
})
