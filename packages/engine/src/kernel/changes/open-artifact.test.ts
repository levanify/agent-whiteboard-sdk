import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { type Context, defineEdit, defineInverse, type Inverse, undoWith } from '../define/edit.ts'
import { exactly } from '../define/exactly.ts'
import { Amount, lastingText, record, UserText } from '../define/ids.ts'
import { olderShape } from '../define/older-shape.ts'
import { placeFrom, type Touch } from '../define/place.ts'
import { mustBe } from '../define/read-as.ts'
import { defineType } from '../define/type.ts'
import { OpenArtifact } from './open-artifact.ts'

interface Reader {
  readonly lines: readonly string[]
  readonly total: number
}
class Lines implements Reader {
  readonly #lines: string[]
  #total = 0
  constructor(lines: readonly string[]) {
    this.#lines = [...lines]
  }
  get lines(): readonly string[] {
    return this.#lines
  }
  get total(): number {
    return this.#total
  }
  readonly add = (line: string): void => {
    this.#lines.push(line)
  }
  readonly drop = (): void => {
    this.#lines.pop()
  }
  readonly close = (): void => {
    this.#lines.length = 0
  }
  readonly count = (total: number): void => {
    this.#total = total
  }
}
const Short = lastingText('Short', 10),
  Stored = record({ line: UserText })
const drop: Inverse<Reader, Lines, 'drop', typeof Stored.Type> = defineInverse<Reader, Lines>()({
  name: 'drop',
  version: 1,
  stored: Stored,
  refuses: [],
  check: () => undefined,
  touches: () => [{ writes: placeFrom('end'), what: 'content' }],
  apply: (state, e) => {
    state.drop()
    return undoWith(drop, e)
  },
})
const add = defineEdit<Reader, Lines>()({
  name: 'add',
  version: 1,
  role: 'editor',
  says: 'Adds a line',
  input: exactly({ line: Schema.String }),
  stored: Stored,
  refuses: [],
  check: () => undefined,
  touches: () => [{ writes: placeFrom('end'), what: 'content' }],
  example: { line: 'a' },
  resolve: (state, { line }) => {
    if (line === 'breaks') throw new RangeError(`There are ${state.lines.length}`)
    return { line: mustBe(UserText, mustBe(Short, line)) }
  },
  apply: (state, e) => {
    if (e.line === 'fails') throw new RangeError('Not written')
    state.add(e.line)
    return undoWith(drop, e)
  },
})
const type = defineType<Reader, Lines>()({
  name: 'lines',
  edits: [add],
  inverses: [drop],
  close: (state) => {
    state.close()
  },
  empty: () => new Uint8Array(),
  open: (bytes) => new Lines(mustBe(Schema.Array(Schema.String), JSON.parse(new TextDecoder().decode(bytes)))),
  save: ({ lines }) => new TextEncoder().encode(JSON.stringify(lines)),
  overlaps: (_s, a, b) => a === b,
  putResults: (state, results) => {
    state.count(mustBe(Amount, results))
  },
  settle: (state) => {
    if (state.lines.includes('uncounted')) throw new RangeError('Not counted')
    state.count(state.lines.length)
    return undefined
  },
})
const context: Context = {
  ids: { next: () => 'x' },
  author: 'ana',
  now: '2026-12-19T00:00:00Z',
  upload: () => undefined,
}
const opened = () => new OpenArtifact(type, new TextEncoder().encode('["first"]')),
  settling = { now: context.now, fresh: 'no' } as const
const adding = (...lines: readonly string[]) => lines.map((line) => ({ edit: 'add', line }))

it('E01 empties a closed file and refuses to read or save it afterwards', () => {
  const file = opened(),
    { reader } = file
  file.close()
  file.close()
  expect(reader.lines).toEqual([])
  expect(() => file.reader).toThrow(Error)
  expect(() => file.save()).toThrow(Error)
})
describe('a request with several edits', () => {
  it.each(['breaks', 'fails', 'uncounted'])(
    'E01 does nothing at all when one of its edits stops with a fault: %s',
    (bad) => {
      const file = opened()
      expect(() => file.request(adding('second', 'third', bad), context, settling)).toThrow(RangeError)
      expect(file.reader.lines).toEqual(['first'])
    },
  )
  it('E01 does the same for edits that somebody else has prepared', () => {
    const file = opened(),
      recorded = (line: string) => ({ edit: 'add', version: 1, recorded: { line } })
    expect(() => file.accept([recorded('second'), recorded('fails')], settling)).toThrow(RangeError)
    expect(file.reader.lines).toEqual(['first'])
  })
  it('E01 refuses what is too large for one edit, before anything is written', () => {
    const file = opened(),
      refused = file.request(adding('second', 'a line of twenty signs'), context, settling)
    expect('refusal' in refused ? [refused.refusal.refused, refused.index] : 'done').toEqual(['invalid', 1])
    expect(file.reader.lines).toEqual(['first'])
  })
})
describe('a history whose edits were recorded in an older shape', () => {
  const First = exactly({ text: Schema.String }),
    Second = exactly({ words: Schema.Array(Schema.String).annotate({ readOnly: true }) })
  const older = [
    olderShape({ version: 1, stored: First, next: ({ text }) => ({ words: text.split(' ') }) }),
    olderShape({ version: 2, stored: Second, next: ({ words }) => ({ line: words.join('-') }) }),
  ]
  const newer = {
    name: 'add',
    version: 3,
    role: 'editor',
    says: 'Adds a line',
    input: exactly({ line: Schema.String }),
    stored: Stored,
    older,
    refuses: [],
    check: () => undefined,
    touches: (): readonly [Touch] => [{ writes: placeFrom('end'), what: 'content' }],
    resolve: (_s: Reader, { line }: { readonly line: string }) => ({ line: mustBe(UserText, line) }),
    apply: (state: Lines, e: typeof Stored.Type) => {
      state.add(e.line)
      return undoWith(drop, e)
    },
    example: { line: 'a' },
  } as const
  const nowType = defineType<Reader, Lines>()({
    name: 'lines',
    edits: [defineEdit<Reader, Lines>()(newer)],
    inverses: [drop],
    empty: type.empty,
    open: type.open,
    save: type.save,
    overlaps: type.overlaps,
    putResults: type.putResults,
    settle: type.settle,
  })
  const today = () => new OpenArtifact(nowType, new TextEncoder().encode('["first"]')),
    steps = [
      { edit: 'add', version: 1, recorded: { text: 'old words' } },
      { edit: 'add', version: 2, recorded: { words: ['not', 'so', 'old'] } },
      { edit: 'add', version: 3, recorded: { line: 'new' } },
    ]
  it('E17 reads every version that was ever recorded, one after the other', () => {
    const file = today()
    file.replay({ edits: steps, results: 4 })
    expect(file.reader).toMatchObject({ lines: ['first', 'old-words', 'not-so-old', 'new'], total: 4 })
  })
  it('E17 takes an old edit that somebody sends today, and records it in the new shape', () => {
    const recorded = today().accept(steps.slice(0, 1), settling)
    expect(recorded).toMatchObject({ edits: [{ edit: 'add', version: 3, recorded: { line: 'old-words' } }] })
  })
  it('E17 refuses a shape that it does not know, and stops at one in the history', () => {
    const later = [{ edit: 'add', version: 4, recorded: { line: 'x' } }],
      wrong = [{ edit: 'add', version: 1, recorded: { line: 'x' } }],
      file = today()
    for (const edits of [later, wrong]) {
      expect(file.accept(edits, settling)).toMatchObject({ refusal: { refused: 'invalid' }, index: 0 })
      expect(() => {
        file.replay({ edits, results: undefined })
      }).toThrow()
    }
    expect(file.reader.lines).toEqual(['first'])
  })
  it('E17 does not start when a version between the oldest and the newest cannot be read', () => {
    expect(() => defineEdit<Reader, Lines>()({ ...newer, older: older.slice(0, 1) })).toThrow()
  })
})
