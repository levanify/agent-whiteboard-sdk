import { type Connector, commentSpot, isRefusal, placeOn, routeEach } from '@agent-whiteboard/engine'
import { phrase } from '../language/phrase.ts'
import type { Point } from './chosen.ts'
import type { WorldFrame } from './frame-properties.tsx'
import type { Telling } from './telling.ts'

const rounded = (n: number): number => Math.round(n * 100) / 100
export const boardPlace = ({ x, y }: Point): string => `board/${rounded(x)}/${rounded(y)}`
/** The place of a comment where somebody pointed: on the line that is chosen, or else on the board. */
export function placeAt(
  point: Point,
  line: string | undefined,
  edges: readonly Connector[],
  frames: readonly WorldFrame[],
): string {
  const path = routeEach(
    edges.filter(({ id }) => id === line),
    frames,
  )[0]?.path
  if (line === undefined || path === undefined || isRefusal(path)) return boardPlace(point)
  return `${line}/${Math.round(placeOn(path, point).share * 1000) / 1000}`
}
export function placeName(at: string, tell: Telling, edges: readonly Connector[]): string {
  const spot = commentSpot(at)
  if (spot === undefined || spot.on === 'board') return phrase('the board')
  if (spot.on === 'frame') return tell.called(spot.id)
  const edge = edges.find(({ id }) => id === spot.id)
  return edge === undefined ? phrase('something deleted') : tell.wayOf(edge)
}
