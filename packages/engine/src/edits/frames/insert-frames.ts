import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { problemWith } from '../../kernel/define/input-problem.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { ifReads, readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../../kernel/define/refusal.ts'
import { loosened, routeEach } from '../../layout/routes.ts'
import { branches, branchId } from '../../model/branches.ts'
import { bendsInput, type Connector, connector, edgeId, framesOf, relocated, revised } from '../../model/connector.ts'
import { copiedContent } from '../../model/copied-content.ts'
import { imported } from '../../model/flow.ts'
import {
  Board,
  type BoardReader,
  distance,
  type Frame,
  type FrameId,
  frame,
  frameInWorld,
  groupId,
  scene,
} from '../../model/frame.ts'
import { columnOf, withStatus } from '../../model/kanban.ts'
import { type Matrix, matrix } from '../../model/matrix.ts'
import { objectId } from '../../model/spatial-index.ts'
import { dressed } from '../../model/theme-look.ts'
import { flowChange, mostConnectors, mostFrames } from '../undo/restore-flow.ts'

export const frameGroup = exactly({
  frames: Schema.Array(frame).annotate({ readOnly: true }),
  connectors: Schema.Array(connector).annotate({ readOnly: true }),
  tables: Schema.optional(Schema.Array(exactly({ id: objectId, matrix })).annotate({ readOnly: true })),
})
export interface FrameGroup {
  readonly frames: readonly Frame[]
  readonly connectors: readonly Connector[]
  /** What the charts among the frames show, if their tables are not among them. */
  readonly tables?: readonly { readonly id: FrameId; readonly matrix: Matrix }[] | undefined
}
/** A sticky note names who wrote it and who reacted. A copy of it is nobody's yet. */
const detached = ({ noteOwner: _owner, reactions: _reactions, ...item }: Frame): Frame => item

/**
 * Frames of a board with all that is in them and the connectors between them, or nothing if one is not there.
 * A card without its column takes the name of the column with it as its status.
 * A line with one end on the board goes with the frame it is attached to. It can also be asked for without that frame,
 * as a line that stands alone can, and then it comes loose from it.
 */
export function groupOf(state: BoardReader, ids: readonly string[]): FrameGroup | undefined {
  const asked = new Set(ids),
    known = new Set<string>([...state.frames.keys(), ...state.edges.keys()]),
    inside = new Set<string>(),
    frames: Frame[] = []
  if (ids.some((id) => !known.has(id))) return undefined
  const placed = scene(state)
  // Every frame comes after its parent here.
  for (const { id, parent, x, y } of placed) {
    const item = state.frames.get(id),
      isRoot = parent === null || !inside.has(parent)
    if (item === undefined || (isRoot && !asked.has(id))) continue
    inside.add(id)
    frames.push(
      isRoot
        ? { ...withStatus(item, columnOf(state, item)), parent: null, x: mustBe(distance, x), y: mustBe(distance, y) }
        : item,
    )
  }
  const charted = new Set(frames.flatMap(({ chart }) => (chart === undefined ? [] : [chart.table]))),
    tables = [...charted].flatMap((id) => {
      const table = inside.has(id) ? undefined : state.frames.get(id)?.matrix
      return table === undefined ? [] : [{ id, matrix: table }]
    })
  return {
    frames,
    ...(tables.length === 0 ? {} : { tables }),
    connectors: [...state.edges.values()].flatMap((edge) => {
      const ends = framesOf(edge)
      if (ends.length > 0 && ends.every((id) => inside.has(id))) return [edge]
      if (ends.length === 2 || !asked.has(edge.id)) return []
      if (ends.length === 0) return [edge]
      const path = routeEach([edge], placed, state.edges.values())[0]?.path
      return path === undefined || isRefusal(path) ? [] : (loosened(edge, path) ?? [])
    }),
  }
}

/**
 * The same frames, groups, branches and connectors under new IDs. Frames whose parent is not among them stand on the
 * board. With the board that they go to, a chart can still follow a table there.
 */
export function freshIds(
  { frames, connectors, tables = [] }: FrameGroup,
  next: () => string,
  to?: Pick<BoardReader, 'frames'>,
): FrameGroup | Refusal<'invalid'> {
  const invalid = () => refuse('invalid', 'Provide fresh unique IDs for all copied objects')
  const taken = new Set<string>([
    ...frames.flatMap((item) => [item.id, item.group ?? '', ...(item.branches ?? []).map((branch) => branch.id)]),
    ...connectors.map((edge) => edge.id),
  ])
  const fresh = <Id extends string>(prefix: string, shape: Schema.Codec<Id, string>): Id | undefined => {
    const id = ifReads(shape, prefix + next().replace(/[^a-zA-Z0-9]/g, ''))
    if (id === undefined || taken.has(id)) return undefined
    taken.add(id)
    return id
  }
  const ids = new Map<FrameId, FrameId>()
  for (const { id } of frames) {
    const given = fresh('b_', objectId)
    if (given === undefined) return invalid()
    ids.set(id, given)
  }
  const groups = new Map<string, typeof groupId.Type>()
  const copies: Frame[] = []
  for (const item of frames) {
    const id = ids.get(item.id),
      group = item.group === undefined ? undefined : (groups.get(item.group) ?? fresh('g_', groupId))
    if (id === undefined || (item.group !== undefined && group === undefined)) return invalid()
    if (item.group !== undefined && group !== undefined) groups.set(item.group, group)
    const numbers = tables.find((table) => table.id === item.chart?.table)?.matrix
    const copy = {
      ...detached(copiedContent(item, (old) => ids.get(old), numbers, to)),
      id,
      parent: item.parent === null ? null : (ids.get(item.parent) ?? null),
      ...(group === undefined ? {} : { group }),
    }
    if (item.branches === undefined) {
      copies.push(copy)
      continue
    }
    const nodes = new Map<string, string>()
    for (const branch of item.branches) {
      const given = fresh('n_', branchId)
      if (given === undefined) return invalid()
      nodes.set(branch.id, given)
    }
    const renamed = readAs(
      branches,
      item.branches.map((branch) => ({
        ...branch,
        id: nodes.get(branch.id),
        parent: branch.parent === null ? null : nodes.get(branch.parent),
      })),
    )
    if (Result.isFailure(renamed)) return invalid()
    copies.push({ ...copy, branches: renamed.success })
  }
  const edges: Connector[] = []
  for (const edge of connectors) {
    const id = fresh('e_', edgeId),
      copy = relocated(edge, (old) => ids.get(old), { x: 0, y: 0 })
    if (id === undefined || copy === undefined) return invalid()
    edges.push({ ...copy, id })
  }
  return { frames: copies, connectors: edges }
}

/** The change that puts a group on the board with its top left at a point. Its frames come in unlocked. */
export function placed({ frames, connectors }: FrameGroup, x: number, y: number) {
  if (frames.length > mostFrames || connectors.length > mostConnectors)
    return refuse('invalid', `Insert at most ${mostFrames} frames and ${mostConnectors} connectors at a time`)
  const points = [
      ...frames.filter((item) => item.parent === null),
      ...connectors.flatMap(({ from, to }) => [from, to].flatMap((end) => ('id' in end ? [] : [end]))),
    ],
    by = { x: x - Math.min(...points.map((point) => point.x)), y: y - Math.min(...points.map((point) => point.y)) }
  const change = readAs(imported, {
    insert: true,
    frames: frames.map((item) => ({
      ...detached(item),
      locked: false,
      ...(item.parent === null ? { x: item.x + by.x, y: item.y + by.y } : {}),
    })),
    edges: connectors.map((edge) => relocated(edge, (id) => id, by)),
  })
  return Result.isSuccess(change)
    ? change.success
    : refuse('invalid', 'Choose a place on the board that numbers can reach')
}

/** Agents read bends as points on the board, but they are stored from the middle between the two ends. */
const sentConnector = exactly({ ...connector.fields, bends: Schema.optional(bendsInput) })
type Sent = Omit<typeof connector.Encoded, 'via'> & {
  readonly via?: (typeof connector.Encoded)['via']
  readonly bends?: typeof bendsInput.Encoded | undefined
}
function stored(group: BoardReader, { bends, ...rest }: Sent) {
  const edge = readAs(connector, rest)
  if (Result.isFailure(edge)) return refuse('invalid', problemWith(edge.failure))
  return bends === undefined ? edge.success : revised(edge.success, { bends }, (id) => frameInWorld(group, id))
}

const input: Schema.Codec<
  {
    readonly frames: readonly (typeof frame.Encoded)[]
    readonly connectors: readonly Sent[]
    readonly x: number
    readonly y: number
  },
  unknown
> = exactly({
  frames: Schema.Array(frame).annotate({ readOnly: true }).annotate({
    description:
      'Whole frames with new IDs. A parent is another frame here, or null. x and y in it are from its corner',
  }),
  connectors: Schema.Array(sentConnector).annotate({ readOnly: true }).annotate({
    description: 'Lines between these frames or standing alone, with new IDs. Give bends as read_board does, not via',
  }),
  x: Schema.Finite.annotate({ description: 'Where the left edge of the group goes' }),
  y: Schema.Finite.annotate({ description: 'Where the top edge of the group goes' }),
})
export const insertFrames = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'insertFrames',
  role: 'editor',
  says: `Insert up to ${mostFrames} finished frames and their lines at once, nested and connected as they are, such as a copy from another board. x and y give the top left of the group. They come in unlocked. On a board with a theme, those that look as new things usually do get its colours`,
  input,
  stored: imported,
  example: {
    frames: [
      { id: 'b_plan', parent: null, x: 0, y: 0, width: 320, height: 200, label: 'Plan', clip: true, locked: false },
      {
        id: 'b_task',
        parent: 'b_plan',
        x: 24,
        y: 60,
        width: 160,
        height: 80,
        label: 'Task',
        clip: true,
        locked: false,
      },
    ],
    connectors: [],
    x: 400,
    y: 0,
  },
  resolve: (state, { frames, connectors, x, y }) => {
    const items = frames.map((item) => mustBe(frame, item)),
      group = new Board('', items),
      edges: Connector[] = []
    for (const sent of connectors) {
      const edge = stored(group, sent)
      if (isRefusal(edge)) return refuse('invalid', edge.message)
      edges.push(edge)
    }
    const change = placed({ frames: items, connectors: edges }, x, y)
    return isRefusal(change) ? change : dressed(change, state.theme)
  },
})
