import { type BoardReader, boxOf, checkBoard, type Frame, framesOf, scene } from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { refused } from '../data/refusals.ts'
import type { Jobs } from '../rules/looks.ts'
import { Fonts } from './fonts.ts'

const findingsAtOnce = 100

/** The frames and connectors that somebody asked about. Nothing if they asked about the whole board. */
function askedOf(reader: BoardReader, { region, ids }: Jobs['check']): ReadonlySet<string> | undefined {
  if (region === undefined && ids === undefined) return undefined
  const asked = new Set<string>([
    ...(ids ?? []),
    ...scene(reader).flatMap((frame) => {
      const box = boxOf(frame)
      return region !== undefined &&
        box.left < region.x + region.width &&
        box.right > region.x &&
        box.top < region.y + region.height &&
        box.bottom > region.y
        ? [frame.id]
        : []
    }),
  ])
  // Two arrows that lie on each other are a matter of the frames at their ends.
  for (const edge of reader.edges.values()) if (framesOf(edge).some((id) => asked.has(id))) asked.add(edge.id)
  return asked
}

export const findingsOf = Effect.fnUntraced(function* (reader: BoardReader, job: Jobs['check']) {
  const missing = job.ids?.find((id) => !reader.frames.has(id as Frame['id']))
  if (missing !== undefined) return yield* refused('not_there', `There is no frame ${missing} on this board`)
  const all = checkBoard(reader, yield* (yield* Fonts).all),
    asked = askedOf(reader, job),
    found = asked === undefined ? all : all.filter((one) => one.ids.some((id) => asked.has(id)))
  return { findings: found.slice(0, findingsAtOnce), count: found.length }
})
