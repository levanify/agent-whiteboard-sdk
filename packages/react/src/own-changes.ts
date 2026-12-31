import type { Change, SentChange } from '@agent-whiteboard/engine'

interface Saved {
  readonly revision: number
  readonly session: string
}
/**
 * The server refuses a change that meets one this person had not seen, and takes only those of the same page for seen.
 * What waits can come from a page that is closed now, and its first change may be saved already under the name of that
 * page. So each change keeps the name it was made under, and starts from the changes before it once they are saved.
 */
export class OwnChanges {
  readonly #connection: string
  /** Of those that were not made under the name of this page. */
  readonly #names = new Map<string, string>()
  readonly #saved = new Map<number, string>()
  constructor(connection: string) {
    this.#connection = connection
  }
  nameOf(changeId: string | undefined): string {
    return this.#names.get(changeId ?? '') ?? this.#connection
  }
  made(changeId: string, connection: string): void {
    if (connection !== this.#connection) this.#names.set(changeId, connection)
  }
  /** One of those that waited here is saved. */
  saved({ revision, session }: Saved): void {
    this.#saved.set(revision, session)
  }
  /** The same change, on top of all that was saved before it. What others did in between still counts as unseen. */
  onTop(sent: SentChange): SentChange {
    let { baseRevision } = sent
    while (this.#saved.has(baseRevision + 1)) baseRevision++
    const [name, another] = new Set([...this.#saved].flatMap(([at, session]) => (at > baseRevision ? [session] : [])))
    return { ...sent, baseRevision, connection: another === undefined ? (name ?? sent.connection) : sent.connection }
  }
}

/** The next change, or one that was taken back here with all up to its undo. Nothing if some of it is not here yet. */
export function newsAfter(
  revision: number,
  early: ReadonlyMap<number, Change>,
  unseen: ReadonlySet<string>,
): readonly Change[] {
  const next = early.get(revision + 1)
  if (next === undefined) return []
  const last = unseen.has(next.changeId)
    ? [...early.values()].find(({ undoes }) => undoes.includes(next.id))?.revision
    : next.revision
  if (last === undefined) return []
  const all = Array.from({ length: last - next.revision + 1 }, (_, at) => early.get(next.revision + at))
  return all.every((one) => one !== undefined) ? all : []
}
