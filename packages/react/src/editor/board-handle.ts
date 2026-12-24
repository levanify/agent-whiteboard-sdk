import {
  type Attempt,
  type BoardReader,
  type FileHost,
  type FontBook,
  isRefusal,
  refuse,
  sheetsOf,
  vector,
} from '@agent-whiteboard/engine'
import type { IconName } from '../controls/icon.tsx'
import { phrase } from '../language/phrase.ts'
import type { Tool } from './tools.ts'

/** What a page can do with the editor that it shows. */
export interface BoardHandle {
  /** Chooses a frame or a line and shows it. False if it is not on the board. */
  readonly goTo: (id: string) => boolean
  /** Chooses these, and nothing else. What is not on the board is left out. */
  readonly choose: (ids: readonly string[]) => void
  readonly chosen: () => readonly string[]
  /** 1 is 100%. "all" shows the whole board, and "chosen" what is chosen. */
  readonly zoom: (to: number | 'all' | 'chosen') => void
  /** Takes a tool, as a press on its button does. */
  readonly pick: (tool: Tool) => void
  /** An SVG picture of the board, or of these frames. It fails with words for a person. */
  readonly picture: (ids?: readonly string[]) => Promise<Blob>
}
/** A button of the page among the tools. It is also found by its name with Ctrl K. */
export interface OwnButton {
  readonly id: string
  readonly says: string
  readonly icon?: IconName
  readonly off?: boolean
  readonly on?: boolean
  readonly run: () => void
}
/** What is new, different or gone since the last time, by the IDs of frames and lines. Whoever did it. */
export interface BoardChange {
  readonly revision: number
  readonly added: readonly string[]
  readonly changed: readonly string[]
  readonly deleted: readonly string[]
}

type Host = FileHost<BoardReader>
/** Things on a board are new objects when they change. */
const thingsOn = ({ frames, edges }: BoardReader): ReadonlyMap<string, unknown> =>
  new Map<string, unknown>([...frames.entries(), ...edges.entries()])
/** Tells of each change to what is on the board until it is stopped. */
export function watching(host: Host, tell: (change: BoardChange) => void): () => void {
  let before = thingsOn(host.view().reader)
  return host.subscribe(() => {
    const { reader, revision } = host.view(),
      now = thingsOn(reader)
    const added = [...now.keys()].filter((id) => !before.has(id)),
      changed = [...now].filter(([id, thing]) => before.has(id) && before.get(id) !== thing).map(([id]) => id),
      deleted = [...before.keys()].filter((id) => !now.has(id))
    before = now
    if (added.length + changed.length + deleted.length > 0) tell({ revision, added, changed, deleted })
  })
}

const forReading = new WeakMap<Host, Host>()
/** The same board for somebody who may only look, whatever they may do elsewhere. */
export function onlyReading(host: Host): Host {
  const known = forReading.get(host)
  if (known !== undefined) return known
  let from = host.view()
  const seen = () => ({ ...from, role: 'viewer', canUndo: false, canRedo: false }) as const
  let shown = seen()
  const next: Host = {
    subscribe: (hear) => host.subscribe(hear),
    forget: (notice) => host.forget(notice),
    sendFile: (file) => host.sendFile(file),
    // The same object until the board changes, or React would draw it for ever.
    view: () => {
      const now = host.view()
      if (now !== from) {
        from = now
        shown = seen()
      }
      return shown
    },
    edit: (): Attempt => ({ refusal: refuse('not_allowed', 'This board is only for reading here'), index: 0 }),
    undo: () => Promise.resolve(),
    redo: () => Promise.resolve(),
  }
  forReading.set(host, next)
  return next
}

export async function pictureOf(reader: BoardReader, fonts: FontBook, ids?: readonly string[]): Promise<Blob> {
  const drawn = await sheetsOf(reader, { ids }, 'one')
  if (isRefusal(drawn)) throw new Error(drawn.message)
  const [sheet] = drawn.sheets
  if (sheet === undefined) throw new Error(phrase('There is nothing on this board yet'))
  const made = vector(sheet.state, sheet.area, fonts)
  if (isRefusal(made)) throw new Error(made.message)
  return new Blob([new Uint8Array(made.bytes)], { type: 'image/svg+xml' })
}
