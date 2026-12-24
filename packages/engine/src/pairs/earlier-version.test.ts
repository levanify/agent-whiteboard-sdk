import { expect, test } from 'vitest'
import { boardSwap, differences, isRefusal, preview } from '../index.ts'
import { asks } from './asks.ts'
import { type Kind, kinds } from './kinds.ts'
import { ask, type Open, opened, saved, type Told, takeBack } from './walk.ts'

/** The frames and connectors in their order. What people say about them stays as it is now. */
function drawn({ reader }: Open): string {
  const frames = [...reader.frames.values()].map(({ reactions: _reactions, ...item }) => item)
  return JSON.stringify([frames, [...reader.edges.values()]])
}
const settle = { now: '2026-07-02T00:00:00Z', fresh: 'no' } as const
function problemsOf(kind: Kind): readonly string[] {
  return asks.flatMap(({ usual }) =>
    usual.flatMap((edit) => {
      const wrong = (what: string) => [`${JSON.stringify(edit)}: ${what}`]
      const old = opened(saved(kind)),
        now = opened(saved(kind))
      if (isRefusal(ask(now, [edit]))) return []
      const [then, later] = [drawn(old), drawn(now)]
      const says = differences(old.reader, now.reader).map((one) => one.says)
      if (then !== later && says.length === 0) return wrong('No words for what changed')
      const odd = says.find((one) => /undefined|null|NaN|\[object/.test(one))
      if (odd !== undefined) return wrong(`Says "${odd}"`)
      if (/NaN|undefined/.test(preview(now.reader))) return wrong('The small picture has a place without a number')

      const step = boardSwap(now.reader, old.reader)
      if (step === undefined) return then === later ? [] : wrong('Finds nothing to restore')
      const back = now.accept([step], settle, {}, 'undo')
      if ('refusal' in back) return wrong(`Cannot restore: ${back.refusal.message}`)
      if (drawn(now) !== then) return wrong('The restored board is another one')
      const undone: Told = takeBack(now, back)
      if (isRefusal(undone)) return wrong(`Cannot undo the restore: ${undone.message}`)
      return drawn(now) === later ? [] : wrong('Undo of the restore gives another board')
    }),
  )
}
test.each(kinds)('what any edit did to %s is said in words, and an earlier version of it comes back', (_name, kind) => {
  expect(problemsOf(kind)).toEqual([])
})
