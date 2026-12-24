import { inReadingOrder, type Route, reachOf, shapeKinds, webAddress } from '@agent-whiteboard/engine'
import { nameIn, phrase } from '../language/phrase.ts'
import { withInsides } from './chosen.ts'
import type { WorldFrame } from './frame-properties.tsx'

export interface Row {
  readonly id: string
  /** Nothing for a line. */
  readonly frame: WorldFrame | undefined
  readonly label: string
  readonly name: string
  readonly depth: number
  /** Which one it is of all that are in the same frame. */
  readonly place: number
  readonly among: number
  readonly isOpen: boolean | undefined
}
type Inside = ReadonlyMap<string | null, readonly WorldFrame[]>

/** The frames in each frame, and under null those on the board itself. */
export function insideOf(frames: readonly WorldFrame[]): Inside {
  const inside = new Map<string | null, WorldFrame[]>()
  for (const frame of frames) {
    const list = inside.get(frame.parent)
    if (list === undefined) inside.set(frame.parent, [frame])
    else list.push(frame)
  }
  return inside
}
/** Its label or the title in it. What a picture shows goes before the name of its file. */
export function wordsIn(
  { id, label, artwork, chart, matrix, formula, alt: said }: WorldFrame,
  inside: Inside,
): string | undefined {
  const alt = artwork?.kind === 'picture' ? artwork.alt : undefined
  return [
    alt,
    label,
    formula,
    (chart?.plot ?? matrix?.plot)?.title,
    said,
    ...(inside.get(id) ?? []).map((child) => child.label),
  ].find((words) => words !== undefined && /\S/.test(words))
}
/** What to call a frame: its label, the title in it, or what it is. */
export function nameOf(frame: WorldFrame, inside: Inside): string {
  const { artwork, style } = frame,
    words = wordsIn(frame, inside)
  if (words !== undefined) return oneLine(words)
  if (artwork?.kind === 'link') return webAddress(artwork.address)?.hostname ?? phrase('Link')
  if (artwork !== undefined) return artwork.kind === 'picture' ? phrase('Picture') : phrase('Drawing')
  if (frame.matrix !== undefined) return phrase('Table')
  if (frame.calendar !== undefined) return phrase('Schedule')
  if (frame.chart !== undefined) return phrase('Chart')
  if (style?.preset === 'note') return phrase('Empty note')
  if (style?.outline !== undefined) return phrase('Drawn shape')
  return style === undefined || style.preset === 'rect' ? phrase('Frame') : nameIn(shapeKinds[style.preset].says)
}
const oneLine = (words: string): string => words.trim().replaceAll(/\s+/g, ' ').slice(0, 120)
/** The outline as a list, with only what is in open frames, and with the lines that are not between two of them. */
export function rowsOf(
  frames: readonly WorldFrame[],
  open: ReadonlySet<string>,
  lines: readonly Route[] = [],
): readonly Row[] {
  const inside = insideOf(frames),
    rows: Row[] = []
  const lying = lines.map((line) => ({ ...reachOf(line), line }))
  /** The last one first, so that the first is taken first. */
  const listed = <T>(items: readonly T[], depth: number) =>
    items.map((item, index) => ({ item, depth, place: index + 1, among: items.length })).toReversed()
  const pending = listed(inReadingOrder([...(inside.get(null) ?? []), ...lying]), 0)
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { item, ...at } = next
    if ('line' in item) {
      const { id, label } = item.line
      rows.push({
        id,
        frame: undefined,
        label: label.text,
        ...at,
        isOpen: undefined,
        name: oneLine(label.text) || phrase('Line'),
      })
      continue
    }
    const { id, label } = item,
      children = inside.get(id)
    const isOpen = children === undefined ? undefined : open.has(id)
    rows.push({ id, frame: item, label, ...at, isOpen, name: nameOf(item, inside) })
    if (children !== undefined && isOpen === true) pending.push(...listed(inReadingOrder(children), at.depth + 1))
  }
  return rows
}
/** The frames that contain a frame. They must be open for it to show. */
export function aboveOf(frames: readonly WorldFrame[], id: string): readonly string[] {
  const parents = new Map<string, string | null>(frames.map((frame) => [frame.id, frame.parent])),
    above: string[] = []
  for (let next = parents.get(id); next !== undefined && next !== null; next = parents.get(next)) above.push(next)
  return above
}
/** All frames as one reads them: each one, and then what is in it. */
export const inOrder = (frames: readonly WorldFrame[]): readonly WorldFrame[] =>
  rowsOf(frames, new Set(frames.map(({ id }) => id))).flatMap(({ frame }) => frame ?? [])
/** What a slide shows, in the same order: all that is in it, or the slide itself. */
export function onSlide(slide: WorldFrame, frames: readonly WorldFrame[]): readonly WorldFrame[] {
  const all = withInsides([slide], frames),
    inside = frames.filter((frame) => frame.id !== slide.id && all.has(frame.id))
  return inside.length === 0
    ? [slide]
    : inOrder(inside.map((frame) => (frame.parent === slide.id ? { ...frame, parent: null } : frame)))
}
