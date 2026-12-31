import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { bendsFrom, type Connector, type End, edgeId, framesOf, type Point } from '../../model/connector.ts'
import { faceBounds } from '../../model/face.ts'
import {
  ancestry,
  type Board,
  type BoardReader,
  called,
  type Frame,
  type FrameId,
  heldBy,
  origin,
} from '../../model/frame.ts'
import { holdsLanes, isSeated } from '../../model/kanban.ts'
import { contentName } from '../../model/restyle.ts'
import { isEven } from '../../model/shape.ts'
import { objectId } from '../../model/spatial-index.ts'
import { firstStyle } from '../../model/style.ts'
import { changing } from '../undo/restore-connectors.ts'
import { groupChange, groupParts } from '../undo/restore-group.ts'

type Axis = 'x' | 'y'
interface Placed {
  readonly item: Frame
  /** The top left corner on the board. */
  readonly x: number
  readonly y: number
}
const others = { left: 'right', right: 'left', top: 'bottom', bottom: 'top', auto: 'auto' } as const
const across = new Set(['left', 'right'])
/** Zero and not minus zero, which JSON does not know. */
const minus = (n: number): number => 0 - n

/** What changes in the style of a frame when it is flipped: which way round it is, and which way it is turned. */
function flippedLook(item: Frame, axis: Axis) {
  const { style, artwork } = item,
    flip = axis === 'x' ? 'flipX' : 'flipY',
    isDrawn = artwork !== undefined && artwork.kind !== 'link',
    isShape = artwork === undefined && contentName(item) === undefined && item.entity === undefined
  const after = {
    ...(isDrawn || (isShape && (style?.outline !== undefined || !isEven(style?.preset ?? 'rect', axis)))
      ? { [flip]: style?.[flip] === true ? null : true }
      : {}),
    ...(style?.degrees ? { degrees: minus(style.degrees) } : {}),
  }
  if (Object.keys(after).length === 0) return undefined
  const all: Readonly<Record<string, unknown>> = style === undefined ? { ...firstStyle('rect'), ...after } : after,
    before = Object.fromEntries(
      Object.keys(all).map((name) => [name, style?.[name as keyof NonNullable<typeof style>] ?? null]),
    )
  return { id: item.id, before, after: all }
}

export const flipFrames = defineEdit<BoardReader, Board>()({
  ...groupChange,
  name: 'flipFrames',
  role: 'editor',
  says: 'Mirror frames and lines left to right (x) or upside down (y), in place or around the middle of all of them. Shapes, pictures and drawings are mirrored, words never are. What is in a frame goes with it, and so do the lines between the frames. A kanban, swimlanes, a table, chart or schedule only changes its place',
  stored: groupParts.check(
    Schema.makeFilter(({ theme, background }) => theme === undefined && background === undefined, {
      message: 'To change the board itself use setTheme or setBackground',
    }),
  ),
  input: record({
    ids: Schema.Array(Schema.String)
      .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
      .annotate({ readOnly: true })
      .annotate({ description: 'Frames, b_..., and lines, e_...' }),
    axis: Schema.Literals(['x', 'y']).annotate({ description: 'x is left to right, y is upside down' }),
  }),
  example: { ids: ['b_1', 'b_2'], axis: 'x' },
  resolve: (state, { ids, axis }) => {
    const chosen = new Map<FrameId, Frame>(),
      lines = new Set<string>()
    for (const key of ids) {
      const id = readAs(objectId, key),
        line = readAs(edgeId, key),
        item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
      if (item !== undefined) chosen.set(item.id, item)
      else if (Result.isSuccess(line) && state.edges.has(line.success)) lines.add(key)
      else return refuse('deleted', `There is no ${key.slice(0, 80)} on the board. Choose frames and lines that are`)
    }
    const roots: Placed[] = []
    for (const item of chosen.values()) {
      const above = ancestry(state, item.parent)
      if (isRefusal(above)) return above
      if (above.some(({ id }) => chosen.has(id))) continue
      if (isSeated(state, item))
        return refuse(
          'invalid',
          'A kanban gives its columns and cards their places, and swimlanes have theirs. Leave them out',
        )
      const at = origin(above)
      roots.push({ item, x: at.x + item.x, y: at.y + item.y })
    }
    // With all that is in them. A kanban places its own cards, and a flow goes one way through its lanes.
    const bodies = [...roots]
    for (const { item, x, y } of bodies)
      if (item.kanban === undefined && !holdsLanes(state, item.id))
        for (const id of state.children.get(item.id) ?? []) {
          const child = state.frames.get(id)
          if (child !== undefined) bodies.push({ item: child, x: x + child.x, y: y + child.y })
        }
    const held = heldBy(bodies.map(({ item }) => item))
    if (held !== undefined) return held
    const placed = new Map<string, Placed>(bodies.map((body) => [body.item.id, body]))
    const goes = (edge: Connector): boolean => {
      const ends = framesOf(edge)
      return ends.every((id) => placed.has(id)) && (ends.length === 2 || lines.has(edge.id))
    }
    const going = [...state.edges.values()].filter(goes)

    // A point and its mirror image are together this far.
    const sum = reach(roots, going, axis),
      size = axis === 'x' ? 'width' : 'height'
    const isAlone = roots.length === 1 && going.every((edge) => framesOf(edge).length === 2),
      there = new Set(roots)
    const moves = bodies.flatMap((body) => {
      const { item } = body
      const isRoot = there.has(body),
        parent = item.parent === null ? undefined : state.frames.get(item.parent)
      if (isRoot && isAlone) return []
      const to = isRoot
        ? item[axis] + sum - 2 * body[axis] - item[size]
        : (parent?.[size] ?? 0) - item[axis] - item[size]
      if (to === item[axis]) return []
      const before = { x: item.x, y: item.y }
      return { id: item.id, before, after: { ...before, [axis]: to } }
    })
    const looks = bodies.flatMap(({ item }) => flippedLook(item, axis) ?? [])

    const point = (at: Point): Point => ({ x: at.x, y: at.y, [axis]: sum - at[axis] }),
      end = (at: End) => {
        if (!('id' in at)) return point(at)
        return across.has(at.side) === (axis === 'x') ? { ...at, side: others[at.side] } : at
      }
    const flipped = (edge: Connector): Connector =>
      ({
        ...edge,
        from: end(edge.from),
        to: end(edge.to),
        // Bends are kept from the middle between the ends, which is mirrored itself.
        ...(edge.via && { via: edge.via.map((at) => ({ x: at.x, y: at.y, [axis]: minus(at[axis]) })) }),
      }) as Connector
    const changed = going.filter((edge) => JSON.stringify(flipped(edge)) !== JSON.stringify(edge)),
      edges =
        changed.length === 0
          ? { changes: [] }
          : changing(
              state,
              changed.map(({ id }) => id),
              [],
              flipped,
            )
    if (isRefusal(edges)) return edges
    if (moves.length + looks.length + edges.changes.length === 0) return nothingToFlip(roots, lines.size, axis)
    const change = readAs(groupParts, { moves, looks, edges: edges.changes })
    return Result.isSuccess(change) ? change.success : refuse('invalid', 'Flip these closer to the middle of the board')
  },
})
function nothingToFlip(roots: readonly Placed[], lines: number, axis: Axis) {
  if (roots.length === 0 && lines > 0) return refuse('invalid', 'Choose the frames at the ends of the line too')
  const way = axis === 'x' ? 'flipped left to right' : 'flipped upside down',
    [only] = roots
  return roots.length === 1 && only !== undefined
    ? refuse('invalid', `${only.item.label === '' ? 'This' : called(only.item)} looks the same when it is ${way}`)
    : refuse('invalid', `These look the same when they are ${way}`)
}
/** Where frames and loose lines start and end along an axis, added up. */
function reach(roots: readonly Placed[], edges: readonly Connector[], axis: Axis) {
  let least = Infinity,
    most = -Infinity
  const add = (from: number, to: number) => {
    least = Math.min(least, from)
    most = Math.max(most, to)
  }
  for (const { item, x, y } of roots) {
    const box = faceBounds(item, x, y)
    if (axis === 'x') add(box.left, box.right)
    else add(box.top, box.bottom)
  }
  for (const { from, to, via = [] } of edges) {
    for (const at of [from, to]) if (!('id' in at)) add(at[axis], at[axis])
    if ('id' in from || 'id' in to) continue
    const base = bendsFrom({ ...from, width: 0, height: 0 }, { ...to, width: 0, height: 0 })
    for (const at of via) add(at[axis] + base[axis], at[axis] + base[axis])
  }
  return least + most
}
