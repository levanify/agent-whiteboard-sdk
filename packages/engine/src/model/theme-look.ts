import { mustBe } from '../kernel/define/must-be.ts'
import type { Connector, Patch } from './connector.ts'
import type { GraphChange } from './flow.ts'
import { formulaLook } from './formula.ts'
import { type Frame, frame } from './frame.ts'
import { kanbanLook } from './kanban.ts'
import type { Preset } from './shape.ts'
import { firstStyle } from './style.ts'
import { laneLook } from './swimlanes.ts'
import type { Theme } from './theme.ts'

/** Whatever has a first look of its own. */
export type Looking = Preset | 'taskCard' | 'kanban' | 'column' | 'lane' | 'formula'
/** What something new looks like on a board with this theme, or without one. */
export function usualLook(kind: Looking, theme?: Theme) {
  const text = theme === undefined ? {} : { colour: theme.text, accent: theme.line },
    font = theme?.font === undefined ? {} : { font: theme.font }
  switch (kind) {
    case 'taskCard':
      return { ...kanbanLook.card, ...text, ...font, ...(theme && { fill: theme.paper }) }
    case 'kanban':
      return { ...kanbanLook.board, ...text, ...font, ...(theme && { fill: theme.paper }) }
    case 'column':
      return { ...kanbanLook.column, ...text, ...font, ...(theme && { fill: theme.shape }) }
    case 'lane':
      return { ...laneLook, ...text, ...font, ...(theme && { fill: theme.paper }) }
    case 'formula':
      return { ...formulaLook, ...(theme && { colour: theme.text }) }
    default:
      return firstStyle(kind, theme)
  }
}
/** The look of a new line. */
export const lineLook = (theme: Theme | undefined) =>
  theme === undefined ? {} : { colour: theme.line, labelColour: theme.text }

/** Pictures, drawings and link cards have colours of their own. */
function lookingAs(item: Frame): Looking | undefined {
  if (item.artwork !== undefined) return undefined
  if (item.card !== undefined) return 'taskCard'
  if (item.kanban !== undefined) return item.kanban === 'board' ? 'kanban' : 'column'
  if (item.lane !== undefined) return 'lane'
  return item.formula === undefined ? (item.style?.preset ?? 'rect') : 'formula'
}
const colours = ['fill', 'colour', 'borderColour', 'accent'] as const
type Look = { readonly [name in (typeof colours)[number] | 'font']?: string | undefined }
/** What a Mermaid flow looks like. */
const flowLook: Look = { fill: '#FFFFFF', colour: '#202124' }

/**
 * The style parts that take a frame from one theme to another. Whoever chose one of its colours chose all three, or their
 * fill would get letters that nobody can read on it. The font goes by itself. Nothing if all of it stays.
 */
export function redressed(item: Frame, from: Theme | undefined, to: Theme | undefined) {
  const kind = lookingAs(item)
  if (kind === undefined) return undefined
  const next: Look = usualLook(kind, to),
    { style } = item
  if (style === undefined) return to === undefined ? undefined : partsOf(item, { ...usualLook(kind, to) })
  const now: Look = style,
    usual: readonly Look[] = [usualLook(kind), usualLook(kind, from), flowLook]
  const isUsual =
    usual.some((look) => colours.every((name) => look[name] === now[name])) &&
    item.runs?.some(({ colour }) => colour !== undefined) !== true
  const hasFont = kind !== 'code' && kind !== 'formula' && (now.font === undefined || now.font === from?.font)
  return partsOf(item, {
    ...(isUsual ? Object.fromEntries(colours.map((name) => [name, next[name] ?? null])) : {}),
    ...(hasFont ? { font: next.font ?? null } : {}),
  })
}
function partsOf(item: Frame, wanted: Readonly<Record<string, unknown>>) {
  const now: Readonly<Record<string, unknown>> = item.style ?? {},
    changed = Object.entries(wanted).filter(([name, value]) => (now[name] ?? null) !== value)
  if (changed.length === 0) return undefined
  return {
    id: item.id,
    before: Object.fromEntries(changed.map(([name]) => [name, now[name] ?? null])),
    after: Object.fromEntries(changed),
  }
}
/** The same for a line, where the colour of its label goes by itself. */
export function relined(edge: Connector, from: Theme | undefined, to: Theme | undefined): Patch | undefined {
  const parts = {
    ...(edge.colour === undefined || edge.colour === from?.line ? { colour: to?.line ?? null } : {}),
    ...(edge.labelColour === undefined || edge.labelColour === from?.text ? { labelColour: to?.text ?? null } : {}),
  }
  const changed = Object.entries(parts).filter(
    ([name, value]) => (edge[name as 'colour' | 'labelColour'] ?? null) !== value,
  )
  return changed.length === 0 ? undefined : (Object.fromEntries(changed) as Patch)
}

/** New frames and lines in the theme of the board that they come to. */
export function dressed<Change extends GraphChange>(change: Change, theme: Theme | undefined): Change {
  if (theme === undefined) return change
  return {
    ...change,
    frames: change.frames.map((item) => {
      const parts = redressed(item, undefined, theme)
      if (parts === undefined) return item
      const style = Object.entries({ ...item.style, ...parts.after }).filter(([, value]) => value !== null)
      return mustBe(frame, { ...item, style: Object.fromEntries(style) })
    }),
    edges: change.edges.map((edge) => ({ ...edge, ...relined(edge, undefined, theme) })),
  }
}
