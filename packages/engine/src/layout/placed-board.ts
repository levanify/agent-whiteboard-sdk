import type { RawEdit } from '../kernel/define/edit.ts'
import { isRefusal } from '../kernel/define/refusal.ts'
import { paintBounds } from '../model/face.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'
import { isSeated, kanbanOf, laid } from '../model/kanban.ts'
import { spatialIndex } from '../model/spatial-index.ts'
import { laneHead } from '../model/swimlanes.ts'
import type { Region } from '../model/viewport.ts'
import { areaOf, boxOf, holds, meet, moved, wayClear } from './free-place.ts'

export type Placed = ReturnType<typeof scene>[number] & { readonly paint: Region; readonly order: number }

/** One frame clearly lies on another when it is at most this share of its size. */
const onTop = 0.7
export const gap = 40

/** Where the contents of a frame can be seen. Titles, the names of lanes and the corners of a turned frame are outside. */
export const roomOf = ({ paint, ...frame }: Placed): Region => {
  const { left, right, top, bottom } = boxOf(frame),
    head = frame.lane === undefined ? { width: 0, height: 0 } : laneHead(frame)
  return {
    left: Math.max(paint.left, left + (frame.lane === 'across' ? head.width : 0)),
    right: Math.min(paint.right, right),
    top: Math.max(paint.top, top + (frame.lane === 'down' ? head.height : 0)),
    bottom: Math.min(paint.bottom, bottom),
  }
}
/** Whether what is behind a frame can still be seen. */
export const seeThrough = ({ style, artwork, matrix, calendar, chart, card }: Placed): boolean =>
  [artwork, matrix, calendar, chart, card].every((content) => content === undefined) &&
  (style?.fill === 'none' || (style?.opacity ?? 1) < 0.5)

/** Where a frame is drawn without the tags and reactions at its lower edge, which may lie on what is below it. */
function bare(frame: ReturnType<typeof scene>[number], paint: Region): Region {
  if (frame.tags === undefined && frame.reactions === undefined) return paint
  const { tags: _tags, reactions: _reactions, ...rest } = frame,
    own = paintBounds(rest, frame.x, frame.y),
    [left, top] = [Math.max(paint.left, own.left), Math.max(paint.top, own.top)]
  // Its parent can cut off all but its tags.
  return {
    left,
    top,
    right: Math.max(left, Math.min(paint.right, own.right)),
    bottom: Math.max(top, Math.min(paint.bottom, own.bottom)),
  }
}

/** The board with every frame in its place, and the places that fixes have given out so far. */
export class PlacedBoard {
  readonly state: BoardReader
  /** Everything in sight, from the bottom layer to the top. */
  readonly frames: readonly Placed[]
  readonly #all = new Map<FrameId, ReturnType<typeof scene>[number]>()
  readonly #seen = new Map<FrameId, Placed>()
  readonly #given = new Map<FrameId, Region>()
  readonly #within: (region: Region) => readonly Placed[]
  /** With only the frames that reach into a region, if there is one. */
  constructor(state: BoardReader, only?: Region) {
    this.state = state
    for (const [order, frame] of scene(state).entries()) {
      this.#all.set(frame.id, frame)
      if (frame.paint !== null && (only === undefined || meet(only, frame.paint)))
        this.#seen.set(frame.id, { ...frame, paint: bare(frame, frame.paint), order })
    }
    this.frames = [...this.#seen.values()]
    const index = spatialIndex(
      this.frames.map(({ id, paint }) => ({
        id,
        x: paint.left,
        y: paint.top,
        width: paint.right - paint.left,
        height: paint.bottom - paint.top,
      })),
    )
    this.#within = isRefusal(index)
      ? (region) => this.frames.filter(({ paint }) => holds(region, paint))
      : (region) => index.within(region).flatMap(({ id }) => this.#seen.get(id) ?? [])
  }
  get unseen() {
    return [...this.#all.values()].filter((frame) => frame.paint === null)
  }
  frame(id: FrameId) {
    return this.#all.get(id)
  }
  /** A frame that can be seen, all of it or some of it. */
  seen(id: FrameId): Placed | undefined {
    return this.#seen.get(id)
  }
  at(region: Region): readonly Placed[] {
    return this.#within(region)
  }
  /** Its name for a sentence. */
  name({ id, label }: { readonly id: string; readonly label: string }): string {
    const short = label.replace(/\s+/g, ' ').trim()
    return short === '' ? id : `"${short.length > 40 ? `${short.slice(0, 39)}…` : short}" (${id})`
  }
  names(frames: readonly { readonly id: string; readonly label: string }[]): string {
    const some = frames.slice(0, 3).map((frame) => this.name(frame))
    if (frames.length > 3) some.push(`${frames.length - 3} more`)
    return some.length < 2 ? (some[0] ?? '') : `${some.slice(0, -1).join(', ')} and ${some.at(-1)}`
  }
  /** The frames that hold this one, the nearest first. */
  above(frame: { readonly parent: FrameId | null }): readonly FrameId[] {
    const chain: FrameId[] = []
    for (let up = frame.parent; up !== null; up = this.#all.get(up)?.parent ?? null) chain.push(up)
    return chain
  }
  isFamily(a: Placed, b: Placed): boolean {
    return this.above(a).includes(b.id) || this.above(b).includes(a.id)
  }
  mayChange(frame: { readonly locked: boolean; readonly parent: FrameId | null }): boolean {
    return !frame.locked && this.above(frame).every((id) => this.#all.get(id)?.locked === false)
  }
  /** Whether it can go to another place. A kanban gives what is in it a place, and moves as a whole. */
  mayMove(frame: Placed): boolean {
    return this.mayChange(frame) && !isSeated(this.state, frame)
  }
  readonly #tidied = new Set<FrameId>()
  /** The edit that puts the kanban around a frame in order again, once for each kanban. */
  tidy(frame: Pick<Placed, 'id' | 'parent' | 'locked'>): RawEdit | undefined {
    const kanban = isSeated(this.state, frame) ? kanbanOf(this.state, frame.id) : undefined,
      id = (kanban?.board ?? kanban?.columns[0]?.frame)?.id
    if (id === undefined || this.#tidied.has(id) || !this.mayChange(frame)) return undefined
    const next = kanban === undefined ? [] : laid(kanban),
      moves = next.some((one) => {
        const now = this.state.frames.get(one.id)
        return (['x', 'y', 'width', 'height'] as const).some((side) => now?.[side] !== one[side])
      })
    if (!moves || next.some(({ locked }) => locked)) return undefined
    this.#tidied.add(id)
    return { edit: 'tidyKanban', id }
  }
  /** Whether a frame lies on another as a box on a background does, with or without being its child. */
  liesOn(small: Placed, large: Placed): boolean {
    return (
      small.order > large.order &&
      holds(roomOf(large), small.paint) &&
      areaOf(small.paint) <= onTop * areaOf(large.paint)
    )
  }
  /** Whether other frames lie on this one. */
  carries(frame: Placed): boolean {
    return this.state.children.has(frame.id) || this.at(frame.paint).some((other) => this.liesOn(other, frame))
  }
  isInk(frame: Placed): boolean {
    return frame.artwork?.kind === 'ink'
  }

  /** The smallest frame this one lies on. A fix keeps it there. */
  home(frame: Placed): Placed | undefined {
    if (frame.parent !== null) return this.#seen.get(frame.parent)
    let home: Placed | undefined
    for (const other of this.at(frame.paint))
      if (this.liesOn(frame, other) && (home === undefined || areaOf(other.paint) < areaOf(home.paint))) home = other
    return home
  }
  /** What stands in this place, after the fixes given so far. */
  inTheWay(frame: Placed, place: Region, home: Region | undefined): readonly Region[] {
    const met: Region[] = []
    for (const other of this.at(place)) {
      if (other.id === frame.id || this.#given.has(other.id) || this.isInk(other) || this.isFamily(frame, other))
        continue
      if (home !== undefined && holds(other.paint, home)) continue
      met.push(other.paint)
    }
    for (const [id, box] of this.#given)
      if (
        id !== frame.id &&
        box.left < place.right &&
        box.right > place.left &&
        box.top < place.bottom &&
        box.bottom > place.top
      )
        met.push(box)
    return met
  }
  /** The edit that moves a frame to the nearest free place. Two fixes never use the same place. */
  moveClear(frame: Placed): RawEdit | undefined {
    const known = this.#given.get(frame.id)
    if (known !== undefined) return this.#moveBy(frame, known.left - frame.paint.left, known.top - frame.paint.top)
    if (!this.mayMove(frame)) return undefined
    const under = this.home(frame),
      home = under && roomOf(under),
      // What only lies on a full frame, and is not in it, can also stand beside it.
      way =
        wayClear(frame.paint, (at) => this.inTheWay(frame, at, home), gap, home) ??
        (home === undefined || frame.parent !== null
          ? undefined
          : wayClear(frame.paint, (at) => this.inTheWay(frame, at, undefined), gap))
    if (way === undefined) return undefined
    this.give(frame, moved(frame.paint, way.x, way.y))
    return this.#moveBy(frame, way.x, way.y)
  }
  give(frame: Placed, place: Region): void {
    this.#given.set(frame.id, place)
  }
  /** Whether a fix moves this frame or gives it another size. */
  isGiven(id: FrameId): boolean {
    return this.#given.has(id)
  }
  #moveBy({ id, x, y }: Placed, right: number, down: number): RawEdit {
    return { edit: 'moveFrame', id, x: x + right, y: y + down }
  }
}
