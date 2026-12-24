import type { z } from 'zod'
import type { Attempt } from '../changes/open-artifact.ts'
import type { RawEdit } from '../define/edit.ts'
import type { Lost } from '../changes/local-copy.ts'
import type { PersonId } from '../define/ids.ts'
import type { Role } from '../define/role.ts'
import type { Draft, Drafting } from './drafting.ts'
import type { PersonHere } from './live.ts'

export type LineState = 'connecting' | 'connected' | 'offline' | 'maintenance'
export interface FileView<Reader> {
  readonly id: string
  readonly reader: Reader
  readonly version: number
  readonly revision: number
  readonly title: string
  readonly role: Role
  readonly me: PersonHere | undefined
  readonly people: readonly PersonHere[]
  readonly held: ReadonlyMap<string, PersonHere>
  readonly waiting: number
  readonly unfinished: number
  readonly connected: boolean
  readonly line: LineState
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly lost: readonly Lost[]
  readonly notices: readonly { readonly id: string; readonly message: string }[]
  readonly goTo?: { readonly place: string; readonly turn: number } | undefined
}
export interface FileHost<Reader> {
  readonly subscribe: (listener: () => void) => () => void
  readonly view: () => FileView<Reader>
  readonly edit: (edits: readonly RawEdit[], says: string, since?: number) => Attempt | undefined
  readonly memberDirectory?: (() => Promise<readonly { readonly id: PersonId; readonly name: string }[]>) | undefined
  readonly canDo?: (edit: string) => boolean
  readonly undo: () => Promise<void>
  readonly redo: () => Promise<void>
  readonly begin: (drafting: Drafting) => Draft
  readonly here: (place: string) => void
  readonly ask: <Reply>(
    action: string,
    input: Readonly<Record<string, unknown>>,
    reply: z.ZodType<Reply>,
  ) => Promise<Reply>
  readonly sendFile: (file: {
    readonly name: string
    readonly size: number
    readonly bytes: () => Promise<Uint8Array>
  }) => Promise<string>
  readonly openFile: (id: string, place?: string) => void
  readonly forget: (id: string) => void
}
