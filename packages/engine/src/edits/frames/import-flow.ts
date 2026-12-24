import { defineEdit } from '../../kernel/define/edit.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { fromMermaid } from './import-diagram.ts'

export const importFlow = defineEdit<BoardReader, Board>()({
  ...fromMermaid,
  name: 'importFlow',
  says: 'Draw a Mermaid flowchart as frames and arrows, laid out by itself. Steps are A[Box], A(Round box), A([Start or end]), A{Decision}, A[(Data)] or A[[Part]], and arrows are A --> B, A -->|yes| B, A -.-> B or A & B --> C. Arrows may lead back to an earlier step. subgraph Name … end draws a section around steps, also inside another one, and classDef, class, style and click work too. What a board has no place for is left out, and the answer says so',
  example: { source: 'flowchart TD; A([Start]) --> B{Ready?}; B -->|yes| C[Publish]; B -->|no| A', x: 0, y: 0 },
})
