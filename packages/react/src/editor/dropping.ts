import { kanbanGrid } from '@agent-whiteboard/engine'
import { isOn, waysOf } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

interface Point {
  readonly x: number
  readonly y: number
}
interface Box extends Point {
  readonly width: number
  readonly height: number
}
export interface Drop {
  /** None if all of it would stay where it is. */
  readonly edits: readonly Command[]
  readonly says: string
  /** Where it would go: a line between two cards or columns, or the outline of what would hold it. */
  readonly mark: Box | undefined
  /** What does not come along. */
  readonly stays: readonly string[]
}
type Target = Point & { readonly id: string }
interface Landing {
  readonly item: WorldFrame
  readonly to: Target
}

const isSection = (frame: WorldFrame | undefined): boolean => frame?.style?.preset === 'section'
const isPlain = ({ kanban, card, chart, matrix, calendar, branches, artwork, style }: WorldFrame): boolean =>
  [kanban, card, chart, matrix, calendar, branches, artwork].every((content) => content === undefined) &&
  (style === undefined || style.preset === 'rect')
/** Two boxes of one size that touch are not lanes for each other. */
const isRoomier = (one: Box, other: Box): boolean => one.width > other.width && one.height > other.height
/** A lane is a swimlane, or a plain frame in a pool that shares a whole side with the next one. */
const isLane = (frames: readonly WorldFrame[], one: WorldFrame): boolean =>
  one.parent !== null &&
  (one.lane !== undefined ||
    (isPlain(one) &&
      frames.some(
        (other) =>
          other.id !== one.id &&
          other.parent === one.parent &&
          isPlain(other) &&
          ((other.y === one.y &&
            other.height === one.height &&
            (other.x + other.width === one.x || one.x + one.width === other.x)) ||
            (other.x === one.x &&
              other.width === one.width &&
              (other.y + other.height === one.y || one.y + one.height === other.y))),
      )))

/**
 * What letting go of frames does, for each of them with its new place on the board. The innermost container that takes
 * a frame gets it: a kanban column takes cards, and a section or a lane takes everything. A frame that is in an
 * ordinary frame stays in it. Cards that are dragged together with other things stay in their kanban, so that a group
 * or a choice around it does not take it apart.
 *
 * With `copies`, which has a new ID for each old one, it is the copies that are let go. They are on the open board at
 * the new places already, and the frames that they were made of stay as they are.
 */
export function dropping(
  frames: readonly WorldFrame[],
  blocked: ReadonlySet<string>,
  targets: readonly Target[],
  copies?: ReadonlyMap<string, string>,
): Drop {
  const byId = new Map<string, WorldFrame>(frames.map((frame) => [frame.id, frame])),
    named = targets.map(({ id }) => id),
    dropped = new Set(copies === undefined ? named : []),
    held = new Set(named)
  // Parents come before what they contain.
  for (const frame of frames) if (frame.parent !== null && held.has(frame.parent)) held.add(frame.id)
  const landings = targets.flatMap((to): Landing[] => {
    const item = byId.get(to.id)
    return item === undefined || (item.parent !== null && held.has(item.parent)) ? [] : [{ item, to }]
  })
  const parentOf = (item: WorldFrame) => byId.get(item.parent ?? ''),
    boardOf = (item: WorldFrame) =>
      item.kanban === 'column' || item.lane !== undefined ? parentOf(item)?.id : undefined,
    open = (frame: WorldFrame) => !held.has(frame.id) && !frame.locked && !blocked.has(frame.id)

  // With many frames on their way through thousands, looking at all the others for each of them would take long.
  const holders = frames.filter(
    (frame) =>
      (frame.kanban !== undefined || isSection(frame) || (frame.parent !== null && isPlain(frame))) && open(frame),
  )
  /** What gets a frame, or nothing for the open board. */
  const holderOf = ({ item, to }: Landing): WorldFrame | undefined => {
    const x = to.x + item.width / 2,
      y = to.y + item.height / 2,
      from = parentOf(item),
      isCard = item.card !== undefined || from?.kanban === 'column',
      ways = item.lane === undefined ? undefined : waysOf(frames),
      isLoose = from === undefined || from.kanban === 'column' || isSection(from) || isLane(frames, from)
    const holder = holders.findLast(
      (frame) =>
        isOn(frame, { x, y }) &&
        // What a turned frame cuts off, it cuts as if it stood upright.
        (!frame.clip || isOn({ ...frame, style: undefined }, { x, y })) &&
        open(frame) &&
        // Lanes go among lanes that lie the same way.
        (ways?.has(frame.id) !== true || ways.get(frame.id) === item.lane) &&
        (frame.kanban !== undefined
          ? isCard
          : isLoose &&
            (ways === undefined
              ? isSection(frame) || ((frame.lane !== undefined || isRoomier(frame, item)) && isLane(frames, frame))
              : isSection(frame))),
    )
    if (holder?.kanban !== 'board') return holder ?? (isLoose ? undefined : from)
    // Between two columns, or over the title: the nearest column.
    const away = (column: WorldFrame) => Math.abs(column.x + column.width / 2 - x)
    return (
      frames
        .filter((frame) => frame.kanban === 'column' && frame.parent === holder.id && open(frame))
        .sort((a, b) => away(a) - away(b))[0] ?? (isLoose ? undefined : from)
    )
  }

  const lanesIn = waysOf(frames),
    isRow = (item: WorldFrame, holder: WorldFrame) =>
      item.lane === undefined ? holder.kanban !== undefined : lanesIn.has(holder.id)
  const isSeated = ({ item }: Landing) => boardOf(item) !== undefined || parentOf(item)?.kanban !== undefined,
    isCard = ({ item }: Landing) => item.card !== undefined || parentOf(item)?.kanban === 'column',
    areSeated = landings.every(isSeated),
    areCards = landings.every(isCard)
  const rows = new Map<string, Landing[]>(),
    moves: Command[] = [],
    stays: string[] = []
  let mark: Box | undefined
  for (const landing of landings) {
    const { item, to } = landing,
      from = parentOf(item),
      board = boardOf(item)
    const holder = board === undefined ? holderOf(landing) : byId.get(board)
    if (copies === undefined && isSeated(landing) && !areSeated && !(areCards && holder?.kanban !== undefined)) {
      stays.push(item.id)
      continue
    }
    if (holder !== undefined && isRow(item, holder)) {
      rows.set(holder.id, [...(rows.get(holder.id) ?? []), landing])
      continue
    }
    const parent = holder?.id ?? null
    if (copies !== undefined) {
      if (parent !== null) moves.push({ edit: 'reparentFrame', id: copies.get(item.id) ?? item.id, parent })
      mark ??= holder
      continue
    }
    const isLeaving = from?.kanban === 'column'
    if (to.x !== item.x || to.y !== item.y || isLeaving)
      moves.push(isLeaving ? { edit: 'moveCard', column: null, ...to } : { edit: 'moveFrame', ...to })
    if (parent !== (isLeaving ? null : item.parent)) {
      moves.push({ edit: 'reparentFrame', id: item.id, parent })
      if (holder !== undefined) mark ??= holder
    }
  }
  for (const [id, arriving] of rows) {
    const holder = byId.get(id)
    if (holder === undefined) continue
    const way = arriving[0]?.item.lane,
      isBoard = holder.kanban === 'board' || way !== undefined,
      isAcross = isBoard && way !== 'across',
      along = (one: Box) => (isAcross ? one.x + one.width / 2 : one.y + one.height / 2)
    const here = frames
        .filter((frame) => frame.parent === id && (!isBoard || frame.kanban === 'column' || frame.lane !== undefined))
        .sort((a, b) => (isAcross ? a.x - b.x : a.y - b.y || a.x - b.x)),
      others = here.filter((frame) => !dropped.has(frame.id)),
      sorted = arriving
        .map(({ item, to }) => ({ id: copies?.get(item.id) ?? item.id, at: along({ ...item, ...to }) }))
        .sort((a, b) => a.at - b.at)
    let order: readonly string[] = here
      .filter((frame) => !dropped.has(frame.id) || sorted.some((one) => one.id === frame.id))
      .map((frame) => frame.id)
    for (const { id: moved, at } of sorted) {
      const next = others.find((one) => along(one) > at),
        rest = order.filter((one) => one !== moved),
        after = rest.toSpliced(next === undefined ? rest.length : rest.indexOf(next.id), 0, moved)
      mark ??= between(holder, others, next, way)
      if (after.join() === order.join()) continue
      order = after
      const before = next?.id ?? null
      const isNew = copies !== undefined || byId.get(moved)?.parent !== id
      if (isBoard && isNew) moves.push({ edit: 'reparentFrame', id: moved, parent: id })
      moves.push(
        isBoard ? { edit: 'moveKanbanColumn', id: moved, before } : { edit: 'moveCard', id: moved, column: id, before },
      )
    }
  }
  const [first] = landings,
    one =
      first?.item.card !== undefined
        ? 'Move card'
        : first?.item.lane !== undefined
          ? 'Move lane'
          : first?.item.kanban === 'column'
            ? 'Move column'
            : 'Move frame'
  return { edits: moves, says: landings.length > 1 ? 'Move frames' : one, mark, stays }
}
/** Puts copies beside what they were made of, in the same frame or right after it in the same column. */
export function besideOriginals(
  frames: readonly WorldFrame[],
  roots: readonly WorldFrame[],
  copies: ReadonlyMap<string, string>,
): readonly Command[] {
  return roots.flatMap((item): readonly Command[] => {
    const id = copies.get(item.id),
      { parent } = item,
      holder = frames.find((frame) => frame.id === parent)
    if (id === undefined || parent === null) return []
    const nested: Command = { edit: 'reparentFrame', id, parent }
    if (holder?.kanban === undefined && item.lane === undefined) return [nested]
    const isBoard = holder?.kanban === 'board' || item.lane !== undefined,
      isAcross = isBoard && item.lane !== 'across',
      here = frames
        .filter(
          (frame) => frame.parent === parent && (!isBoard || frame.kanban === 'column' || frame.lane !== undefined),
        )
        .sort((a, b) => (isAcross ? a.x - b.x : a.y - b.y || a.x - b.x)),
      before = here[here.findIndex((frame) => frame.id === item.id) + 1]?.id ?? null
    return isBoard
      ? [nested, { edit: 'moveKanbanColumn', id, before }]
      : [{ edit: 'moveCard', id, column: parent, before }]
  })
}
/** The line in a column above the next card, or before the next column or lane. */
function between(
  holder: WorldFrame,
  others: readonly WorldFrame[],
  next: WorldFrame | undefined,
  way: WorldFrame['lane'],
): Box {
  const { inset, gap, heading, edge, title } = kanbanGrid,
    last = others.at(-1)
  if (way === 'across')
    return { x: holder.x, y: next?.y ?? (last ? last.y + last.height : holder.y), width: holder.width, height: 0 }
  if (way === 'down')
    return { x: next?.x ?? (last ? last.x + last.width : holder.x), y: holder.y, width: 0, height: holder.height }
  if (holder.kanban === 'board') {
    const x = next === undefined ? (last === undefined ? holder.x + edge : last.x + last.width + 6) : next.x - 6
    return { x, y: holder.y + title, width: 0, height: holder.height - title - edge }
  }
  const y =
    next === undefined ? (last === undefined ? holder.y + heading : last.y + last.height + gap / 2) : next.y - gap / 2
  return { x: holder.x + inset, y, width: holder.width - 2 * inset, height: 0 }
}
