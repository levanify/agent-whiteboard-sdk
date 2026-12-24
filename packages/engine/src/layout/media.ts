import { fromBase64 } from '../drawing/charts/base64.ts'
import type { Instruction } from '../drawing/model/drawing.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { ancestry, type BoardReader, origin } from '../model/frame.ts'
import { type Sample, simplify } from '../model/media.ts'
import { objectId } from '../model/spatial-index.ts'

type Segment = Extract<Instruction, { readonly kind: 'path' }> & {
  readonly stroke: { readonly width: number; readonly colour: string }
}
export function segments(samples: readonly Sample[], width: number, colour: string) {
  const paths: Segment[] = []
  let previous: Sample | undefined
  for (const point of simplify(samples)) {
    if (previous !== undefined) {
      const path = 'M' + previous.x + ' ' + previous.y + 'L' + point.x + ' ' + point.y
      paths.push({
        kind: 'path',
        path,
        stroke: { colour, width: width * ((previous.pressure + point.pressure) / 2), cap: 'round' },
      })
    }
    previous = point
  }
  return paths
}
interface Media {
  readonly instructions: readonly Instruction[]
  readonly samples?: readonly Sample[]
  readonly bytes?: Uint8Array
}

export function media(state: BoardReader | undefined, id: string): Media | Refusal {
  const key = objectId.safeParse(id)
  if (state === undefined || !key.success) return missing()
  const chain = ancestry(state, key.data)
  if (isRefusal(chain)) return missing()
  if (chain.some((item) => item.hidden)) return denied()
  const item = chain.at(-1)
  if (item?.artwork === undefined) return missing()
  const { x, y } = origin(chain),
    art = item.artwork
  if (art.kind === 'picture') {
    const frame = { x, y, width: item.width, height: item.height }
    return { bytes: fromBase64(art.data), instructions: [{ kind: 'picture', media: id, frame }] }
  }
  const samples = art.samples.map((p) => ({ x: x + p.x, y: y + p.y, pressure: p.pressure }))
  return { samples, instructions: segments(samples, art.width, art.colour) }
}
const missing = () => refuse('deleted', 'Choose an existing media object')
const denied = () => refuse('not_allowed', 'Choose a visible media object')
