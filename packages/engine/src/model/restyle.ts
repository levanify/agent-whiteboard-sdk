import { Schema } from 'effect'
import { type NonEmpty, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { ifReads } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, called, type Frame, frame, heldBy } from './frame.ts'
import type { Preset } from './shape.ts'
import { objectId } from './spatial-index.ts'
import { type Style, style, styleParts } from './style.ts'
import type { Theme } from './theme.ts'
import { usualLook } from './theme-look.ts'

const contents = {
  matrix: 'table',
  calendar: 'schedule',
  chart: 'chart',
  card: 'card',
  kanban: 'kanban',
  formula: 'formula',
} as const satisfies Partial<Record<keyof Frame, string>>
/** What a frame shows in place of a label, if it does. */
export const contentName = (item: Partial<Record<keyof typeof contents, unknown>>): string | undefined =>
  Object.entries(contents).find(([key]) => item[key as keyof typeof contents] !== undefined)?.[1]
const artworks = { picture: 'picture', ink: 'drawing', link: 'link card' } as const
/** All that fills a frame, by name. A plain note, shape or text has nothing of the kind. */
export const fillings = (item: Frame): readonly string[] => [
  ...Object.entries(contents).flatMap(([key, name]) => (item[key as keyof typeof contents] === undefined ? [] : name)),
  ...(item.lane === undefined ? [] : ['swimlane']),
  ...(item.branches === undefined ? [] : ['mind map']),
  ...(item.entity === undefined ? [] : ['part of a diagram']),
  ...(item.artwork === undefined ? [] : [artworks[item.artwork.kind]]),
]
const fitsInside = ({ style }: Frame) =>
  style === undefined || (style.outline === undefined && (style.preset === 'rect' || style.preset === 'rounded'))
/**
 * Why a frame cannot become this. It shows one thing, so a table on a picture would be there without anybody seeing it,
 * and a table does not fit in a star. A frame that was like this before may stay so, as older boards have such.
 */
export function misfit(now: Frame, next: Frame) {
  const before = fillings(now),
    after = fillings(next),
    added = after.find((name) => !before.includes(name)),
    [there] = before
  if (added !== undefined && there !== undefined && after.includes(there))
    return refuse('invalid', `${called(now)} is a ${there} already. Use another frame for the ${added}`)
  const boxed = (item: Frame) => contentName(item) ?? (item.lane && 'swimlane'),
    name = boxed(next)
  if (name === undefined || fitsInside(next) || (boxed(now) !== undefined && !fitsInside(now))) return undefined
  return added === undefined
    ? refuse('invalid', `${called(now)} is a ${name}. Its shape can only be rect or rounded`)
    : refuse(
        'invalid',
        `A ${name} needs a box. Give ${called(now)} the shape rect or rounded first, or use another frame`,
      )
}

const firstLooks = ['fill', 'colour', 'size', 'bold', 'italic', 'borderColour', 'accent', 'font'] as const
type Look = { readonly [name in (typeof firstLooks)[number]]?: Style[name] | string | number }
const ownLook: ReadonlySet<Preset | 'taskCard'> = new Set(['note', 'text', 'section', 'code', 'taskCard'])
/** Notes, texts, sections, code and cards each have a look of their own. All shapes share one. */
const isSameKind = (a: Preset | 'taskCard', b: Preset | 'taskCard'): boolean =>
  a === b || (!ownLook.has(a) && !ownLook.has(b))
/** What changes in a style, with null for what goes away. What still looked as the old kind does at first gets the first look of the new kind. */
export function converted(item: Frame, to: Preset | 'taskCard', theme?: Theme) {
  const lookOf = (kind: Preset | 'taskCard'): Look => usualLook(kind, theme),
    preset = to === 'taskCard' ? ('rounded' as const) : to,
    next = lookOf(to),
    { style } = item
  if (style === undefined) return { preset, ...next }
  const kind = item.card === undefined ? style.preset : 'taskCard',
    first = lookOf(kind),
    changed = isSameKind(kind, to)
      ? []
      : firstLooks.filter((name) => style[name] === first[name] && first[name] !== next[name])
  return {
    preset,
    ...Object.fromEntries(changed.map((name) => [name, next[name]])),
    ...(style.outline === undefined ? {} : { outline: null }),
  }
}
/** The whole style of a frame that becomes another kind. */
export const asKind = (item: Frame, to: Preset | 'taskCard', theme?: Theme) =>
  Object.fromEntries(
    Object.entries({ ...item.style, ...converted(item, to, theme) }).filter(([, value]) => value !== null),
  )
export const restyleParts = record({
  kind: Schema.Literal('restyle'),
  frames: Schema.Array(record({ id: objectId, before: styleParts, after: styleParts }))
    .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
    .annotate({ readOnly: true }),
})
type RestyleParts = typeof restyleParts.Type
type Parts = typeof styleParts.Type
export const partNames = (parts: Parts) =>
  (Object.keys(parts) as (keyof Parts)[]).filter((name) => parts[name] !== undefined)

/** The style with these parts in place of its own. Null if nothing of it is left. */
function withParts(item: Frame, parts: Parts): Style | null | undefined {
  const set = Object.entries({ ...item.style, ...parts }).filter(([, value]) => value !== null && value !== undefined)
  return set.length === 0 ? null : ifReads(style, Object.fromEntries(set))
}
export function checkRestyle(state: BoardReader, edit: RestyleParts) {
  if (new Set(edit.frames.map(({ id }) => id)).size !== edit.frames.length)
    return refuse('invalid', 'Name each frame once')
  for (const { id, before, after } of edit.frames) {
    const chain = ancestry(state, id)
    if (isRefusal(chain)) return chain
    const held = heldBy(chain)
    if (held !== undefined) return held
    const item = state.frames.get(id),
      names = partNames(after),
      style = item && withParts(item, after)
    if (names.length === 0 || names.join() !== partNames(before).join())
      return refuse('invalid', 'Give each property its value before and after')
    if (
      item === undefined ||
      names.some((name) => (item.style?.[name] ?? null) !== before[name]) ||
      style === undefined
    )
      return refuse('changed_since', 'Read the current frame before changing it')
    const problem = style === null ? undefined : misfit(item, { ...item, style })
    if (problem !== undefined) return problem
  }
  return undefined
}
/** One place for each property, so that two people can change the fill and the font of one frame at once. */
export function restyleTouches(state: BoardReader, edit: RestyleParts): NonEmpty<Touch> {
  const touches: Touch[] = []
  for (const { id, after } of edit.frames) {
    for (const name of partNames(after)) touches.push({ writes: placeFrom(`${id}/style/${name}`), what: 'content' })
    const chain = ancestry(state, id)
    if (!isRefusal(chain))
      for (const item of chain)
        touches.push(
          { uses: placeFrom(`${item.id}/locked`), what: 'content' },
          { uses: placeFrom(`${item.id}/parent`), what: 'content' },
        )
  }
  const [first, ...rest] = touches
  if (first === undefined) throw new Error('Missing checked property')
  return [first, ...rest]
}
export function applyRestyle(state: Board, edit: RestyleParts): RestyleParts {
  for (const { id, after } of edit.frames) {
    const item = state.frames.get(id)
    if (item === undefined) throw new Error('Missing checked frame')
    const { style: _style, ...rest } = item,
      next = withParts(item, after)
    state.put(mustBe(frame, next === null ? rest : { ...rest, style: next }))
  }
  return { ...edit, frames: edit.frames.map(({ id, before, after }) => ({ id, before: after, after: before })) }
}
