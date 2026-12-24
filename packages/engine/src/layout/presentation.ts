import { z } from 'zod'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'
import { objectId } from '../model/spatial-index.ts'
import { viewport } from '../model/viewport.ts'

interface Control {
  readonly advance: () => true | Refusal
  readonly notes: (text: string) => true | Refusal
  readonly privateNotes: () => string | Refusal
  readonly handoff: () => Control | Refusal
  readonly end: () => true | Refusal
}
interface Screen {
  readonly width: number
  readonly height: number
}

export function present(
  session: { readonly reader: BoardReader | undefined },
  frames: readonly string[],
  screen: Screen,
  staged: boolean,
) {
  const keys = z.array(objectId).min(1).safeParse(frames)
  const size = z.strictObject({ width: z.number().positive(), height: z.number().positive() }).safeParse(screen)
  if (
    !keys.success ||
    !size.success ||
    typeof staged !== 'boolean' ||
    new Set(keys.data).size !== keys.data.length ||
    keys.data.some((id) => session.reader?.frames.get(id)?.parent !== null)
  )
    return refuse('invalid', 'Choose distinct root frames and a positive screen size')
  const order = keys.data
  const { width, height } = size.data
  let index = 0,
    stage = 0,
    generation = 0,
    ended = false
  const closed = () => refuse('deleted', 'Open a presentation with visible frames')
  const denied = () => refuse('not_allowed', 'Use the current presenter controls')
  function audience() {
    const board = session.reader
    if (ended || board === undefined) return closed()
    const at = order.findIndex(
      (id, i) => i >= index && board.frames.get(id)?.parent === null && !board.frames.get(id)?.hidden,
    )
    const id = order[at]
    if (id === undefined) return closed()
    const frame = board.frames.get(id)
    if (frame === undefined) return closed()
    const center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
    const camera = viewport({ center, width, height, zoom: Math.min(width / frame.width, height / frame.height) })
    if (isRefusal(camera)) return camera
    const visible = new Set<FrameId>([id])
    const items: FrameId[] = []
    for (const item of scene(board)) {
      if (item.parent === null || !visible.has(item.parent) || item.hidden) continue
      items.push(item.id)
      visible.add(item.id)
    }
    const count = staged ? (at === index ? stage : 0) : items.length
    return { frame: id, camera: camera.camera, items: items.slice(0, count), more: count < items.length, at }
  }
  function controller(): Control {
    const active = ++generation
    let notes = ''
    const current = () => !ended && active === generation && session.reader !== undefined
    const control: Control = {
      advance: () => {
        if (!current()) return denied()
        const shown = audience()
        if (isRefusal(shown)) return shown
        if (shown.more) {
          index = shown.at
          stage = shown.items.length + 1
          return true
        }
        const next = order.findIndex(
          (id, i) =>
            i > shown.at && session.reader?.frames.get(id)?.parent === null && !session.reader.frames.get(id)?.hidden,
        )
        if (next < 0) return refuse('invalid', 'Already at the last frame')
        index = next
        stage = 0
        return true
      },
      notes: (text) => {
        if (!current()) return denied()
        if (typeof text !== 'string') return refuse('invalid', 'Supply plain text')
        notes = text
        return true
      },
      privateNotes: () => (current() ? notes : denied()),
      handoff: () => {
        if (!current()) return denied()
        notes = ''
        return controller()
      },
      end: () => {
        if (!current()) return denied()
        ended = true
        notes = ''
        return true
      },
    }
    return Object.freeze(control)
  }
  const first = audience()
  if (isRefusal(first)) return first
  index = first.at
  return Object.freeze({ control: controller(), audience })
}
