import { z } from 'zod'
import { lastingText, listOf, type NonEmpty, record } from '../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { mostValues, redescribe, revalue, valueOn, valuesAfter } from './about.ts'
import { applyArrangement, arrangement, arrangementTouches, checkArrangement } from './arrangement.ts'
import { replaceBranches, replaceMapStyle } from './branch-change.ts'
import { calendar } from './calendar.ts'
import { chart } from './chart.ts'
import { framesOf } from './connector.ts'
import { tableSize } from './filter.ts'
import { heldRows } from './formula/formulas.ts'
import { formula } from './formula.ts'
import {
  ancestry,
  type Board,
  type BoardReader,
  called,
  distance,
  extent,
  type Frame,
  type FrameId,
  frame,
  groupId,
  heldBy,
  label,
  noteOwner,
  origin,
  position,
  siblings,
  subtreeSize,
} from './frame.ts'
import { applyLane, checkLane, divider, laneTouches } from './lane.ts'
import { linkAddress, relink } from './link.ts'
import { badTable, type Matrix, type MatrixInput, matrix } from './matrix.ts'
import { artwork, fingerprint, fits, pictureLook, pictureSource } from './media.ts'
import { hiddenCell } from './merges.ts'
import { applyRestyle, checkRestyle, misfit, restyleParts, restyleTouches } from './restyle.ts'
import { applyRetag, checkRetag, retag, retagTouches } from './retag.ts'
import { applyRework, checkRework, makeRoom, place, placeOf, rework, reworkTouches, sameButForRoom } from './rework.ts'
import { carriedRuns, hasLook, runs, type WrittenRun, wordsOf } from './run.ts'
import { applyFit, checkFit, fit } from './section.ts'
import { objectId } from './spatial-index.ts'
import { style } from './style.ts'
import { mergeTable, tablePlaces } from './table-merge.ts'

export const create = record({
  kind: z.literal('create'),
  item: frame,
  order: listOf(objectId).optional(),
  /** The cards that it stood between in a kanban. */
  place: place.optional(),
})
export const remove = record({ kind: z.literal('remove'), item: frame })
export const relocate = record({ kind: z.literal('position'), id: objectId, before: position, after: position })
export const rename = record({ kind: z.literal('label'), id: objectId, before: label, after: label })
const words = record({ label, runs: runs.nullable() }).refine(
  (face) => face.runs === null || wordsOf(face.runs) === face.label,
  'The runs together are the label',
)
/** The whole label with the looks of its parts. Each side is complete, so no step ever counts letters in another text. */
export const rewrite = record({ kind: z.literal('text'), id: objectId, before: words, after: words })
/** Other words for a frame. What stays of parts that look different keeps their look. */
export function relabel(item: Frame, label: string, written?: readonly WrittenRun[]) {
  if (item.runs === undefined) return { kind: 'label', id: item.id, before: item.label, after: label }
  const after = written ?? carriedRuns(item.runs, label)
  return {
    kind: 'text',
    id: item.id,
    before: { label: item.label, runs: item.runs },
    after: { label, runs: after.some(hasLook) ? after : null },
  }
}
export const lock = record({ kind: z.literal('locked'), id: objectId, before: z.boolean(), after: z.boolean() })
export const visibility = record({ kind: z.literal('hidden'), id: objectId, before: z.boolean(), after: z.boolean() })
export const selfGrowth = record({ kind: z.literal('grows'), id: objectId, before: z.boolean(), after: z.boolean() })
export const stack = record({
  kind: z.literal('stack'),
  id: objectId,
  before: listOf(objectId),
  after: listOf(objectId),
})
export const restyle = record({
  kind: z.literal('style'),
  id: objectId,
  before: style.nullable(),
  after: style.nullable(),
})
const dimensions = record({ width: extent, height: extent })
/** A frame that grows with what is in it. */
const growth = record({ before: dimensions, after: dimensions })
export const replaceCalendar = record({
  kind: z.literal('calendar'),
  id: objectId,
  before: calendar.nullable(),
  after: calendar.nullable(),
  size: growth.optional(),
})
export const replaceTable = record({
  kind: z.literal('matrix'),
  id: objectId,
  before: matrix.nullable(),
  after: matrix.nullable(),
  size: growth.optional(),
})
export const replaceChart = record({ kind: z.literal('chart'), id: objectId, before: chart, after: chart })
export const replaceFormula = record({ kind: z.literal('formula'), id: objectId, before: formula, after: formula })
export const regroup = record({
  kind: z.literal('group'),
  id: objectId,
  before: groupId.nullable(),
  after: groupId.nullable(),
})
const noteFace = record({ width: extent, height: extent, style: style.nullable(), owner: noteOwner.nullable() })
export const reviseNote = record({ kind: z.literal('note'), id: objectId, before: noteFace, after: noteFace })
export const resize = record({ kind: z.literal('size'), id: objectId, before: dimensions, after: dimensions })
export const redraw = record({ kind: z.literal('artwork'), id: objectId, before: artwork, after: artwork })
const drawing = record({ width: extent, height: extent, artwork })
export const rescale = record({ kind: z.literal('drawing'), id: objectId, before: drawing, after: drawing })
const pictureFace = record({ x: distance, y: distance, width: extent, height: extent, ...pictureLook })
export const revisePicture = record({
  kind: z.literal('picture'),
  id: objectId,
  before: pictureFace,
  after: pictureFace,
  /** Another picture in the place of the one with this fingerprint. */
  source: record({ replaces: lastingText('PictureFingerprint', 40), by: pictureSource }).optional(),
})
export const readdress = record({ kind: z.literal('address'), id: objectId, before: linkAddress, after: linkAddress })
/** How a picture on the board looks and where it is, without the picture itself. */
export function pictureFaceOf({ x, y, width, height, artwork }: Frame) {
  if (artwork?.kind !== 'picture') return undefined
  const { kind: _kind, type: _type, across: _across, down: _down, data: _data, ...look } = artwork
  return pictureFace.parse({ x, y, width, height, ...look })
}
export const change = z.discriminatedUnion('kind', [
  arrangement,
  revisePicture,
  readdress,
  replaceCalendar,
  replaceBranches,
  replaceMapStyle,
  resize,
  reviseNote,
  redraw,
  divider,
  create,
  remove,
  relocate,
  rename,
  lock,
  stack,
  visibility,
  restyle,
  restyleParts,
  relink,
  retag,
  rewrite,
  replaceTable,
  replaceChart,
  replaceFormula,
  rework,
  regroup,
  rescale,
  redescribe,
  revalue,
  fit,
  selfGrowth,
])
export type Change = z.output<typeof change>
export function tableChange(
  state: BoardReader,
  id: string,
  transform: (before: Matrix | undefined) => MatrixInput | Refusal<'invalid' | 'deleted'> | undefined,
  {
    grows = false,
    size,
  }: { readonly grows?: boolean; readonly size?: (now: Size, table: Matrix) => z.input<typeof dimensions> } = {},
) {
  const key = objectId.safeParse(id)
  if (!key.success) return refuse('invalid', 'Supply a frame ID')
  const item = state.frames.get(key.data)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  const given = transform(item.matrix)
  if (given === undefined)
    return item.matrix === undefined
      ? refuse('invalid', `${called(item)} has no table. Choose a frame with a table`)
      : refuse('deleted', 'This table has no such row or column. Read it again for the IDs')
  if (isRefusal(given)) return given
  const after = { ...given, rows: heldRows(given.rows, given.columns) },
    hidden = hiddenCell(after)
  if (hidden !== undefined)
    return refuse(
      'invalid',
      `${hidden.cell} is part of the merged cell ${hidden.under}. Write in ${hidden.under} instead, or unmerge it first`,
    )
  const { matrix: before, width, height } = item,
    read = matrix.safeParse(after),
    table = read.data
  // A chart fills its frame, so only a table takes its frame along.
  const larger =
    table === undefined || before === undefined
      ? undefined
      : size !== undefined
        ? resizedWith(item, { width, height }, size(item, table))
        : // What is written in a cell can bring its row in sight or out of it.
          (grows || before.filter !== undefined || table.filter !== undefined) && before.plot === undefined
          ? resizedWith(item, tableSize(before), tableSize(table))
          : undefined
  const next = replaceTable.safeParse({
    kind: 'matrix',
    id,
    before: item.matrix ?? null,
    after,
    size: larger,
  })
  return next.success
    ? next.data
    : refuse('invalid', read.success ? 'Use a smaller table. Its frame cannot get that large' : badTable(read.error))
}

type Size = z.output<typeof dimensions>
const sum = (is: number, was: number, will: number) => (is === was ? will : is + will - was)
/** The frame gets larger or smaller by as much as its contents do. */
export function resizedWith(frame: Size, was: z.input<typeof dimensions>, will: z.input<typeof dimensions>) {
  if (was.width === will.width && was.height === will.height) return undefined
  const after = {
    width: Math.max(16, frame.width + will.width - was.width),
    height: Math.max(16, frame.height + will.height - was.height),
  }
  return { before: { width: frame.width, height: frame.height }, after }
}
/** The size of a frame after its contents grew, also if it was resized meanwhile. */
function sizeAfter(item: Frame, { before, after }: z.output<typeof growth>) {
  return dimensions.safeParse({
    width: sum(item.width, before.width, after.width),
    height: sum(item.height, before.height, after.height),
  }).data
}
function tableAfter(item: Frame, edit: z.output<typeof replaceTable>): Matrix | null | undefined {
  if (JSON.stringify(item.matrix ?? null) === JSON.stringify(edit.before)) return edit.after
  if (item.matrix === undefined || edit.before === null || edit.after === null) return undefined
  return matrix.safeParse(mergeTable(item.matrix, edit.before, edit.after)).data
}

export function locate(
  state: BoardReader,
  item: Frame,
  parent: FrameId | null,
  world: { readonly x: number; readonly y: number },
) {
  const chain = ancestry(state, parent, item.id)
  if (isRefusal(chain)) return chain
  const offset = origin(chain)
  const after = position.safeParse({
    parent,
    x: parent === item.parent && offset.x + item.x === world.x ? item.x : world.x - offset.x,
    y: parent === item.parent && offset.y + item.y === world.y ? item.y : world.y - offset.y,
  })
  if (!after.success || offset.x + after.data.x !== world.x || offset.y + after.data.y !== world.y)
    return refuse('invalid', 'Choose a position closer to the parent origin')
  const { x, y, id } = item
  return relocate.parse({ kind: 'position', id, before: { x, y, parent: item.parent }, after: after.data })
}

const stale = () => refuse('changed_since', 'Read the current frame before changing it')
export function checkFrame(state: BoardReader, edit: Change) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  if (edit.kind === 'arrange') return checkArrangement(state, edit)
  if (edit.kind === 'divider') return checkLane(state, edit)
  if (edit.kind === 'rework') return checkRework(state, edit)
  if (edit.kind === 'restyle') return checkRestyle(state, edit)
  if (edit.kind === 'tags') return checkRetag(state, edit)
  if (edit.kind === 'create') {
    if (edit.item.locked) return refuse('invalid', 'Create an unlocked frame')
    const parents = ancestry(state, edit.item.parent)
    if (isRefusal(parents)) return parents
    const held = heldBy(parents)
    if (held !== undefined) return held
    const corner = origin(parents)
    if (subtreeSize(state, edit.item, corner.x + edit.item.x, corner.y + edit.item.y) === undefined)
      return refuse('invalid', 'Use larger frame dimensions at this position')
    if (state.frames.has(edit.item.id)) return stale()
    return undefined
  }
  const id = edit.kind === 'remove' ? edit.item.id : edit.id
  const item = state.frames.get(id)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  const chain = ancestry(state, item.parent)
  if (isRefusal(chain)) return chain
  const held = heldBy(edit.kind === 'locked' ? chain : [...chain, item])
  if (held !== undefined) return held
  switch (edit.kind) {
    case 'remove':
      if (state.margin.comments.some((c) => c.at.split('/')[0] === id)) return stale()
      if (
        !sameButForRoom(state, item, edit.item) ||
        state.children.has(id) ||
        Array.from(state.edges.values()).some((e) => framesOf(e).includes(id))
      )
        return stale()
      break
    case 'stack': {
      const current = siblings(state, item.parent)
      if (JSON.stringify(current) !== JSON.stringify(edit.before)) return stale()
      const others = (ids: readonly FrameId[]) => JSON.stringify(ids.filter((key) => key !== id))
      if (edit.after.length !== current.length || others(current) !== others(edit.after))
        return refuse('invalid', 'Move only the selected sibling')
      break
    }
    case 'note': {
      if (
        item.width !== edit.before.width ||
        item.height !== edit.before.height ||
        JSON.stringify(item.style ?? null) !== JSON.stringify(edit.before.style) ||
        (item.noteOwner ?? null) !== edit.before.owner
      )
        return stale()
      if (
        item.artwork !== undefined ||
        item.matrix !== undefined ||
        item.calendar !== undefined ||
        item.branches !== undefined ||
        item.entity !== undefined ||
        item.chart !== undefined ||
        item.card !== undefined ||
        item.kanban !== undefined ||
        item.lane !== undefined ||
        item.formula !== undefined
      )
        return refuse('invalid', 'Use a plain frame for a sticky note')
      const offset = origin(chain)
      const { width, height } = edit.after
      if (subtreeSize(state, { ...item, width, height }, offset.x + item.x, offset.y + item.y) === undefined)
        return refuse('invalid', 'Use representable note dimensions')
      break
    }
    case 'size': {
      if (item.width !== edit.before.width || item.height !== edit.before.height) return stale()
      const offset = origin(chain)
      if (
        !fits(item.artwork, edit.after.width, edit.after.height) ||
        subtreeSize(state, { ...item, ...edit.after }, offset.x + item.x, offset.y + item.y) === undefined
      ) {
        return refuse(
          'invalid',
          'Use a representable size that fits the content, and keep the proportions of a picture',
        )
      }
      break
    }
    case 'artwork':
      if (edit.before.kind !== 'ink' || edit.after.kind !== 'ink' || !fits(edit.after, item.width, item.height)) {
        return refuse('invalid', 'Keep a nonempty stroke inside its bounds')
      }
      if (JSON.stringify(item.artwork) !== JSON.stringify(edit.before)) return stale()
      break
    case 'drawing': {
      const { width, height, artwork } = item,
        offset = origin(chain)
      if (JSON.stringify({ width, height, artwork }) !== JSON.stringify(edit.before)) return stale()
      if (
        edit.after.artwork.kind !== 'ink' ||
        !fits(edit.after.artwork, edit.after.width, edit.after.height) ||
        subtreeSize(state, { ...item, ...edit.after }, offset.x + item.x, offset.y + item.y) === undefined
      )
        return refuse('invalid', 'Choose a size that the drawing can have')
      break
    }
    case 'picture': {
      const art = item.artwork
      if (art?.kind !== 'picture') return refuse('invalid', 'Choose a picture')
      const { x, y, width, height, ...look } = edit.after
      const { type, across, down, data } = edit.source?.by ?? art
      if (
        JSON.stringify(pictureFaceOf(item)) !== JSON.stringify(edit.before) ||
        (edit.source !== undefined && edit.source.replaces !== fingerprint(art.data))
      )
        return stale()
      const offset = origin(chain)
      if (
        !fits({ kind: 'picture', type, across, down, data, ...look }, width, height) ||
        subtreeSize(state, { ...item, width, height }, offset.x + x, offset.y + y) === undefined
      )
        return refuse('invalid', 'Crop inside the picture, and keep its proportions')
      break
    }
    case 'address':
      if (item.artwork?.kind !== 'link') return refuse('invalid', 'Choose a link card')
      if (item.artwork.address !== edit.before) return stale()
      break
    case 'matrix':
    case 'calendar':
      if (edit.size !== undefined) {
        const offset = origin(chain),
          size = sizeAfter(item, edit.size)
        if (
          size === undefined ||
          !fits(item.artwork, size.width, size.height) ||
          subtreeSize(state, { ...item, ...size }, offset.x + item.x, offset.y + item.y) === undefined
        )
          return refuse('invalid', 'Make the frame larger or its contents smaller first')
      }
      if (
        edit.kind === 'matrix'
          ? tableAfter(item, edit) === undefined
          : JSON.stringify(item.calendar ?? null) !== JSON.stringify(edit.before)
      )
        return stale()
      break
    case 'branches':
    case 'mapStyle':
    case 'chart':
    case 'formula':
    case 'style':
    case 'group':
    case 'link':
    case 'alt':
      if (edit.kind === 'alt' && item.artwork?.kind === 'picture')
        return refuse('invalid', 'A picture has its description among its own looks')
      if (JSON.stringify(item[edit.kind] ?? null) !== JSON.stringify(edit.before)) return stale()
      break
    case 'data':
      if (edit.steps.some(({ name, before }) => valueOn(item, name) !== before)) return stale()
      if (valuesAfter(item, edit).length > mostValues)
        return refuse('invalid', `A frame holds at most ${mostValues} values`)
      break
    case 'fit':
      return checkFit(state, item, edit)
    case 'hidden':
    case 'grows':
      if ((item[edit.kind] ?? false) !== edit.before) return stale()
      break
    case 'text':
      if (JSON.stringify({ label: item.label, runs: item.runs ?? null }) !== JSON.stringify(edit.before)) return stale()
      break
    case 'label':
      if (item.runs !== undefined || item.label !== edit.before) return stale()
      break
    case 'locked':
      if (item[edit.kind] !== edit.before) return stale()
      break
    case 'position': {
      if (item.parent !== edit.before.parent || item.x !== edit.before.x || item.y !== edit.before.y) return stale()
      const parents = ancestry(state, edit.after.parent, id)
      if (isRefusal(parents)) return parents
      const offset = origin(parents)
      if (subtreeSize(state, item, offset.x + edit.after.x, offset.y + edit.after.y) === undefined)
        return refuse('invalid', 'Move closer or increase frame dimensions')
      return heldBy(parents)
    }
  }
  if (
    (edit.kind === 'matrix' || edit.kind === 'calendar' || edit.kind === 'branches' || edit.kind === 'style') &&
    edit.after
  )
    return misfit(item, { ...item, [edit.kind]: edit.after })
  return undefined
}

export function frameTouches(state: BoardReader, edit: Change): NonEmpty<Touch> {
  if (edit.kind === 'arrange') return arrangementTouches(edit)
  if (edit.kind === 'divider') return laneTouches(state, edit)
  if (edit.kind === 'rework') return reworkTouches(state, edit)
  if (edit.kind === 'restyle') return restyleTouches(state, edit)
  if (edit.kind === 'tags') return retagTouches(state, edit)
  if ('item' in edit)
    return [
      { writes: placeFrom(edit.item.id), what: 'existence' },
      ...(edit.item.parent === null ? [] : [{ uses: placeFrom(edit.item.parent), what: 'existence' } as const]),
    ]
  // It fits itself to whatever size the frame has by then, so nothing that others do is in its way.
  if (edit.kind === 'fit' && edit.how !== undefined) return [{ uses: placeFrom(edit.id), what: 'existence' }]
  const touches: Touch[] = []
  if (edit.kind === 'fit') {
    touches.push(
      { writes: placeFrom(edit.id + '/size'), what: 'content' },
      { writes: placeFrom(edit.id + '/position'), what: 'content' },
    )
    for (const id of state.children.get(edit.id) ?? [])
      touches.push({ uses: placeFrom(id + '/position'), what: 'content' })
  }
  if (edit.kind === 'note')
    touches.push(
      { writes: placeFrom(edit.id + '/style'), what: 'content' },
      { writes: placeFrom(edit.id + '/size'), what: 'content' },
    )
  if (edit.kind === 'drawing')
    touches.push(
      { writes: placeFrom(edit.id + '/artwork'), what: 'content' },
      { writes: placeFrom(edit.id + '/size'), what: 'content' },
    )
  if (edit.kind === 'picture') {
    touches.push({ writes: placeFrom(edit.id + '/size'), what: 'content' })
    if (edit.before.x !== edit.after.x || edit.before.y !== edit.after.y)
      touches.push({ writes: placeFrom(edit.id + '/position'), what: 'content' })
  }
  if (edit.kind === 'size' || edit.kind === 'note' || edit.kind === 'picture' || edit.kind === 'drawing')
    touches.push({ uses: placeFrom(edit.id + '/position'), what: 'content' })
  if (edit.kind === 'stack') {
    for (const key of edit.before)
      touches.push(
        { writes: placeFrom(key + '/stack'), what: 'content' },
        { uses: placeFrom(key + '/parent'), what: 'content' },
        { uses: placeFrom(key + '/locked'), what: 'content' },
      )
  }
  const parents = new Set<FrameId>()
  for (const start of [state.frames.get(edit.id)?.parent, edit.kind === 'position' ? edit.after.parent : null]) {
    let id = start
    while (id !== undefined && id !== null && !parents.has(id)) {
      parents.add(id)
      const dependency =
        edit.kind === 'position' ||
        edit.kind === 'size' ||
        edit.kind === 'note' ||
        edit.kind === 'picture' ||
        edit.kind === 'drawing'
          ? '/position'
          : '/parent'
      touches.push(
        { uses: placeFrom(id + dependency), what: 'content' },
        { uses: placeFrom(id + '/locked'), what: 'content' },
      )
      id = state.frames.get(id)?.parent
    }
  }
  if (edit.kind === 'position' && edit.before.parent !== edit.after.parent)
    touches.push({ writes: placeFrom(edit.id + '/parent'), what: 'content' })
  else touches.push({ uses: placeFrom(edit.id + '/parent'), what: 'content' })
  if (edit.kind !== 'locked') touches.push({ uses: placeFrom(edit.id + '/locked'), what: 'content' })
  if ((edit.kind === 'matrix' || edit.kind === 'calendar') && edit.size !== undefined)
    touches.push({ writes: placeFrom(edit.id + '/size'), what: 'content' })
  const place = edit.id + '/' + (edit.kind === 'text' ? 'label' : edit.kind)
  if (edit.kind === 'data') {
    for (const { name } of edit.steps) touches.push({ writes: placeFrom(`${place}/${name}`), what: 'content' })
    return [{ uses: placeFrom(edit.id), what: 'existence' }, ...touches]
  }
  if (edit.kind === 'matrix') {
    const { writes, uses } = tablePlaces(edit.before, edit.after)
    for (const part of writes) touches.push({ writes: placeFrom(place + part), what: 'content' })
    for (const part of uses) touches.push({ uses: placeFrom(place + part), what: 'content' })
    return [{ uses: placeFrom(edit.id), what: 'existence' }, ...touches]
  }
  return [{ writes: placeFrom(place), what: 'content' }, ...touches]
}

/** This frame and some above it. A board can have thousands, and undo needs only one that is still there. */
const keptAbove = 20
/** The layers with this frame below the one that was above it, if that one is still there. */
function putBack(state: BoardReader, { id, parent }: Frame, order: readonly FrameId[]): readonly FrameId[] {
  const others = siblings(state, parent).filter((other) => other !== id),
    above = order.slice(order.indexOf(id) + 1).find((other) => others.includes(other)),
    at = above === undefined ? others.length : others.indexOf(above)
  return others.toSpliced(at, 0, id)
}

export function applyFrame(state: Board, edit: Change): Change {
  if (edit.kind === 'arrange') return applyArrangement(state, edit)
  if (edit.kind === 'divider') return applyLane(state, edit)
  if (edit.kind === 'rework') return applyRework(state, edit)
  if (edit.kind === 'restyle') return applyRestyle(state, edit)
  if (edit.kind === 'tags') return applyRetag(state, edit)
  if (edit.kind === 'create') {
    state.put(edit.item)
    if (edit.order !== undefined) state.restack(edit.item.parent, putBack(state, edit.item, edit.order))
    makeRoom(state, edit.item, edit.place)
    return { kind: 'remove', item: edit.item }
  }
  if (edit.kind === 'remove') {
    const layers = siblings(state, edit.item.parent),
      at = layers.indexOf(edit.item.id),
      order = layers.slice(at, at + keptAbove),
      item = state.frames.get(edit.item.id) ?? edit.item,
      place = placeOf(state, item)
    state.remove(item.id)
    return { kind: 'create', item, order, ...(place === undefined ? {} : { place }) }
  }
  const item = state.frames.get(edit.id)
  if (item === undefined) throw new Error('Missing checked frame')
  if (edit.kind === 'stack') {
    state.restack(item.parent, edit.after)
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'matrix' || edit.kind === 'calendar') {
    const { [edit.kind]: prior, ...rest } = item,
      after = edit.kind === 'matrix' ? tableAfter(item, edit) : edit.after,
      size = edit.size === undefined ? undefined : sizeAfter(item, edit.size)
    state.put(frame.parse({ ...rest, ...size, ...(after === null ? {} : { [edit.kind]: after }) }))
    return change.parse({
      kind: edit.kind,
      id: edit.id,
      before: after,
      after: prior ?? null,
      size: size && { before: size, after: { width: item.width, height: item.height } },
    })
  }
  if (
    edit.kind === 'branches' ||
    edit.kind === 'mapStyle' ||
    edit.kind === 'chart' ||
    edit.kind === 'formula' ||
    edit.kind === 'style' ||
    edit.kind === 'group' ||
    edit.kind === 'link' ||
    edit.kind === 'alt'
  ) {
    const { [edit.kind]: _prior, ...rest } = item
    state.put(frame.parse(edit.after === null ? rest : { ...rest, [edit.kind]: edit.after }))
    return change.parse({ ...edit, before: edit.after, after: edit.before })
  }
  if (edit.kind === 'data') {
    const { data: _data, ...rest } = item,
      data = valuesAfter(item, edit)
    state.put(frame.parse(data.length === 0 ? rest : { ...rest, data }))
    return { ...edit, steps: edit.steps.map(({ name, before, after }) => ({ name, before: after, after: before })) }
  }
  if (edit.kind === 'note') {
    const { style: _style, noteOwner: _owner, ...rest } = item
    const { width, height, style: face, owner } = edit.after
    state.put(
      frame.parse({
        ...rest,
        width,
        height,
        ...(face === null ? {} : { style: face }),
        ...(owner === null ? {} : { noteOwner: owner }),
      }),
    )
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'picture') {
    const art = item.artwork
    if (art?.kind !== 'picture') throw new Error('Missing checked picture')
    const { x, y, width, height, ...look } = edit.after
    const { type, across, down, data } = art,
      old = { type, across, down, data }
    state.put(
      frame.parse({ ...item, x, y, width, height, artwork: { kind: 'picture', ...(edit.source?.by ?? old), ...look } }),
    )
    const back = { ...edit, before: edit.after, after: edit.before }
    return edit.source === undefined
      ? back
      : revisePicture.parse({ ...back, source: { replaces: fingerprint(edit.source.by.data), by: old } })
  }
  if (edit.kind === 'address') {
    state.put(frame.parse({ ...item, artwork: { kind: 'link', address: edit.after } }))
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'text') {
    const { runs: _runs, ...rest } = item,
      { label, runs } = edit.after
    state.put(frame.parse({ ...rest, label, ...(runs === null ? {} : { runs }) }))
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'fit') return applyFit(state, item, edit)
  if (edit.kind === 'hidden' || edit.kind === 'grows') {
    const { [edit.kind]: _prior, ...rest } = item
    state.put(frame.parse(edit.after ? { ...rest, [edit.kind]: true } : rest))
    return { ...edit, before: edit.after, after: edit.before }
  }
  const patch =
    edit.kind === 'position' || edit.kind === 'size' || edit.kind === 'drawing'
      ? edit.after
      : { [edit.kind]: edit.after }
  state.put(Object.freeze({ ...item, ...patch }))
  return change.parse({ ...edit, before: edit.after, after: edit.before })
}
