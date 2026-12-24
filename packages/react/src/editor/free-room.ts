import { boards, drawnExtent, isRefusal, routes, scene } from '@agent-whiteboard/engine'
import type { Box, Point } from './chosen.ts'
import type { Command } from './frame-properties.tsx'
import { freePlace } from './steps.ts'

type Placed = Extract<Command, { edit: 'importFlow' | 'importDiagram' | 'insertDiagram' | 'insertLink' }>
/**
 * The same step with its middle at a point, or beside what is there already, and the box that it fills. How large it
 * gets shows on a board that nobody sees. A step that is refused there comes back as it is, so that the real board
 * says why.
 */
export function inFreeRoom(
  step: Placed,
  middle: Point,
  taken: Parameters<typeof freePlace>[1],
): { readonly step: Placed; readonly box: Box | undefined } {
  let id = 0
  const trial = boards.create('', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_trial',
      now: new Date().toISOString(),
      upload: () => undefined,
    }),
  })
  const done = trial.edit([{ ...step, x: 0, y: 0 }]),
    lines = routes(trial.reader),
    size = drawnExtent(scene(trial.reader), isRefusal(lines) ? [] : lines)
  if (isRefusal(done) || size === undefined) return { step, box: undefined }
  const { width, height } = size,
    corner = { x: Math.round(middle.x - width / 2), y: Math.round(middle.y - height / 2) },
    at = freePlace({ ...corner, width, height }, taken)
  return {
    step: { ...step, x: Math.round(at.x - size.x), y: Math.round(at.y - size.y) },
    box: { ...at, width, height },
  }
}
