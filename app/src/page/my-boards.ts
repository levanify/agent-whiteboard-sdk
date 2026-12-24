import { forgetCopies, type Keep, keptInBrowser } from '@agent-whiteboard/react'
import type { Shelf } from './folders.tsx'
import { ask, type Boards, list, nothing } from './server.ts'

/** The boards of this person. What this browser kept of any other board goes: it was deleted, or taken from them. */
export async function myBoards(keep: Keep = keptInBrowser): Promise<Boards> {
  const asked = new Date().toISOString(),
    all = await ask('GET', '/api/boards', list),
    mine = new Set(all.boards.map(({ id }) => `/api/boards/${encodeURIComponent(id)}`))
  // One that was opened since may be too new for this answer.
  await forgetCopies(keep, ({ address, at }) => !mine.has(address) && at < asked)
  return all
}
/** A board made while a folder is open goes into it. The board is there either way, so nothing is said if it cannot. */
export async function fileOn(shelf: Shelf, id: string): Promise<void> {
  if (shelf === 'all' || shelf === 'starred') return
  await ask('PUT', `/api/boards/${id}/filed`, nothing, { folder: shelf }).catch(() => undefined)
}
