import { Change, ifReads, PrivateRound, roles } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import type { Keep, Rows } from './browser-rows.ts'

const About = Schema.Struct({
  /** The board as LiveBoard addresses it. */
  address: Schema.String,
  person: Schema.Struct({ id: Schema.String, name: Schema.String }),
  title: Schema.String,
  role: Schema.Literals(roles),
  /** When the server last said that this was the newest. */
  at: Schema.String,
  /** Of the snapshot. The changes since are kept one by one, as a board can be very large. */
  revision: Schema.Finite,
  /** Private notes that were on, so that nothing written without a connection is public by mistake. */
  round: Schema.NullOr(PrivateRound),
})
type About = typeof About.Type
/** Others may write into the one that they get, as the page that asked has it alone. */
export type AboutCopy = { -readonly [Key in keyof Omit<About, 'person'>]: About[Key] } & {
  person: { -readonly [Key in keyof About['person']]: string }
}
export interface BoardCopy extends AboutCopy {
  readonly snapshot: string
  readonly changes: readonly Change[]
}

const about = 'copy#',
  snapshotOf = (address: string) => `snapshot#${address}`,
  changesOf = (address: string) => `since#${address}#`
const infoIn = async (rows: Rows, address: string) => ifReads(About, await rows.get(about + address))
const changesIn = async (rows: Rows, address: string): Promise<readonly Change[]> =>
  (await rows.list(changesOf(address))).flatMap((one) => ifReads(Change, one) ?? [])
const putChange = (rows: Rows, address: string, change: Change): void =>
  rows.put(changesOf(address) + String(change.revision).padStart(12, '0'), change)
const removeFrom = (rows: Rows, address: string): void => {
  rows.remove(about + address)
  rows.remove(snapshotOf(address))
  rows.removeAll(changesOf(address))
}

/** The boards that this browser can open without a connection. They are all of one person. */
export const boardCopies = async (keep: Keep): Promise<readonly AboutCopy[]> =>
  (await keep.database((rows) => rows.list(about)).catch(() => [])).flatMap((one) => ifReads(About, one) ?? [])

/** Keeps the board as the server just gave it. If there is no room, the boards that were not used for longest go. */
export async function keepCopy(keep: Keep, copy: Omit<BoardCopy, 'changes'>): Promise<void> {
  const { snapshot, ...info } = copy
  const write = () =>
    keep.database(async (rows) => {
      const before = await infoIn(rows, copy.address)
      // Another window may have kept a newer one meanwhile.
      if (before?.person.id === copy.person.id && before.revision > copy.revision) return
      if (before?.person.id !== copy.person.id || before.revision !== copy.revision) {
        const newer = before?.person.id === copy.person.id ? await changesIn(rows, copy.address) : []
        removeFrom(rows, copy.address)
        rows.put(snapshotOf(copy.address), snapshot)
        for (const change of newer) if (change.revision > copy.revision) putChange(rows, copy.address, change)
      }
      rows.put(about + copy.address, info)
    })
  for (;;) {
    const failed = await write().then(
      () => undefined,
      (error: unknown) => error,
    )
    if (failed === undefined) return
    const [oldest] = (await boardCopies(keep))
      .filter(({ address }) => address !== copy.address)
      .toSorted((a, b) => a.at.localeCompare(b.at))
    if (oldest === undefined) throw failed
    await forgetCopies(keep, ({ address }) => address === oldest.address)
  }
}
/** Adds to a copy that is there. One that was taken away stays away. */
export const addToCopy = (
  keep: Keep,
  address: string,
  person: string,
  news: Partial<Pick<AboutCopy, 'title' | 'role' | 'at' | 'round'>>,
  change?: Change,
): Promise<void> =>
  keep.database(async (rows) => {
    const before = await infoIn(rows, address)
    if (before?.person.id !== person) return
    if (change !== undefined && change.revision > before.revision) putChange(rows, address, change)
    rows.put(about + address, { ...before, ...news })
  })
export async function readCopy(keep: Keep, address: string): Promise<BoardCopy | undefined> {
  const found = await keep
    .database(async (rows) => ({
      info: await infoIn(rows, address),
      snapshot: await rows.get(snapshotOf(address)),
      since: await changesIn(rows, address),
    }))
    .catch(() => undefined)
  if (found?.info === undefined || typeof found.snapshot !== 'string') return undefined
  const { info, snapshot, since } = found,
    changes = since.filter((change, at) => change.revision === info.revision + at + 1),
    last = changes.at(-1)
  if (changes.length === since.length) return { ...info, snapshot, changes }
  // One could not be written, so this is how the board was before it.
  return last === undefined ? undefined : { ...info, at: last.at, snapshot, changes }
}
export const forgetCopies = (keep: Keep, which: (copy: AboutCopy) => boolean): Promise<void> =>
  keep
    .database(async (rows) => {
      for (const one of await rows.list(about)) {
        const info = ifReads(About, one)
        if (info !== undefined && which(info)) removeFrom(rows, info.address)
      }
    })
    .catch(() => undefined)
