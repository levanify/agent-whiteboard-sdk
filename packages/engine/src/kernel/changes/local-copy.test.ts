import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { type Context, defineEdit, defineInverse, undoWith } from '../define/edit.ts'
import { exactly } from '../define/exactly.ts'
import { Amount, ChangeId, Revision, record, UserText } from '../define/ids.ts'
import { mustBe } from '../define/must-be.ts'
import { placeFrom } from '../define/place.ts'
import { refuse } from '../define/refusal.ts'
import { defineType } from '../define/type.ts'
import type { Change, Recorded } from './change.ts'
import { LocalCopy } from './local-copy.ts'
import { OpenArtifact } from './open-artifact.ts'

interface Reader {
  readonly values: ReadonlyMap<string, number>
  readonly total: number
}
class Page implements Reader {
  readonly #values: Map<string, number>
  #total: number
  constructor(values: ReadonlyMap<string, number>, total: number) {
    this.#values = new Map(values)
    this.#total = total
  }
  get values(): ReadonlyMap<string, number> {
    return this.#values
  }
  get total(): number {
    return this.#total
  }
  readonly put = (key: string, value: number | null): number | undefined => {
    const before = this.#values.get(key)
    if (value === null) this.#values.delete(key)
    else this.#values.set(key, value)
    return before
  }
  readonly putTotal = (total: number): number => {
    const before = this.#total
    this.#total = total
    return before
  }
}
const Put = record({ key: UserText, value: Schema.NullOr(Amount) })
const put = defineInverse<Reader, Page>()({
  name: 'put',
  version: 1,
  stored: Put,
  refuses: [],
  check: () => undefined,
  touches: (_s, e) => [{ writes: placeFrom(e.key), what: 'content' }],
  apply: (state, e) => change(state, e.key, e.value),
})
function change(state: Page, key: UserText, value: number | null): ReturnType<typeof undoWith<Page, typeof Put.Type>> {
  const before = state.put(key, value)
  return undoWith(put, { key, value: before === undefined ? null : mustBe(Amount, before) })
}
const write = defineEdit<Reader, Page>()({
  name: 'write',
  version: 1,
  role: 'editor',
  says: 'Writes a number',
  input: exactly({ key: Schema.String, value: Schema.Finite }),
  stored: Put,
  refuses: ['deleted'],
  resolve: (_s, i) => ({ key: mustBe(UserText, i.key), value: mustBe(Amount, i.value) }),
  check: (state, e) =>
    state.values.get('closed') === 1 && e.key !== 'closed' ? refuse('deleted', 'Closed') : undefined,
  touches: (_s, e) => [{ writes: placeFrom(e.key), what: 'content' }],
  apply: (state, e) => change(state, e.key, e.value),
  example: { key: 'a', value: 1 },
})
const keepTotal = defineEdit<Reader, Page>()({
  name: 'keepTotal',
  version: 1,
  role: 'editor',
  says: 'Writes the total as a number',
  input: exactly({ key: Schema.String }),
  stored: Put,
  refuses: [],
  resolve: (state, { key }) => ({ key: mustBe(UserText, key), value: mustBe(Amount, state.total) }),
  check: () => undefined,
  touches: (_s, e) => [{ writes: placeFrom(e.key), what: 'content' }],
  apply: (state, e) => change(state, e.key, e.value),
  example: { key: 'a' },
})
const sum = ({ values }: Reader): number => [...values.values()].reduce((a, b) => a + b, 0)
const Total = Schema.Finite
const page = defineType<Reader, Page>()({
  name: 'page',
  edits: [write, keepTotal],
  inverses: [put],
  empty: () => new Uint8Array(),
  open: (bytes) => {
    const [values, total] = mustBe(
      Schema.Tuple([Schema.Array(Schema.Tuple([Schema.String, Schema.Finite])), Schema.Finite]),
      JSON.parse(new TextDecoder().decode(bytes)),
    )
    return new Page(new Map(values), total)
  },
  save: (state) =>
    new TextEncoder().encode(JSON.stringify([[...state.values].sort(([a], [b]) => a.localeCompare(b)), state.total])),
  overlaps: (_s, a, b) => a === b,
  settle: (state) => {
    const after = sum(state),
      before = state.putTotal(after)
    return { before, after, count: 1 }
  },
  putResults: (state, results) => {
    state.putTotal(mustBe(Total, results))
  },
  midway: {
    behind: (state) => state.total !== sum(state),
    joined: (state, early, last) => ({
      before: early[0]?.before ?? last?.before,
      after: state.total,
      count: early.length,
    }),
    putEarlier: (state, results, editsBefore) => {
      if (editsBefore === 0) state.putTotal(mustBe(Total, results))
    },
    settlingFirst: (state, settleNow) => ({
      values: state.values,
      get total() {
        settleNow()
        return state.total
      },
    }),
  },
})
const start = new TextEncoder().encode(
  JSON.stringify([
    [
      ['a', 1],
      ['b', 2],
    ],
    3,
  ]),
)
const context: Context = {
  ids: { next: () => 'x' },
  author: 'ana',
  now: '2026-12-19T00:00:00Z',
  upload: () => undefined,
}
const settle = { now: context.now, fresh: 'no' } as const
const accepted = (recorded: Recorded, revision: number, changeId: string): Change => ({
  id: mustBe(ChangeId, `h_${revision}`),
  revision: mustBe(Revision, revision),
  changeId,
  by: 'x',
  byName: 'X',
  via: 'web',
  session: 's',
  at: context.now,
  undoes: [],
  says: '',
  recorded,
})
const text = (copy: { readonly reader: Reader }): string => new TextDecoder().decode(page.save(copy.reader))

type Note = { readonly to: 'ana' | 'ben'; readonly change?: Change; readonly refused?: number }
function play(order: readonly number[]): readonly [string, string, string, number] {
  const server = new OpenArtifact(page, start),
    copies = { ana: new LocalCopy(page, start, 0), ben: new LocalCopy(page, start, 0) }
  const toServer: {
      readonly from: 'ana' | 'ben'
      readonly turn: number
      readonly changeId: string
      readonly recorded: Recorded
    }[] = [],
    notes: Note[] = []
  let revision = 0,
    lost = 0,
    n = 0
  const plans = {
      ana: [
        ['a', 10],
        ['a', 11],
        ['closed', 1],
      ],
      ben: [
        ['a', 20],
        ['b', 21],
        ['c', 5],
      ],
    } as const,
    next = { ana: 0, ben: 0 }
  const steps = [
    ...(['ana', 'ben'] as const).map((who) => () => {
      const plan = plans[who][next[who]]
      if (plan === undefined) return false
      next[who]++
      const made = copies[who].edit([{ edit: 'write', key: plan[0], value: plan[1] }], context, `${who}${n++}`, '')
      if (!('refusal' in made))
        toServer.push({ from: who, turn: made.turn, changeId: made.changeId, recorded: made.recorded })
      return true
    }),
    () => {
      const message = toServer.shift()
      if (message === undefined) return false
      const result = server.accept(message.recorded.edits, settle)
      if ('refusal' in result) notes.push({ to: message.from, refused: message.turn })
      else {
        const change = accepted(result, ++revision, message.changeId)
        notes.push({ to: 'ana', change }, { to: 'ben', change })
      }
      return true
    },
    ...(['ana', 'ben'] as const).map((who) => () => {
      const at = notes.findIndex((m) => m.to === who),
        [note] = at < 0 ? [] : notes.splice(at, 1)
      if (note === undefined) return false
      lost +=
        note.change === undefined
          ? copies[who].refused(note.refused ?? 0, refuse('deleted', 'Closed')).length
          : copies[who].take(note.change).length
      return true
    }),
  ]
  for (const step of order) steps[step % steps.length]?.()
  while (steps.some((step) => step())) lost += 0
  return [text({ reader: server.reader }), text(copies.ana), text(copies.ben), lost]
}

describe('a copy in the browser', () => {
  it('C01 ends like the server, in whatever order things arrive', () => {
    let seed = 7,
      refusals = 0
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed
    }
    const wrong: string[] = []
    for (let i = 0; i < 3_000; i++) {
      const order = Array.from({ length: 24 }, () => random() >> 8),
        [server, ana, ben, lost] = play(order)
      refusals += lost
      if (server !== ana || server !== ben) wrong.push(order.join(','))
    }
    expect(wrong).toEqual([])
    expect(refusals).toBeGreaterThan(100)
  })
  it('C01 shows the last thing typed, while older answers arrive', () => {
    const copy = new LocalCopy(page, start, 0),
      server = new OpenArtifact(page, start)
    const one = copy.edit([{ edit: 'write', key: 'a', value: 7 }], context, 'c1', ''),
      two = copy.edit([{ edit: 'write', key: 'a', value: 9 }], context, 'c2', '')
    if ('refusal' in one || 'refusal' in two) throw new Error('refused')
    const saved = server.accept(one.recorded.edits, settle)
    if ('refusal' in saved) throw new Error('refused')
    copy.take(accepted(saved, 1, 'c1'))
    expect(copy.reader.values.get('a')).toBe(9)
    expect(copy.waiting.length).toBe(1)
  })
  it('K26 shows the last thing typed the whole time, also when the answer to it comes first, comes twice or comes after a refusal', () => {
    const copy = new LocalCopy(page, start, 0),
      server = new OpenArtifact(page, start),
      shown: (number | undefined)[] = [],
      look = (): void => {
        shown.push(copy.reader.values.get('a'))
      }
    const typed = [7, 9, 11].map((value, i) => {
      const made = copy.edit([{ edit: 'write', key: 'a', value }], context, `c${i}`, '')
      if ('refusal' in made) throw new Error('refused')
      return made
    })
    const answers = typed.slice(0, 2).map((made, i) => {
      const saved = server.accept(made.recorded.edits, settle)
      if ('refusal' in saved) throw new Error('refused')
      return accepted(saved, i + 1, `c${i}`)
    })
    const [first, second] = answers,
      last = typed[2]
    if (first === undefined || second === undefined || last === undefined) throw new Error('Nothing was saved')
    look()
    expect(() => copy.take(second)).toThrow(Error)
    look()
    for (const answer of [first, first, second, first]) {
      copy.take(answer)
      look()
    }
    expect(shown).toEqual([11, 11, 11, 11, 11, 11])
    expect([copy.reader.total, copy.revision, copy.waiting.length]).toEqual([11, 2, 1])
    expect(copy.refused(last.turn, refuse('deleted', 'Closed'))).toHaveLength(1)
    look()
    copy.take(second)
    look()
    expect(shown.slice(-2)).toEqual([9, 9])
  })
  it('C01 leaves an edit that reads results to the server until the results are there', () => {
    let left = 0
    const copy = new LocalCopy(page, start, 0),
      server = new OpenArtifact(page, start),
      asks = {
        ...context,
        leaveToServer: () => {
          left++
        },
      },
      keep = [{ edit: 'keepTotal', key: 'c' }]
    const one = copy.edit([{ edit: 'write', key: 'a', value: 7 }], asks, 'c1', '')
    if ('refusal' in one) throw new Error('refused')
    expect('refusal' in copy.edit(keep, asks, 'c2', '')).toBe(true)
    expect([left, copy.waiting.length]).toEqual([1, 1])
    const saved = server.accept(one.recorded.edits, settle)
    if ('refusal' in saved) throw new Error('refused')
    copy.take(accepted(saved, 1, 'c1'))
    expect('refusal' in copy.edit(keep, asks, 'c3', '')).toBe(false)
    expect([left, copy.reader.values.get('c')]).toEqual([1, 9])
  })
  it('A01 works results out before an edit of the same request that reads them', () => {
    const file = new OpenArtifact(page, start),
      made = file.request(
        [
          { edit: 'write', key: 'a', value: 7 },
          { edit: 'keepTotal', key: 'c' },
          { edit: 'write', key: 'b', value: 0 },
        ],
        context,
        settle,
      )
    if ('refusal' in made) throw new Error('refused')
    expect([file.reader.values.get('c'), file.reader.total]).toEqual([9, 16])
    file.takeBack(made)
    expect(text(file)).toBe(new TextDecoder().decode(start))
  })
})
