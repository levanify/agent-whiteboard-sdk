import { isRefusal, type LiveEvent, type PersonHere } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import { newId } from './tokens.ts'

interface Guest {
  readonly board: string
  readonly person: string
  here: PersonHere
  readonly send: (event: LiveEvent) => void
}

/** Who has which board open, and what each of them is told. */
export class Rooms {
  readonly #boards: Boards
  readonly #guests = new Map<string, Guest>()
  constructor(boards: Boards) {
    this.#boards = boards
    boards.listen((board, event, only) => {
      for (const [connection, guest] of this.#guests) {
        if (guest.board !== board || (only !== undefined && guest.person !== only)) continue
        guest.send(event)
        if (event.kind === 'closed') this.#guests.delete(connection)
      }
      if (event.kind === 'closed') this.#tellWho(board)
    })
  }
  /** Sends what was missed since that revision, then everything that follows. */
  join(actor: Actor, board: string, after: number, send: (event: LiveEvent) => void): () => void {
    const role = this.#boards.access(actor, board)
    if (isRefusal(role)) {
      send({ kind: 'closed', why: 'no_access' })
      return () => undefined
    }
    const connection = newId('c_'),
      { id, name } = actor.person
    this.#guests.set(connection, { board, person: id, here: { id, name, connection }, send })
    send({ kind: 'board', title: this.#boards.title(board), role })
    for (const change of this.#boards.changesAfter(board, after)) send({ kind: 'changed', change })
    this.#tellWho(board)
    return () => {
      if (this.#guests.delete(connection)) this.#tellWho(board)
    }
  }
  /** All windows of one person on this board move together: a place is where the person is. */
  here(actor: Actor, board: string, place: string): void {
    for (const guest of this.#guests.values())
      if (guest.board === board && guest.person === actor.person.id) guest.here = { ...guest.here, place }
    this.#tellWho(board)
  }
  #tellWho(board: string): void {
    const guests = [...this.#guests.values()].filter((guest) => guest.board === board),
      people = [...new Map(guests.map((guest) => [guest.person, guest.here])).values()]
    for (const guest of guests) guest.send({ kind: 'people', people })
  }
}
