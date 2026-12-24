import { z } from 'zod'
import type { SessionEvent } from '../kernel/changes/local-session.ts'
import { record } from '../kernel/define/ids.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { LiveEvent } from '../kernel/messages/live.ts'
import { insideFace } from '../model/face.ts'
import { ancestry, type BoardReader, scene } from '../model/frame.ts'
import { type SpatialIndex, spatialIndex } from '../model/spatial-index.ts'
import { type PixelPoint, type Viewport, viewport, type WorldPoint } from '../model/viewport.ts'

interface BoardSession {
  readonly reader: BoardReader | undefined
  readonly revision: number
  readonly editAt: (
    revision: number,
    edits: readonly { readonly edit: 'moveFrame'; readonly id: string; readonly x: number; readonly y: number }[],
  ) => SessionEvent | Refusal
}
const presence = record({
  center: record({ x: z.number(), y: z.number() }),
  zoom: z.number().positive(),
  pointer: record({ space: z.literal('world'), x: z.number(), y: z.number() }),
})
type Sample = { readonly at: number; readonly point: WorldPoint }
interface Peer {
  readonly camera: Viewport
  readonly samples: readonly Sample[]
}
interface Pointer extends PixelPoint {
  readonly connection: string
}
interface Here {
  readonly kind: 'here'
  readonly place: string
}
const closed = () => refuse('deleted', 'Start a new gesture in an open board')

function drag(session: BoardSession, camera: Viewport, at: PixelPoint, id: string, x: number, y: number) {
  const revision = session.revision
  let active = true
  const preview = (to: PixelPoint): WorldPoint | Refusal => {
    if (!active || session.reader === undefined) return closed()
    const point = camera.unproject(to)
    if (isRefusal(point)) return point
    const zoom = camera.camera.zoom
    return { space: 'world', x: x + (to.x - at.x) / zoom, y: y + (to.y - at.y) / zoom }
  }
  return {
    id,
    preview,
    cancel: () => {
      active = false
    },
    release: (to: PixelPoint) => {
      const result = preview(to)
      active = false
      if (isRefusal(result)) return result
      if (result.x === x && result.y === y) return undefined
      return session.editAt(revision, [{ edit: 'moveFrame', id, x: result.x, y: result.y }])
    },
  }
}

export function interact(session: BoardSession, initial: Viewport, local: string) {
  let camera = initial
  let previous: Viewport | undefined
  let leader: string | undefined
  let peers = new Map<string, Peer>()
  let cache:
    | { readonly revision: number; readonly index: SpatialIndex; readonly frames: ReturnType<typeof scene> }
    | undefined

  function geometry() {
    if (session.reader === undefined) return closed()
    if (cache?.revision === session.revision) return cache
    const frames = scene(session.reader)
    const index = spatialIndex(
      frames.flatMap(({ id, paint }) =>
        paint === null
          ? []
          : [{ id, x: paint.left, y: paint.top, width: paint.right - paint.left, height: paint.bottom - paint.top }],
      ),
    )
    if (isRefusal(index)) return index
    cache = { revision: session.revision, frames, index }
    return cache
  }
  function navigate(result: Viewport | Refusal) {
    if (session.reader === undefined) return closed()
    if (isRefusal(result)) return result
    leader = undefined
    camera = result
    return camera
  }
  return {
    get camera() {
      return camera
    },
    pan: (delta: PixelPoint) => navigate(camera.pan(delta)),
    zoomAt: (at: PixelPoint, zoom: number) => navigate(camera.zoomAt(at, zoom)),
    drag: (at: PixelPoint) => {
      const world = camera.unproject(at)
      if (isRefusal(world)) return world
      const data = geometry()
      if (isRefusal(data)) return data
      const visible = new Set(data.index.visible(camera).map((item) => item.id))
      const hit = data.frames.findLast(
        (item) =>
          visible.has(item.id) &&
          item.paint !== null &&
          world.x >= item.paint.left &&
          world.y >= item.paint.top &&
          world.x <= item.paint.right &&
          world.y <= item.paint.bottom &&
          insideFace(item, world),
      )
      if (hit === undefined) return refuse('deleted', 'Choose a visible frame')
      if (session.reader === undefined) return closed()
      const chain = ancestry(session.reader, hit.id)
      if (isRefusal(chain)) return chain
      if (chain.some((item) => item.locked)) return refuse('locked', 'Unlock the frame and its parents before dragging')
      return drag(session, camera, at, hit.id, hit.x, hit.y)
    },
    focus: (id: string, consent: boolean) => {
      if (consent !== true) return refuse('not_allowed', 'Accept the focus request first')
      const data = geometry()
      if (isRefusal(data)) return data
      const frame = data.frames.find((item) => item.id === id)
      if (frame === undefined) return refuse('deleted', 'Choose an existing frame')
      const { width, height } = camera.camera
      const center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
      const next = viewport({ center, width, height, zoom: Math.min(width / frame.width, height / frame.height) })
      if (!isRefusal(next)) previous ??= camera
      return navigate(next)
    },
    returnToView: () => {
      const target = previous ?? camera
      previous = undefined
      return navigate(target)
    },
    here: (at: PixelPoint): Here | Refusal => {
      if (session.reader === undefined) return closed()
      const pointer = camera.unproject(at)
      if (isRefusal(pointer)) return pointer
      const { center, zoom } = camera.camera
      return { kind: 'here', place: JSON.stringify({ center, zoom, pointer }) }
    },
    receive: (message: LiveEvent, at: number) => {
      if (session.reader === undefined) return closed()
      if (!Number.isSafeInteger(at) || at < 0) return refuse('invalid', 'Supply elapsed milliseconds')
      const parsed = LiveEvent.safeParse(message)
      if (!parsed.success || parsed.data.kind !== 'people') return refuse('invalid', 'Supply a core people update')
      const next = new Map<string, Peer>()
      const { width, height } = camera.camera
      for (const person of parsed.data.people) {
        if (person.connection === local || person.place === undefined || person.place.length > 20_000) continue
        let result: ReturnType<typeof presence.safeParse>
        try {
          result = presence.safeParse(JSON.parse(person.place))
        } catch (error) {
          if (error instanceof SyntaxError) continue
          throw error
        }
        if (!result.success) continue
        const { center, zoom, pointer } = result.data
        const view = viewport({ center, zoom, width, height })
        if (isRefusal(view)) continue
        const samples = peers.get(person.connection)?.samples.slice(-63) ?? []
        next.set(person.connection, { camera: view, samples: [...samples, { at, point: pointer }] })
      }
      peers = next
      if (leader !== undefined) {
        const followed = peers.get(leader)
        if (followed === undefined) leader = undefined
        else camera = followed.camera
      }
      return camera
    },
    pointers: (now: number, lifetime = 1000): readonly Pointer[] => {
      const points: Pointer[] = []
      if (session.reader === undefined || !Number.isSafeInteger(now) || !Number.isSafeInteger(lifetime)) return points
      for (const [connection, peer] of peers) {
        for (const sample of peer.samples) {
          if (now < sample.at || now - sample.at >= lifetime) continue
          const point = camera.project(sample.point)
          if (!isRefusal(point)) points.push({ ...point, connection })
        }
      }
      return points
    },
    follow: (connection: string) => {
      if (session.reader === undefined) return closed()
      const peer = peers.get(connection)
      if (peer === undefined) return refuse('deleted', 'Choose a connected participant')
      leader = connection
      camera = peer.camera
      return camera
    },
    stopFollowing: () => {
      leader = undefined
    },
  }
}
