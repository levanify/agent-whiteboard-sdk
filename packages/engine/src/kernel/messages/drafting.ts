import type { Attempt } from '../changes/open-artifact.ts'
import type { RawEdit } from '../define/edit.ts'
import type { PersonHere } from './live.ts'

export interface NotTaken {
  readonly reason: string
  readonly message: string
  readonly by: PersonHere | undefined
}
export interface Drafting {
  readonly place: string
  readonly was: string
  readonly finish: () => void
  readonly refused: (why: NotTaken) => void
  readonly saved?: () => void
}
export interface Draft {
  readonly typed: (text: string) => void
  readonly send: (edits: readonly RawEdit[], says: string) => Attempt | undefined
  readonly cancel: () => void
  readonly fitted: () => void
}
