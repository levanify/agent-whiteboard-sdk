import { ifReads, oneBy, SentChange, type SentUndo } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { type Keep, keptInBrowser } from './browser-rows.ts'
import { nameIn, phrase } from './language/phrase.ts'
import { reasonOf } from './language/refusals.ts'
import { OwnChanges } from './own-changes.ts'

const of = {
  key: Schema.String,
  address: Schema.String,
  person: Schema.String,
  connection: Schema.String,
  made: Schema.Finite,
}
/** Something the server does not have yet. It is sent in the order in which it was made. */
const Kept = oneBy('kind', [
  Schema.Struct({
    ...of,
    kind: Schema.Literal('change'),
    sent: SentChange,
    /** The person took it back, but the server may have it. */
    undone: Schema.optional(Schema.Literal(true)),
  }),
  Schema.Struct({
    ...of,
    kind: Schema.Literal('note'),
    /** The private notes it belongs to. Nothing here means that the server never turned them on. */
    round: Schema.String,
    id: Schema.String,
    /** Null for one that its writer deleted. */
    note: Schema.NullOr(Schema.Struct({ id: Schema.String, x: Schema.Finite, y: Schema.Finite, words: Schema.String })),
  }),
])
type Kept = typeof Kept.Type
export type KeptNote = Extract<Kept, { kind: 'note' }>

const every = 'wait#'
const lockOf = (connection: string): string => `agent-whiteboard/${connection}`
const parsed = async (keep: Keep): Promise<readonly Kept[]> =>
  (await keep.list(every)).flatMap((one) => ifReads(Kept, one) ?? []).toSorted((a, b) => a.made - b.made)
const boardIn = (address: string): string => decodeURIComponent(address.slice(address.lastIndexOf('/') + 1))
const quietly = (work: Promise<void>): void => void work.catch(() => undefined)

/** Does something with what pages that are closed now left here. A page that is open holds its lock. */
async function eachLeft(
  left: () => Promise<readonly Kept[]>,
  use: (mine: readonly Kept[]) => Promise<void>,
): Promise<void> {
  const locks = globalThis.navigator?.locks
  for (const connection of new Set((await left()).map((one) => one.connection))) {
    const useIts = async () => use((await left()).filter((one) => one.connection === connection))
    if (locks === undefined) await useIts()
    // One that is closing needs a moment.
    else
      await locks.request(lockOf(connection), { signal: AbortSignal.timeout(500) }, useIts).catch((error: unknown) => {
        if (!(error instanceof DOMException)) throw error
      })
  }
}

/** The changes and private notes of one open board that the server does not have yet, so that they outlive the page. */
export class Outbox {
  readonly connection: string
  readonly #keep: Keep
  readonly #address: string
  readonly #person: string
  readonly #keys = new Map<string, Pick<Kept, 'key' | 'made'>>()
  readonly #safe = new Set<string>()
  /** Called when the browser has written something. */
  changed: () => void = () => undefined
  #last = 0
  /** Another page may send what is left here once this one is gone. */
  readonly close: () => void
  constructor(address: string, person: string, connection: string, keep: Keep) {
    this.connection = connection
    this.#address = address
    this.#person = person
    this.#keep = keep
    const { promise, resolve } = Promise.withResolvers<void>()
    this.close = resolve
    void globalThis.navigator?.locks?.request(lockOf(connection), () => promise)
  }
  #of(kind: Kept['kind'], id: string) {
    this.#last = Math.max(Date.now(), this.#last + 0.001)
    return {
      key: `${every}${this.connection}#${kind}#${id}`,
      address: this.#address,
      person: this.#person,
      connection: this.connection,
      made: this.#last,
    }
  }
  add(sent: SentChange, undone = false): void {
    const { changeId } = sent,
      made = this.#keys.get(changeId)?.made
    this.#put(
      {
        ...this.#of('change', changeId),
        ...(made === undefined ? {} : { made }),
        ...{ kind: 'change', sent },
        ...(undone ? { undone: true } : {}),
      },
      changeId,
    )
  }
  /** Only the newest words of a private note are kept. */
  addNote(round: string, id: string, note: KeptNote['note']): void {
    this.#put({ ...this.#of('note', id), kind: 'note', round, id, note }, id)
  }
  #put(row: Kept, id: string): void {
    this.#keys.set(id, row)
    this.#safe.delete(id)
    this.#keep.put(row).then(
      () => {
        if (!this.#keys.has(id)) return
        this.#safe.add(id)
        this.changed()
      },
      // The page then asks before it is closed, because isSafe stays false.
      () => undefined,
    )
  }
  /** The server has answered about it, or it was taken back here. */
  remove(id: string): void {
    const key = this.#keys.get(id)?.key
    this.#keys.delete(id)
    this.#safe.delete(id)
    if (key !== undefined) quietly(this.#keep.remove(key))
  }
  /** Whether everything that waits would survive if the page closed now. */
  get isSafe(): boolean {
    return [...this.#keys.keys()].every((id) => this.#safe.has(id))
  }
  /** Takes over what earlier pages of this person on this board left here. The changes keep the name of their page. */
  async adopt(): Promise<readonly Kept[]> {
    const adopted: Kept[] = []
    const left = async () =>
      (await parsed(this.#keep)).filter(
        (one) => one.person === this.#person && one.address === this.#address && one.connection !== this.connection,
      )
    await eachLeft(left, async (mine) => {
      for (const one of mine) {
        if (one.kind === 'change') this.add(one.sent, one.undone)
        else this.addNote(one.round, one.id, one.note)
        adopted.push(one)
        await this.#keep.remove(one.key).catch(() => undefined)
      }
    })
    return adopted.toSorted((a, b) => a.made - b.made)
  }
}

export interface LateChanges {
  readonly saved: number
  readonly refused: readonly {
    readonly board: string
    readonly says: string
    readonly message: string
    /** The person took it back, but it is on the board and can no longer be undone. */
    readonly stays?: true
  }[]
  /** Still in this browser, because the server could not be reached. */
  readonly left: number
}
const signedIn = Schema.Struct({ person: Schema.NullOr(Schema.Struct({ id: Schema.String })) })
const refusal = Schema.Struct({ refused: Schema.String, message: Schema.String })
const saved = Schema.Struct({
  change: Schema.Struct({ id: Schema.String, revision: Schema.Finite, session: Schema.String }),
})
const savedIn = async (answer: Response) =>
  ifReads(
    saved,
    await answer
      .clone()
      .json()
      .catch(() => undefined),
  )?.change

const waitingOf = async (person: string, server: string, keep: Keep): Promise<readonly Kept[]> =>
  (await parsed(keep)).filter((one) => one.person === person && one.address.startsWith(`${server}/api/boards/`))

export interface WaitingChanges {
  readonly count: number
  readonly boards: readonly string[]
}
/** What this browser still has to send for a person. */
export async function waitingChanges(person: string, server = '', keep = keptInBrowser): Promise<WaitingChanges> {
  const waiting = await waitingOf(person, server, keep)
  return { count: waiting.length, boards: [...new Set(waiting.map(({ address }) => boardIn(address)))] }
}
/** Takes what a person did not send out of this browser. It cannot be brought back. */
export async function forgetWaitingChanges(person: string, server = '', keep = keptInBrowser): Promise<void> {
  // An older release may have kept something that this one cannot read.
  const mine = Schema.Struct({
    key: Schema.String,
    person: Schema.optional(Schema.Literal(person)),
    address: Schema.optional(Schema.String),
  })
  for (const row of await keep.list(every)) {
    const { key, address = server } = ifReads(mine, row) ?? {}
    if (key !== undefined && address.startsWith(server)) await keep.remove(key).catch(() => undefined)
  }
}

/** Takes back what the server has after all. It is the same undo, however often it is sent. */
export const undoOf = ({ changeId, connection }: SentChange, change: string): SentUndo => ({
  changeId: `undo-${changeId}`,
  connection,
  undoes: change,
})
const request = (one: Kept, me: string): readonly [string, RequestInit] => {
  const as = `?as=${encodeURIComponent(me)}`,
    json = (body: unknown) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (one.kind === 'change') return [`${one.address}/changes${as}`, { method: 'POST', ...json(one.sent) }]
  return one.note === null
    ? [`${one.address}/private-note/${one.id}${as}`, { method: 'DELETE' }]
    : [`${one.address}/private-note${as}`, { method: 'POST', ...json({ round: one.round, ...one.note }) }]
}
async function takeBack(
  one: Extract<Kept, { kind: 'change' }>,
  me: string,
  answer: Response,
): Promise<Response | undefined> {
  const change = (await savedIn(answer))?.id
  if (change === undefined) return undefined
  return fetch(`${one.address}/undo?as=${encodeURIComponent(me)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(undoOf(one.sent, change)),
  }).catch(() => undefined)
}
/**
 * Sends what earlier pages of this browser could not send for the person who is signed in. Of one board only the
 * changes: the page that opens it goes on with the private notes. The server does a change once, however often it is
 * sent, so it does not matter how far an earlier page came.
 */
export async function sendLateChanges(board?: string, server = '', keep: Keep = keptInBrowser): Promise<LateChanges> {
  const all = `${server}/api/boards/`,
    only = `${all}${encodeURIComponent(board ?? '')}`
  let me: string | undefined
  const left = async (): Promise<readonly Kept[]> =>
    (await parsed(keep)).filter(
      ({ kind, address, person }) =>
        (me === undefined || person === me) &&
        (board === undefined ? address.startsWith(all) : kind === 'change' && address === only),
    )
  const result = { saved: 0, refused: [] as LateChanges['refused'][number][], left: 0 }
  if ((await left()).length === 0) return result
  const answer: unknown = await fetch(`${server}/api/me`).then(
    (response) => response.json(),
    () => undefined,
  )
  me = ifReads(signedIn, answer)?.person?.id
  if (me === undefined) return result
  const as = me
  await eachLeft(left, async (mine) => {
    const own = new OwnChanges('')
    for (const [index, left] of mine.entries()) {
      const one = left.kind === 'change' ? { ...left, sent: own.onTop(left.sent) } : left,
        isUndone = one.kind === 'change' && one.undone === true,
        first = await fetch(...request(one, as)).catch(() => undefined),
        response = isUndone && first?.ok === true ? await takeBack(one, as, first) : first
      for (const answer of new Set([first, response])) {
        const change = answer?.ok === true && one.kind === 'change' ? await savedIn(answer) : undefined
        if (change !== undefined) own.saved(change)
      }
      if (response === undefined || response.status >= 500 || response.status === 429 || response.status === 401) {
        result.left += mine.length - index
        return
      }
      if (!response.ok && (!isUndone || first?.ok === true)) {
        const why = ifReads(refusal, await response.json().catch(() => undefined))
        const message = why === undefined ? phrase('The server refused this change') : reasonOf(why)
        const says = one.kind === 'change' ? one.sent.says : (one.note?.words ?? phrase('Delete a private note'))
        result.refused.push({
          ...{ board: boardIn(one.address), says: nameIn(says), message },
          ...(isUndone ? { stays: true } : {}),
        })
      } else if (!isUndone) result.saved++
      await keep.remove(one.key).catch(() => undefined)
    }
  })
  return result
}
/** What to tell the person about it, or nothing if there was nothing. */
export function lateInWords(
  { saved, refused, left }: LateChanges,
  titleOf?: (board: string) => string,
): readonly string[] {
  return [
    ...(saved === 0
      ? []
      : [
          phrase(
            '{count} change you made without a connection is saved now|{count} changes you made without a connection are saved now',
            { count: saved },
          ),
        ]),
    ...refused.map(({ board, says, message, stays }) => {
      const change =
        titleOf === undefined
          ? phrase('“{says}”', { says })
          : phrase('“{says}” on {board}', { says, board: titleOf(board) })
      return stays
        ? phrase('{change}, taken back without a connection, is still there. {message}', { change, message })
        : phrase('{change}, made without a connection, was not saved. {message}', { change, message })
    }),
    ...(left === 0
      ? []
      : [
          phrase(
            '{count} change from before could not be sent yet. This browser keeps them and tries again next time|{count} changes from before could not be sent yet. This browser keeps them and tries again next time',
            { count: left },
          ),
        ]),
  ]
}
