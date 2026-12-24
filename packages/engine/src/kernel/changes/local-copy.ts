import type { Context, RawEdit } from '../define/edit.ts'
import type { Refusal } from '../define/refusal.ts'
import type { ArtifactType } from '../define/type.ts'
import type { Change, Recorded, StoredEdit } from './change.ts'
import { OldNumbers } from './old-numbers.ts'
import { type Attempt, type Guard, OpenArtifact } from './open-artifact.ts'

export interface Waiting {
  readonly turn: number
  readonly base: number
  readonly changeId: string
  readonly recorded: Recorded
  readonly says: string
  readonly results: 'same' | 'behind'
}
export interface Lost {
  readonly turn: number
  readonly changeId: string
  readonly edits: readonly StoredEdit[]
  readonly says: string
  readonly reason: string
  readonly message: string
}

export class LocalCopy<Reader, Writer extends Reader> {
  readonly #type: ArtifactType<string, Reader, Writer>
  readonly #guard: () => Guard
  #file: OpenArtifact<Reader, Writer>
  #revision: number
  #waiting: readonly Waiting[] = []
  #turn = 0
  #version = 0
  constructor(
    type: ArtifactType<string, Reader, Writer>,
    snapshot: Uint8Array,
    revision: number,
    guard: () => Guard = () => ({}),
  ) {
    this.#guard = guard
    this.#type = type
    this.#file = new OpenArtifact(type, snapshot)
    this.#revision = revision
  }
  get reader(): Reader {
    return this.#file.reader
  }
  get revision(): number {
    return this.#revision
  }
  get version(): number {
    return this.#version
  }
  get waiting(): readonly Waiting[] {
    return this.#waiting
  }

  edit(
    edits: readonly RawEdit[],
    context: Context,
    changeId: string,
    says: string,
    since = this.#revision,
  ): Waiting | Attempt {
    const old = new OldNumbers(edits, () => undefined),
      results = this.#waiting.some((w) => w.results === 'behind') ? 'behind' : 'up to date'
    const recorded = old.through(context, (asked, its) =>
      this.#file.request(asked, its, undefined, this.#guard(), results),
    )
    return this.#wait(recorded, changeId, `${says}${old.saidBy(context.authorName ?? 'somebody')}`, since)
  }
  again(edits: readonly StoredEdit[], changeId: string, says: string, since = this.#revision): Waiting | Attempt {
    return this.#wait(this.#file.accept(edits, undefined, this.#guard()), changeId, says, since)
  }
  #results(): Waiting['results'] {
    return this.#file.behind ? 'behind' : 'same'
  }
  #wait(recorded: Recorded | Attempt, changeId: string, says: string, since: number): Waiting | Attempt {
    if ('refusal' in recorded) return recorded
    const under = this.#waiting.filter((w) => this.#file.clashes(recorded.touched, w.recorded.touched)),
      base = Math.min(since, this.#revision, ...under.map((w) => w.base))
    const waiting = { turn: ++this.#turn, base, changeId, recorded, says, results: this.#results() }
    this.#waiting = [...this.#waiting, waiting]
    this.#version++
    return waiting
  }

  /** Several are taken in one step, so that what waits here has to fit only after the last of them. */
  take(...changes: readonly Change[]): readonly Lost[] {
    const news = changes.filter(({ revision }) => revision > this.#revision)
    if (news.length === 0) return []
    if (news.some(({ revision }, at) => revision !== this.#revision + 1 + at)) throw new Error('A change is missing')
    const ids = new Set(news.map(({ changeId }) => changeId)),
      others = this.#waiting.filter(({ changeId }) => !ids.has(changeId)),
      [only] = news
    this.#version++
    if (news.length === 1 && only !== undefined && this.#waiting.length === 1 && others.length === 0) {
      this.#waiting = []
      this.#revision = only.revision
      if (only.recorded.results !== undefined) this.#file.replay({ edits: [], results: only.recorded.results })
      return []
    }
    return this.#below(others, () => {
      for (const { recorded, revision } of news) {
        this.#file.replay(recorded)
        this.#revision = revision
      }
    })
  }
  /** It waits no more: its person took it back, or it is on the board already because an earlier page sent it. */
  drop(turn: number): readonly Lost[] {
    this.#version++
    return this.#below(
      this.#waiting.filter((w) => w.turn !== turn),
      () => undefined,
    )
  }
  refused(turn: number, refusal: Pick<Refusal, 'refused' | 'message'>): readonly Lost[] {
    const lost = this.#waiting.find((w) => w.turn === turn)
    if (lost === undefined) return []
    this.#version++
    const others = this.#below(
      this.#waiting.filter((w) => w !== lost),
      () => undefined,
    )
    return [
      {
        turn,
        changeId: lost.changeId,
        edits: lost.recorded.edits,
        says: lost.says,
        reason: refusal.refused,
        message: refusal.message,
      },
      ...others,
    ]
  }
  reload(snapshot: Uint8Array, revision: number, saved: ReadonlySet<string>): readonly Lost[] {
    const again = this.#waiting.filter((w) => !saved.has(w.changeId))
    this.#file = new OpenArtifact(this.#type, snapshot)
    this.#revision = revision
    this.#waiting = []
    this.#version++
    return this.#again(again)
  }

  #below(keep: readonly Waiting[], change: () => void): readonly Lost[] {
    const waiting = this.#waiting
    for (const w of [...waiting].reverse()) this.#file.takeBack(w.recorded)
    this.#waiting = []
    try {
      change()
    } catch (error) {
      // A newer server can send what this copy cannot play. What waits here is still to be saved.
      this.#again(waiting)
      throw error
    }
    return this.#again(keep)
  }
  #again(list: readonly Waiting[]): readonly Lost[] {
    const lost: Lost[] = []
    for (const w of list) {
      const recorded = this.#file.accept(w.recorded.edits, undefined, this.#guard())
      if ('refusal' in recorded)
        lost.push({
          turn: w.turn,
          changeId: w.changeId,
          edits: w.recorded.edits,
          says: w.says,
          reason: recorded.refusal.refused,
          message: recorded.refusal.message,
        })
      else this.#waiting = [...this.#waiting, { ...w, recorded, results: this.#results() }]
    }
    return lost
  }
}
