import { isRefusal } from '../kernel/define/refusal.ts'
import { mapNodes } from '../layout/mind-map.ts'
import { reachOf, routeEach } from '../layout/routes.ts'
import { branchTree } from '../model/branches.ts'
import { type Box, framesOf, wordsOnLine } from '../model/connector.ts'
import { hiddenRows } from '../model/filter.ts'
import { typed } from '../model/formula/formulas.ts'
import { shownTable } from '../model/formula/results.ts'
import { type BoardReader, scene } from '../model/frame.ts'
import { columnOf } from '../model/kanban.ts'
import { liveEmbed } from '../model/link.ts'
import type { Matrix } from '../model/matrix.ts'
import type { Artwork } from '../model/media.ts'
import type { Style } from '../model/style.ts'
import { discussionsOn } from './discussions.ts'
import { tagsOf } from './tags.ts'

export interface BoardPart {
  /** Only what overlaps this part of the board, in board units. */
  readonly region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly ids?: readonly string[]
  readonly text?: string
  /** The name of a tag. */
  readonly tag?: string
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y

/** The words in a picture or link card, for finding it. */
const artWords = (art: Artwork | undefined) =>
  art?.kind === 'picture' ? art.alt : art?.kind === 'link' ? art.address : undefined
function describeArt(art: Artwork, isAsked: boolean) {
  switch (art.kind) {
    case 'picture': {
      const { kind: _kind, data: _data, ...picture } = art
      return { picture }
    }
    case 'ink': {
      const { kind: _kind, samples, ...stroke } = art
      return { stroke: { ...stroke, points: isAsked ? samples : samples.length } }
    }
    case 'link': {
      const live = liveEmbed(art.address)?.service
      return { card: { address: art.address, ...(live === undefined ? {} : { live }) } }
    }
  }
}
/** A long outline is only for those who ask for the frame by its ID. */
function describeStyle(
  style: Style | undefined,
  isAsked: boolean,
): { readonly style?: Style; readonly ownOutline?: string } {
  if (style?.outline === undefined || isAsked || style.outline.length <= 200)
    return style === undefined ? {} : { style }
  const { outline, ...rest } = style
  return { style: rest, ownOutline: `${outline.length} letters. Ask for this frame by its ID to read them` }
}
/** A formula with what it gives, and text as somebody would have to write it. All of it can be written back. */
function describedTable(table: Matrix) {
  const shown = shownTable(table),
    hidden = hiddenRows(table)
  return {
    ...table,
    // The filter of the table takes these out of sight for people.
    ...(hidden.size === 0 ? {} : { hiddenRows: [...hidden] }),
    rows: table.rows.map((row, down) => ({
      ...row,
      cells: row.cells.map((cell, across) => {
        const said = typed(cell, table)
        if (typeof cell !== 'object' || cell === null) return said
        const value = shown.rows[down]?.cells[across] ?? null,
          fault = shown.faults.get(`${row.id}/${table.columns[across]?.id}`)
        return { formula: String(said), ...(fault === undefined ? { value } : { fault }) }
      }),
    })),
  }
}
/** The board as plain data for an agent. Pictures are described, not included, and so are strokes that are not asked for by ID. */
export function describeBoard(state: BoardReader, { region, ids, text, tag }: BoardPart = {}) {
  const asked = ids === undefined ? undefined : new Set(ids),
    words = text?.toLowerCase()
  const placed = scene(state)
  const frames = placed
    .filter(
      (frame) =>
        (asked === undefined || asked.has(frame.id)) &&
        (tag === undefined ||
          frame.tags?.some(({ name }) => name.toLowerCase() === tag.trim().toLowerCase()) === true) &&
        (words === undefined ||
          JSON.stringify([
            frame.label,
            frame.link,
            frame.alt,
            frame.data?.map(({ value }) => value),
            frame.runs?.map(({ link }) => link),
            frame.tags?.map(({ name }) => name),
            frame.matrix && describedTable(frame.matrix),
            frame.calendar,
            frame.branches,
            frame.card,
            frame.formula,
            frame.chart?.plot,
            artWords(frame.artwork),
          ])
            .toLowerCase()
            .includes(words)) &&
        (region === undefined || overlaps(frame, region)),
    )
    .map(
      ({
        clip,
        local: _local,
        paint,
        mapClip: _mapClip,
        artwork,
        matrix,
        branches,
        calendar,
        source: _source,
        chart,
        card,
        style,
        data,
        ...frame
      }) => ({
        ...frame,
        ...describeStyle(style, asked !== undefined),
        ...(clip ? {} : { clip }),
        ...(paint === null ? { outOfSight: 'its parent hides it completely' } : {}),
        ...(matrix === undefined ? {} : { table: describedTable(matrix) }),
        ...(calendar === undefined ? {} : { schedule: calendar }),
        // The numbers are with the table. The column of a kanban is the status of its cards.
        ...(chart === undefined ? {} : { chart: { table: chart.table, ...chart.plot } }),
        ...(card === undefined ? {} : { card: { status: columnOf(state, frame)?.label, ...card } }),
        ...(branches === undefined ? {} : { mindMap: describeMap({ ...frame, branches }) }),
        ...(artwork === undefined ? {} : describeArt(artwork, asked !== undefined)),
        ...(data === undefined ? {} : { data: Object.fromEntries(data.map(({ name, value }) => [name, value])) }),
      }),
    )
  const shown = new Set<string>(frames.map((frame) => frame.id)),
    whole = asked === undefined && words === undefined && region === undefined && tag === undefined
  const connectors = routeEach(state.edges.values(), placed)
    .filter(
      ({ edge, path }) =>
        whole ||
        framesOf(edge).some((id) => shown.has(id)) ||
        (region !== undefined && framesOf(edge).length < 2 && !isRefusal(path) && overlaps(reachOf(path), region)) ||
        asked?.has(edge.id) === true ||
        (words !== undefined && wordsOnLine(edge).some((text) => text.toLowerCase().includes(words))),
    )
    .map(({ edge: { via, ...edge }, path }) => ({
      ...edge,
      ...(isRefusal(path) ? { noRoute: path.message } : {}),
      ...(isRefusal(path) || via === undefined ? {} : { bends: path.bends }),
    }))
  const linked = new Set<string>(connectors.map(({ id }) => id))
  const comments = discussionsOn(state, placed)
    .filter(({ comment, spot, x, y }) => {
      if (whole || (spot.on === 'frame' && shown.has(spot.id)) || (spot.on === 'line' && linked.has(spot.id)))
        return true
      const isNear = region === undefined || overlaps({ x, y, width: 1, height: 1 }, region),
        isSaid =
          words === undefined || [comment, ...comment.replies].some(({ text }) => text.toLowerCase().includes(words))
      return spot.on === 'board' && asked === undefined && tag === undefined && isNear && isSaid
    })
    .map(({ comment, x, y }) => ({ ...comment, x, y }))
  const tags = tagsOf(state).map(({ name, colour, ids }) => ({ name, colour, frames: ids.length }))
  const { theme, background } = state
  return {
    frames,
    connectors,
    comments,
    ...(tags.length === 0 ? {} : { tags }),
    ...(theme && { theme }),
    ...(background && { background }),
  }
}

/** Every branch, also what is folded away, which has no place on the board. */
function describeMap(frame: Parameters<typeof mapNodes>[0]) {
  const seen = new Map(mapNodes(frame).map((node) => [node.id, node]))
  return branchTree(frame.branches ?? []).map(({ item }) => {
    const node = seen.get(item.id)
    if (node === undefined) return { ...item, folded: true }
    const { way: _, ...rest } = node
    return rest
  })
}
