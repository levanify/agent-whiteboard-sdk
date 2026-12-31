import { describe, expect, test } from 'vitest'
import { jsonSchema } from '../kernel/define/json-schema.ts'
import { frame } from '../model/frame.ts'
import { problemsOf } from './alone.ts'
import { asks } from './asks.ts'
import { boardWith, kinds } from './kinds.ts'

interface Part {
  readonly const?: string
  readonly enum?: readonly string[]
  readonly oneOf?: readonly Part[]
  readonly anyOf?: readonly Part[]
  readonly properties?: Readonly<Record<string, Part>>
}
/** The parts that a frame can have, and for a part of several kinds each of them, such as "artwork picture". */
function partsOfFrames(): readonly string[] {
  const { properties = {} } = jsonSchema(frame, 'input') as Part
  return Object.entries(properties).flatMap(([name, { enum: names, oneOf = [], anyOf = oneOf }]) => {
    const inside = names ?? anyOf.flatMap(({ properties }) => properties?.['kind']?.const ?? [])
    return inside.length === 0 ? [name] : inside.map((one) => `${name} ${one}`)
  })
}
test('there is a kind of frame here for every part that a frame can have', () => {
  const met = new Set(
    kinds.flatMap(([, kind]) =>
      boardWith(kind).frames.flatMap((item) =>
        Object.entries(item).flatMap(([name, part]) => [
          name,
          `${name} ${part}`,
          `${name} ${(part as { readonly kind?: string } | null)?.kind}`,
        ]),
      ),
    ),
  )
  expect(partsOfFrames().filter((part) => !met.has(part))).toEqual([])
})

describe('every edit on every kind of frame works or is refused with a true reason, and can be undone', () => {
  test.each(kinds)('%s', (_name, kind) => {
    expect(
      problemsOf(
        kind,
        asks.flatMap(({ usual }) => usual),
      ),
    ).toEqual([])
  })
})
