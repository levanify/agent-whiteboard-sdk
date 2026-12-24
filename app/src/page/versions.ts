import { type Difference, differences } from '@agent-whiteboard/engine'
import { StillBoard } from '@agent-whiteboard/react'
import { Resource } from './resource.ts'
import { ask, snapshot } from './server.ts'

export interface Wanted {
  readonly at: number
  /** Another revision to compare with. */
  readonly with?: number | undefined
}
export interface Seen extends Wanted {
  readonly board: StillBoard
  /** From the older to the newer of the two. */
  readonly found?: readonly Difference[]
}
/** Loads earlier versions of one board. What is on screen stays until the next one is there. */
export class Versions {
  readonly #load = new Map<number, Promise<StillBoard>>()
  readonly #path: string
  readonly #title: string
  #wanted: Wanted
  constructor(path: string, title: string, latest: number) {
    this.#path = path
    this.#title = title
    this.#wanted = { at: latest }
  }
  #version(revision: number): Promise<StillBoard> {
    const known =
      this.#load.get(revision) ??
      ask('GET', `${this.#path}/versions/${revision}`, snapshot).then(
        ({ snapshot }) => new StillBoard('a_version', this.#title, revision, new TextEncoder().encode(snapshot)),
      )
    this.#load.set(revision, known)
    known.catch(() => this.#load.delete(revision))
    return known
  }
  readonly seen = new Resource<Seen>(async () => {
    const wanted = this.#wanted,
      other = wanted.with
    if (other === undefined || other === wanted.at) return { at: wanted.at, board: await this.#version(wanted.at) }
    const [older, newer] = await Promise.all([
      this.#version(Math.min(wanted.at, other)),
      this.#version(Math.max(wanted.at, other)),
    ])
    return { ...wanted, board: newer, found: differences(older.view().reader, newer.view().reader) }
  })
  readonly show = (wanted: Wanted): Promise<void> => {
    this.#wanted = wanted
    return this.seen.refresh()
  }
}
