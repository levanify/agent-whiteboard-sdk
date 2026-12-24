import type { RawEdit } from '../kernel/define/edit.ts'

export type Fault =
  'overlap' | 'covered' | 'text' | 'connector' | 'outside' | 'contrast' | 'stranded' | 'formula' | 'description'
export interface Finding {
  readonly fault: Fault
  readonly ids: readonly string[]
  readonly says: string
  /** Nothing looks wrong. It would help some people. */
  readonly isHint?: true
  /** Edits that put it right, ready for a batch. Missing when a person or agent has to choose. */
  readonly fix?: readonly RawEdit[]
}
