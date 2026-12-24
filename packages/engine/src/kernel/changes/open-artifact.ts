import { type Context, type Prepared, type RawEdit, replay, type Undo } from '../define/edit.ts'
import { clash, type Touch } from '../define/place.ts'
import { isRefusal, type Refusal, refuse } from '../define/refusal.ts'
import type { ArtifactType, EditPrincipal, SettleContext, Settled, SettledMidway } from '../define/type.ts'
import type { Recorded, StoredEdit } from './change.ts'

export interface Unsettled extends Pick<Recorded, 'edits' | 'undo' | 'touched'> {
  readonly startsFrom: readonly unknown[]
}
export interface Attempt {
  readonly refusal: Refusal
  readonly index: number
  readonly unsettled?: Unsettled
}
export interface Guard {
  readonly principal?: EditPrincipal
  readonly allow?: (touches: readonly Touch[], edit: string, index: number) => Refusal | undefined
  readonly meant?: (touches: readonly Touch[]) => Refusal | undefined
}

export class OpenArtifact<Reader, Writer extends Reader> {
  readonly #type: ArtifactType<string, Reader, Writer>
  #open: Writer | undefined
  constructor(type: ArtifactType<string, Reader, Writer>, snapshot: Uint8Array) {
    this.#type = type
    this.#open = type.open(snapshot)
  }
  get #state(): Writer {
    if (this.#open === undefined) throw new Error('This file is closed')
    return this.#open
  }
  close(): void {
    if (this.#open !== undefined) this.#type.close?.(this.#open)
    this.#open = undefined
  }
  get type(): string {
    return this.#type.name
  }
  get reader(): Reader {
    return this.#state
  }
  save(): Uint8Array {
    return this.#type.save(this.#state)
  }

  get behind(): boolean {
    return this.#type.midway?.behind(this.#state) === true
  }
  request(
    edits: readonly RawEdit[],
    context: Context,
    settle: SettleContext | undefined,
    guard: Guard = {},
    results: 'up to date' | 'behind' = 'up to date',
  ): Recorded | Attempt {
    this.#type.begin?.(this.#state, 'said')
    const leave = new Error('A result is needed that is not calculated yet'),
      first =
        settle !== undefined
          ? undefined
          : (): void => {
              if (results === 'behind' || this.behind) throw leave
            }
    const follow = this.#type.follow
    return this.#together(
      edits,
      settle,
      guard,
      (raw, index, settled) => {
        const edit = this.#type.listed(raw.edit)
        if (edit === undefined) return refuse('invalid', `A ${this.#type.name} has no edit called ${raw.edit}`)
        const { edit: _name, ...input } = raw
        try {
          return edit.prepare(this.#state, input, { ...context, later: edits.slice(index + 1) }, settled)
        } catch (problem) {
          if (problem !== leave) throw problem
          context.leaveToServer?.()
          return refuse('invalid', `${raw.edit} needs results that are not calculated yet`)
        }
      },
      {
        ...{ first, always: results === 'behind' },
        ...(follow && { follow: (touched: readonly Touch[]) => follow(this.#state, touched) }),
      },
    )
  }
  accept(
    edits: readonly StoredEdit[],
    settle: SettleContext | undefined,
    guard: Guard = {},
    from: 'person' | 'undo' | 'projection' = 'person',
    startsFrom: readonly unknown[] = [],
  ): Recorded | Attempt {
    this.#type.begin?.(this.#state, 'stored')
    return this.#together(
      edits,
      settle,
      guard,
      (stored, _index, settled) => {
        const step = from === 'person' ? this.#type.listed(stored.edit) : this.#type.step(stored.edit)
        if (step === undefined) return refuse('invalid', `A ${this.#type.name} has no edit called ${stored.edit}`)
        const newest = this.#type.inNewestShape(stored)
        return isRefusal(newest) ? newest : step.confirm(this.#state, newest.recorded, settled)
      },
      { startsFrom, authorizes: from !== 'projection' },
    )
  }
  replay(recorded: Pick<Recorded, 'edits' | 'results'>): void {
    for (const stored of recorded.edits) this.#replay(stored)
    if (recorded.results !== undefined) this.#type.putResults(this.#state, recorded.results)
  }
  takeBack(recorded: Pick<Recorded, 'undo' | 'resultsBefore'>): void {
    const putEarlier = (editsBefore: number): void => {
      if (recorded.resultsBefore !== undefined)
        this.#type.midway?.putEarlier(this.#state, recorded.resultsBefore, editsBefore)
    }
    if (recorded.resultsBefore !== undefined) this.#type.putResults(this.#state, recorded.resultsBefore)
    for (const [i, stored] of recorded.undo.entries()) {
      putEarlier(recorded.undo.length - i)
      this.#replay(stored)
    }
    putEarlier(0)
    this.#type.begin?.(this.#state, 'stored')
  }
  clashes(mine: readonly Touch[], theirs: readonly Touch[]): boolean {
    const overlap = this.#type.overlapIn(this.#state)
    return mine.some((a) => theirs.some((b) => clash(a, b, overlap)))
  }
  settle(context: SettleContext): Settled {
    return this.#type.settle(this.#state, context) ?? { after: undefined, before: undefined, count: 0 }
  }

  settledWith({ edits, undo, startsFrom }: Unsettled, context: SettleContext): Settled {
    this.replay({ edits, results: undefined })
    for (const results of startsFrom) this.#type.startFrom?.(this.#state, results)
    const settled = this.settle(context)
    this.takeBack({ undo, resultsBefore: settled.before })
    return settled
  }

  #replay(stored: StoredEdit): void {
    const step = this.#type.step(stored.edit)
    if (step === undefined) throw new Error(`A ${this.#type.name} has no edit called ${stored.edit}`)
    const newest = this.#type.inNewestShape(stored)
    if (isRefusal(newest)) throw new Error(newest.message)
    replay(step, this.#state, newest.recorded)
  }
  #together<T extends { readonly edit: string }>(
    edits: readonly T[],
    settle: SettleContext | undefined,
    guard: Guard,
    prepare: (edit: T, index: number, settled: Reader | undefined) => Prepared<Writer> | Refusal,
    {
      startsFrom = [],
      first,
      always = false,
      authorizes = true,
      follow,
    }: {
      readonly startsFrom?: readonly unknown[]
      readonly first?: (() => void) | undefined
      readonly always?: boolean
      readonly authorizes?: boolean
      readonly follow?: (touched: readonly Touch[]) => Iterable<T>
    },
  ): Recorded | Attempt {
    const authorize = authorizes ? this.#type.authorize : undefined
    const restore = this.#type.checkpoint?.(this.#state)
    const takenBack = (results: unknown): void => {
      this.takeBack({ undo, resultsBefore: results })
      restore?.()
    }
    const done: StoredEdit[] = [],
      undo: StoredEdit[] = [],
      touched: Touch[] = [],
      early: SettledMidway[] = [],
      joined = (last?: Settled): Settled | undefined => this.#type.midway?.joined(this.#state, early, last)
    const settleNow =
      first ??
      (settle === undefined || startsFrom.length > 0
        ? undefined
        : (): void => {
            if (this.behind) early.push({ ...this.settle({ ...settle, fresh: 'no' }), editsBefore: done.length })
          })
    const run = (edit: T, index: number): Refusal | undefined => {
      const settled =
          settleNow !== undefined && (always || this.behind)
            ? this.#type.midway?.settlingFirst(this.#state, settleNow)
            : undefined,
        prepared = prepare(edit, index, settled)
      if (isRefusal(prepared)) return prepared
      const refused =
        guard.allow?.(prepared.touches, prepared.edit, index) ??
        authorize?.(
          this.#state,
          { kind: 'edit', edit: prepared.edit, recorded: prepared.recorded, touches: prepared.touches },
          guard.principal,
        )
      if (refused !== undefined) return refused
      const result = prepared.run(this.#state)
      if (isRefusal(result)) return result
      done.push({ edit: prepared.edit, version: prepared.version, recorded: prepared.recorded })
      undo.unshift(stored(result))
      touched.push(...prepared.touches)
      return undefined
    }
    try {
      for (const [index, edit] of edits.entries()) {
        const refusal = run(edit, index)
        if (refusal === undefined) continue
        takenBack(early.length === 0 ? undefined : joined()?.before)
        return { refusal, index }
      }
      // Nobody asked for these, so one that cannot be done is left out.
      for (const edit of follow?.(touched) ?? []) run(edit, edits.length - 1)
      if (settle !== undefined)
        for (const results of startsFrom) if (results !== undefined) this.#type.startFrom?.(this.#state, results)
      const last = settle === undefined ? { after: undefined, before: undefined, count: 0 } : this.settle(settle),
        settled = early.length === 0 ? last : (joined(last) ?? last)
      if (settle?.atMost !== undefined && (last.unfinished === true || early.some((e) => e.unfinished === true))) {
        takenBack(settled.before)
        return {
          refusal: early.length === 0 ? tooMuch() : tooMuchTogether(),
          index: 0,
          ...(early.length === 0
            ? {
                unsettled: {
                  edits: done,
                  undo,
                  touched,
                  startsFrom: startsFrom.filter((results) => results !== undefined),
                },
              }
            : {}),
        }
      }
      const meant = [...early, last].flatMap((s) => s.meant ?? []),
        no =
          meant.length === 0
            ? undefined
            : (guard.meant?.(meant) ?? authorize?.(this.#state, { kind: 'settled', touches: meant }, guard.principal))
      if (no !== undefined) {
        takenBack(settled.before)
        return { refusal: no, index: 0 }
      }
      return {
        edits: done,
        undo,
        touched: [...touched, ...meant],
        results: settled.after,
        resultsBefore: settled.before,
        moved: settled.count,
      }
    } catch (error) {
      takenBack(early.length === 0 ? undefined : joined()?.before)
      throw error
    }
  }
}
const tooMuch = (): Refusal =>
  refuse(
    'too_large',
    'These formulas need more work than we can do here. Use smaller ranges, or fewer of them at a time',
  )
const tooMuchTogether = (): Refusal =>
  refuse(
    'too_large',
    'Some of these changes use results of the others, and those take too long to work out in one request. Send the changes one at a time',
  )
const stored = (undo: Undo<never>): StoredEdit => ({ edit: undo.edit, version: undo.version, recorded: undo.recorded })
