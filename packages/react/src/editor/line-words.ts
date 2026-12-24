import { type Connector, placeForLabel, placeOn, pointAlong, type Route } from '@agent-whiteboard/engine'
import type { Command } from './frame-properties.tsx'
import type { Point } from './line-ends.tsx'

/** A label that is being written: the first one of a line, or another one by its ID. */
export interface LineWords {
  readonly edge: string
  readonly which: string | undefined
  /** Where along the line it goes, if it is not there yet. */
  readonly at?: number
}
/** One more label, in the widest part of the line that has none. */
export function newWords(edge: Connector): LineWords {
  return edge.label.trim() === ''
    ? { edge: edge.id, which: undefined }
    : { edge: edge.id, which: `w_${crypto.randomUUID().replaceAll('-', '')}`, at: placeForLabel(edge) }
}
/** One more label where the line was pressed. Near its usual place the first one goes right there. */
export function placeOfWords(edge: Connector, path: Route, at: Point, zoom: number): LineWords {
  const words = newWords(edge),
    isUsual = words.which === undefined && Math.hypot(at.x - path.label.x, at.y - path.label.y) * zoom < 24
  return isUsual ? words : { ...words, at: Math.round(placeOn(path, at).share * 1000) / 1000 }
}
const labelOf = ({ label, more }: Route, { which }: LineWords) =>
  which === undefined ? label : more.find((one) => one.which === which)
/** What a label says now, and where it is. */
export function wordsAt(path: Route, words: LineWords): Point & { readonly text: string } {
  const now = labelOf(path, words)
  if (words.at === undefined && now !== undefined) return now
  return { ...pointAlong(path.points, words.at ?? 0.5), text: now?.text ?? '' }
}
/** The line without the label that is being written on it. */
export const withoutWords = (path: Route, which: string | undefined): Route => ({
  ...path,
  ...(which === undefined ? { label: { ...path.label, text: '' } } : {}),
  more: path.more.filter((label) => label.which !== which),
})
/** The edit that writes this, or nothing when it says that already. */
export function wordsEdit(edge: Connector, { which, at }: LineWords, label: string): Command | undefined {
  const now = which === undefined ? edge.label : (edge.moreLabels?.find(({ id }) => id === which)?.text ?? '')
  if (label === now || (label.trim() === '' && now === '')) return undefined
  return {
    edit: 'labelConnector',
    id: edge.id,
    ...(which === undefined ? {} : { which }),
    label,
    ...(at === undefined ? {} : { labelAt: at }),
  }
}
