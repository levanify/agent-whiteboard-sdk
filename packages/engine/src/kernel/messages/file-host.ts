import type { Attempt } from '../changes/open-artifact.ts'
import type { RawEdit } from '../define/edit.ts'
import type { Role } from '../define/role.ts'
import type { PersonHere } from './live.ts'

export interface FileView<Reader> {
  readonly id: string
  readonly reader: Reader
  readonly version: number
  readonly revision: number
  readonly title: string
  readonly role: Role
  readonly me: { readonly id: string; readonly name: string } | undefined
  readonly people: readonly PersonHere[]
  /** Changes of this browser that the server has not saved yet. */
  readonly waiting: number
  readonly connected: boolean
  /** Set once the board can no longer be used here. */
  readonly closed?: 'no_access' | 'deleted' | 'signed_out' | undefined
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly notices: readonly { readonly id: string; readonly message: string }[]
  readonly goTo?: { readonly place: string; readonly turn: number } | undefined
}
/** What the editor needs from whatever holds the board: a server, a file or memory. */
export interface FileHost<Reader> {
  readonly subscribe: (listener: () => void) => () => void
  readonly view: () => FileView<Reader>
  readonly edit: (edits: readonly RawEdit[], says: string, since?: number) => Attempt | undefined
  readonly undo: () => Promise<void>
  readonly redo: () => Promise<void>
  readonly here: (place: string) => void
  /** Keeps a picture for the insertPicture edit that follows, and gives its ID. */
  readonly sendFile: (file: { readonly bytes: () => Promise<Uint8Array> }) => Promise<string>
  readonly forget: (notice: string) => void
}
