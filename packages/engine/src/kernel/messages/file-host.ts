import type { Attempt } from '../changes/open-artifact.ts'
import type { RawEdit } from '../define/edit.ts'
import type { Role } from '../define/role.ts'
import type { Member } from './presence.ts'

export interface FileView<Reader> {
  readonly id: string
  readonly reader: Reader
  readonly version: number
  readonly revision: number
  readonly title: string
  readonly role: Role
  readonly me: { readonly id: string; readonly name: string } | undefined
  /** Who can open this board, and so who can be mentioned on it. */
  readonly members?: readonly Member[] | undefined
  /** The comments and replies this person has seen, if the host keeps that. */
  readonly seen?: ReadonlySet<string> | undefined
  /** Changes of this browser that the server has not saved yet. */
  readonly waiting: number
  readonly connected: boolean
  /** Without a connection: when the server last said that this is the newest. */
  readonly asOf?: string | undefined
  /** Set once the board can no longer be used here. `newer`: it holds something that came after this page. */
  readonly closed?: 'no_access' | 'deleted' | 'signed_out' | 'too_many_windows' | 'newer' | undefined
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
  /** Keeps a picture for the insertPicture edit that follows, and gives its ID. */
  readonly sendFile: (file: { readonly bytes: () => Promise<Uint8Array> }) => Promise<string>
  readonly forget: (notice: string) => void
  /** Says that this person has seen these comments and replies. */
  readonly markSeen?: (comments: readonly string[]) => void
}
