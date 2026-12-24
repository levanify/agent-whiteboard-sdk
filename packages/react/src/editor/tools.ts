import type { LineKind } from './line-tool.tsx'
import type { Kind } from './steps.ts'

/** What a press on the board does. There is one tool at a time. How the pens look is kept beside it, and so
 * is what is `ready` to be put down. */
export type Tool = 'select' | 'lasso' | 'hand' | 'draw' | 'erase' | LineKind | Kind | 'ready'
