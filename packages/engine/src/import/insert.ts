import type { FrameGroup } from '../edits/frames/insert-frames.ts'
import { mostConnectors, mostFrames } from '../edits/undo/restore-flow.ts'
import { type Box, type BoxOf, bendsFrom, boxAt, type Connector, framesOf, type Point } from '../model/connector.ts'
import { type BoardReader, type Frame, scene } from '../model/frame.ts'

/** Frames and connectors made from a file of another program, and what of it is not there or looks different. */
export interface Imported extends FrameGroup {
  readonly leftOut: readonly string[]
}

/** Where something new covers nothing: to the right of all that is there, level with the top. */
export function besideAll(state: BoardReader): { readonly x: number; readonly y: number } {
  const seen = scene(state).flatMap(({ paint }) => (paint === null ? [] : [paint]))
  if (seen.length === 0) return { x: 0, y: 0 }
  return {
    x: Math.ceil(seen.reduce((most, { right }) => Math.max(most, right), -Infinity)) + 80,
    y: Math.floor(seen.reduce((least, { top }) => Math.min(least, top), Infinity)),
  }
}

/** The edits of one change that puts it all on the board with its top left at a point. */
export function inserting({ frames, connectors }: FrameGroup, x: number, y: number) {
  // Every edit takes whole trees, so a frame is always in the same edit as its parent.
  const batches: { readonly frames: Frame[]; readonly connectors: Connector[] }[] = [],
    batchOf = new Map<string, (typeof batches)[number]>()
  const batch = () => {
    const made = { frames: [], connectors: [] }
    batches.push(made)
    return made
  }
  for (const tree of trees(frames)) {
    const last = batches.at(-1),
      own = last !== undefined && last.frames.length + tree.length <= mostFrames ? last : batch()
    own.frames.push(...tree)
    for (const { id } of tree) batchOf.set(id, own)
  }
  const across: Connector[] = [],
    hasRoom = (one: (typeof batches)[number]): boolean => one.connectors.length < mostConnectors
  for (const edge of connectors) {
    const [first, second] = framesOf(edge).map((id) => batchOf.get(id)),
      own = first === undefined ? (batches.findLast(hasRoom) ?? batch()) : first
    if (hasRoom(own) && (second === undefined || second === own)) own.connectors.push(edge)
    else across.push(edge)
  }
  const cornerOf = (group: FrameGroup): Point => {
    const points = [
      ...group.frames.filter((frame) => frame.parent === null),
      ...group.connectors.flatMap(({ from, to }) => [from, to].flatMap((end) => ('id' in end ? [] : [end]))),
    ]
    return {
      x: points.reduce((least, one) => Math.min(least, one.x), Infinity),
      y: points.reduce((least, one) => Math.min(least, one.y), Infinity),
    }
  }
  const corner = cornerOf({ frames, connectors }),
    dx = x - corner.x,
    dy = y - corner.y
  const boxes = new Map<string, Box>()
  for (const { id, parent, x, y, width, height } of frames) {
    const holder = boxes.get(parent ?? '')
    boxes.set(id, { x: x + (holder?.x ?? 0), y: y + (holder?.y ?? 0), width, height })
  }
  return [
    ...batches.map((some) => {
      const own = cornerOf(some)
      return { edit: 'insertFrames' as const, ...some, x: dx + own.x, y: dy + own.y }
    }),
    ...across.map((edge) => ({ edit: 'connectFrames' as const, ...said(edge, (id) => boxes.get(id), dx, dy) })),
  ]
}
/** A connector in points on the board, as `connectFrames` takes it. */
function said({ semantic: _semantic, via, from, to, ...rest }: Connector, boxOf: BoxOf, dx: number, dy: number) {
  const moved = ({ x, y }: Point): Point => ({ x: x + dx, y: y + dy }),
    source = boxAt(from, boxOf),
    target = boxAt(to, boxOf),
    base = source === undefined || target === undefined ? undefined : bendsFrom(source, target)
  return {
    ...rest,
    from: 'id' in from ? from : moved(from),
    to: 'id' in to ? to : moved(to),
    ...(via === undefined || base === undefined
      ? {}
      : { bends: via.map((bend) => moved({ x: bend.x + base.x, y: bend.y + base.y })) }),
  }
}
/** Each frame that stands by itself, with all that is in it. Parents come before what is in them. */
function trees(frames: readonly Frame[]): readonly (readonly Frame[])[] {
  const treeOf = new Map<string, Frame[]>(),
    all: Frame[][] = []
  for (const frame of frames) {
    const known = frame.parent === null ? undefined : treeOf.get(frame.parent),
      tree = known ?? []
    if (known === undefined) all.push(tree)
    tree.push(frame)
    treeOf.set(frame.id, tree)
  }
  return all
}
