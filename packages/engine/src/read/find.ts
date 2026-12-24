import { isRefusal } from '../kernel/define/refusal.ts'
import { blockSize } from '../layout/content.ts'
import { labelRoom, labelsOf } from '../layout/line-labels.ts'
import { mapNodes } from '../layout/mind-map.ts'
import { type Box, inReadingOrder } from '../layout/presentation.ts'
import { reachOf, routeEach } from '../layout/routes.ts'
import { branchTree, foldedInto, opened } from '../model/branches.ts'
import { framesOf, wordsOnLine } from '../model/connector.ts'
import { hiddenRows } from '../model/filter.ts'
import { shownTable } from '../model/formula/results.ts'
import { type BoardReader, scene } from '../model/frame.ts'
import { headingOf } from '../model/matrix.ts'
import { mergedBlocks } from '../model/merges.ts'
import { discussionsOn } from './discussions.ts'

export interface Search {
  readonly text: string
  readonly matchCase?: boolean
  /** Folded branches that somebody opened to see them, such as `b_1/n_2`. */
  readonly open?: ReadonlySet<string>
}
interface Words {
  /** The same thing keeps this name, also after something else changed. */
  readonly key: string
  /** The frame or connector it belongs to. */
  readonly on: string
  readonly kind:
    | 'label'
    | 'heading'
    | 'cell'
    | 'branch'
    | 'task'
    | 'comment'
    | 'connector'
    | 'link'
    | 'address'
    | 'picture'
    | 'alt'
    | 'description'
    | 'person'
    | 'status'
    | 'title'
    | 'tag'
    | 'formula'
  readonly text: string
  readonly box: Box
  /** The box is turned this far around a point, with the frame it is on. */
  readonly turn?: { readonly degrees: number; readonly x: number; readonly y: number }
  /** The branch that it is folded into, which has to be unfolded for it to be seen. */
  readonly folded?: string
  /** Why replacing leaves it as it is, if it does. */
  readonly keeps?: string
}
export type Found = Words
type Placed = ReturnType<typeof scene>[number]

/** The words on a card, besides its title. In a kanban the column is its status. */
export const cardWords = ['description', 'person', 'status'] as const
export const chartTitles = ['title', 'xTitle', 'yTitle', 'rightTitle'] as const

/** Every text of one frame. */
export function textsOf(frame: Placed): readonly Words[] {
  const { id, x, y, width, height, matrix, calendar, branches, artwork, link, card, tags } = frame,
    plot = frame.chart?.plot ?? matrix?.plot,
    degrees = frame.style?.degrees ?? 0,
    turn = degrees === 0 ? {} : { turn: { degrees, x: x + width / 2, y: y + height / 2 } },
    all = { on: id, box: { x, y, width, height }, ...turn }
  const words: Words[] = []
  if (frame.label !== '') words.push({ ...all, key: id, kind: 'label', text: frame.label })
  if (link !== undefined) words.push({ ...all, key: `${id}/link`, kind: 'link', text: link })
  if (artwork?.kind === 'link') words.push({ ...all, key: `${id}/address`, kind: 'address', text: artwork.address })
  if (artwork?.kind === 'picture' && artwork.alt !== undefined)
    words.push({ ...all, key: `${id}/picture`, kind: 'picture', text: artwork.alt })
  if (frame.alt !== undefined) words.push({ ...all, key: `${id}/alt`, kind: 'alt', text: frame.alt })
  if (frame.formula !== undefined)
    words.push({
      ...{ ...all, key: `${id}/formula`, kind: 'formula', text: frame.formula },
      keeps: 'A formula is only written anew as a whole',
    })
  for (const kind of cardWords) {
    const text = card?.[kind]
    if (text !== undefined) words.push({ ...all, key: `${id}/${kind}`, kind, text })
  }
  for (const title of chartTitles) {
    const text = plot?.[title]
    if (text !== undefined) words.push({ ...all, key: `${id}/${title}`, kind: 'title', text })
  }
  for (const { name } of tags ?? [])
    words.push({ ...all, key: `${id}/tag/${name}`, kind: 'tag', text: name, keeps: 'Tags keep their names' })
  if (matrix !== undefined) {
    const heading = headingOf(matrix)
    let left = x
    const starts = matrix.columns.map((column) => {
      const start = left
      left += column.width
      const box = { x: start, y, width: column.width, height: heading }
      if (heading > 0) words.push({ ...all, key: `${id}/${column.id}`, kind: 'heading', text: column.label, box })
      return start
    })
    let top = y + heading
    const shown = shownTable(matrix),
      blocks = mergedBlocks(matrix),
      hidden = hiddenRows(matrix)
    for (const [down, row] of shown.rows.entries()) {
      const isHidden = hidden.has(row.id)
      for (const [index, cell] of row.cells.entries()) {
        const column = matrix.columns[index]
        if (cell === null || cell === '' || column === undefined) continue
        const block = blocks.find((one) => one.top === down && one.left === index),
          size = block === undefined ? { width: column.width, height: row.height } : blockSize(matrix, block),
          box = { x: starts[index] ?? x, y: top, ...size },
          isResult = typeof matrix.rows[down]?.cells[index] === 'object'
        words.push({
          key: `${id}/${row.id}/${column.id}`,
          on: id,
          kind: 'cell',
          text: String(cell),
          // A chart draws its rows elsewhere, and a filter takes them out of sight.
          box: matrix.plot === undefined && !isHidden ? box : all.box,
          ...turn,
          ...(isResult
            ? { keeps: 'It is the result of a formula' }
            : typeof cell === 'number'
              ? { keeps: 'It is a number' }
              : {}),
        })
      }
      if (!isHidden) top += row.height
    }
  }
  for (const task of calendar?.tasks ?? [])
    words.push({ ...all, key: `${id}/${task.id}`, kind: 'task', text: task.label })
  if (branches !== undefined) words.push(...onMap(frame, branches))
  return words
}
function onMap(frame: Placed, branches: NonNullable<Placed['branches']>): readonly Words[] {
  const into = foldedInto(branches),
    nodes = new Map<string, { readonly x: number; readonly y: number }>(mapNodes(frame).map((node) => [node.id, node]))
  return branchTree(branches).flatMap(({ item }) => {
    const folded = into.get(item.id),
      node = nodes.get(folded ?? item.id)
    if (node === undefined) return []
    // The map stays upright.
    const box = { x: node.x - 84, y: node.y - 26, width: 168, height: 52 }
    return [
      {
        ...{ key: `${frame.id}/${item.id}`, on: frame.id, kind: 'branch' as const, text: item.label, box },
        ...(folded === undefined ? {} : { folded }),
      },
    ]
  })
}
export const patternOf = ({ text, matchCase }: Search) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase === true ? 'gu' : 'giu')

/** Every text on the board that contains some words. What stands on the board itself is gone through as one reads it. */
export function find(state: BoardReader, search: Search): readonly Found[] {
  if (search.text === '') return []
  const placed = opened(scene(state), search.open),
    pattern = patternOf(search),
    byId = new Map<string, Placed>(),
    locked = new Set<string>(),
    found: Found[] = []
  const has = (text: string) => text.search(pattern) >= 0
  for (const frame of placed) {
    byId.set(frame.id, frame)
    if (frame.locked || (frame.parent !== null && locked.has(frame.parent))) locked.add(frame.id)
    for (const words of textsOf(frame))
      if (has(words.text)) found.push(locked.has(frame.id) ? { ...words, keeps: 'It is locked' } : words)
  }
  // Each thing on the board itself, for the order. What is in a frame or on a line goes with that one.
  const roots: (Box & { readonly id: string })[] = placed.filter((frame) => frame.parent === null),
    rank = new Map<string, number>(),
    startOf = new Map<string, string>()
  const isNamed = new Set([...state.edges.values()].filter((edge) => wordsOnLine(edge).some(has)))
  for (const { edge, path } of isNamed.size === 0 ? [] : routeEach(state.edges.values(), placed)) {
    if (isRefusal(path) || !isNamed.has(edge)) continue
    const ends = framesOf(edge),
      [start] = ends
    if (start === undefined) roots.push({ ...reachOf(path), id: edge.id })
    else startOf.set(edge.id, start)
    for (const label of labelsOf(path))
      if (has(label.text))
        found.push({
          key: label.which === undefined ? edge.id : `${edge.id}/${label.which}`,
          on: edge.id,
          kind: 'connector',
          text: label.text,
          box: labelRoom(label, path.look),
          ...(ends.some((id) => locked.has(id)) ? { keeps: 'It is locked' } : {}),
        })
  }
  for (const { comment, spot, x, y } of discussionsOn(state, placed)) {
    const box = { x: x - 12, y: y - 12, width: 24, height: 24 },
      on = spot.on === 'board' ? comment.id : spot.id
    for (const { id, text } of [comment, ...comment.replies])
      if (has(text))
        found.push({ key: id, on, kind: 'comment', text, box, keeps: 'Comments stay as they were written' })
  }
  for (const [index, { id }] of inReadingOrder(roots).entries()) rank.set(id, index)
  for (const { id, parent } of placed) if (parent !== null) rank.set(id, rank.get(parent) ?? 0)
  for (const [id, start] of startOf) rank.set(id, rank.get(start) ?? 0)
  const order = ({ on }: Found) => rank.get(on) ?? 0
  return found.sort((a, b) => order(a) - order(b) || a.box.y - b.box.y || a.box.x - b.box.x)
}
