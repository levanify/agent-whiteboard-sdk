import type { Found } from '@agent-whiteboard/engine'
import { type MessageOf, updating } from '../controls/model.ts'
import { nameIn, phrase } from '../language/phrase.ts'

export interface Model {
  readonly text: string
  readonly matchCase: boolean
  /** What the found words become. */
  readonly by: string
  /** The one that is shown. It keeps its place in the list by name, also when the board changes. */
  readonly key: string | undefined
  /** What replacing did. */
  readonly said: string | undefined
}
export type Command =
  | { readonly _tag: 'Show'; readonly one: Found }
  /** Without a place, everywhere. */
  | { readonly _tag: 'Replace'; readonly current: Found | undefined }
type List = { readonly found: readonly Found[] }
interface Messages {
  /** With what is found for these words. */
  readonly Searched: List & { readonly text: string; readonly matchCase: boolean }
  readonly Stepped: List & { readonly by: 1 | -1 }
  readonly ByWritten: { readonly by: string }
  readonly ReplaceAsked: List
  readonly ReplaceAllAsked: List
  /** The board took it. With what was found before, and what is found now. */
  readonly Replaced: List & { readonly current: Found | undefined; readonly now: readonly Found[] }
}
export type Message = MessageOf<Messages>

/** What replacing did, and what it left as it was. */
export function replacedIn(found: readonly Found[]): string {
  const kept = found.filter(({ keeps }) => keeps !== undefined),
    whys = [...new Set(kept.map(({ keeps = '' }) => nameIn(keeps)))].join(', ')
  const count = found.length - kept.length
  if (kept.length === 0) return phrase('Replaced in {count} place|Replaced in {count} places', { count })
  return phrase('{done}, and left {left} alone: {whys}', {
    done: phrase('Replaced in {count} place|Replaced in {count} places', { count }),
    left: phrase('{count} place|{count} places', { count: kept.length }),
    whys,
  })
}
/** The one to go to once this one is replaced: the next that can be, from the top again after the last. */
export function afterReplacing(found: readonly Found[], at: number, now: readonly Found[]): Found | undefined {
  const next = [...found.slice(at + 1), ...found.slice(0, at)].filter(({ keeps }) => keeps === undefined)
  for (const { key } of next) {
    const still = now.find((one) => one.key === key)
    if (still !== undefined) return still
  }
  return now[0]
}
export const placeIn = ({ key }: Pick<Model, 'key'>, found: readonly Found[]): number =>
  found.findIndex((one) => one.key === key)
const canChange = ({ keeps }: Found): boolean => keeps === undefined
const showing = (model: Model, one: Found | undefined): readonly [Model, readonly Command[]] => [
  { ...model, key: one?.key, said: undefined },
  one === undefined ? [] : [{ _tag: 'Show', one }],
]

export const begin = (): Model => ({ text: '', matchCase: false, by: '', key: undefined, said: undefined })
export const update = updating<Model, Command, Messages>({
  Searched: (model, { text, matchCase, found }) =>
    showing({ ...model, text, matchCase }, found[placeIn(model, found)] ?? found[0]),
  Stepped(model, { by, found }) {
    const at = placeIn(model, found)
    return showing(model, found.at(at < 0 ? 0 : (at + by) % found.length))
  },
  ByWritten: (model, { by }) => [{ ...model, by }, []],
  ReplaceAsked(model, { found }) {
    const current = found[placeIn(model, found)]
    return [model, current === undefined || !canChange(current) ? [] : [{ _tag: 'Replace', current }]]
  },
  ReplaceAllAsked: (model, { found }) => [
    model,
    found.some(canChange) ? [{ _tag: 'Replace', current: undefined }] : [],
  ],
  Replaced(model, { current, found, now }) {
    if (current === undefined) return [{ ...model, said: replacedIn(found) }, []]
    const [next, commands] = showing(model, afterReplacing(found, found.indexOf(current), now))
    return [{ ...next, said: replacedIn([current]) }, commands]
  },
})
