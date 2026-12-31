import { Result } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import { type Connector, edgeId } from './connector.ts'
import { distance } from './distance.ts'
import type { FrameId } from './frame.ts'
import { objectId } from './spatial-index.ts'

/** Where a discussion is: on a frame, on a line or on an empty place of the board. */
export type CommentSpot =
  | { readonly on: 'frame'; readonly id: FrameId; readonly x: number; readonly y: number }
  | { readonly on: 'line'; readonly id: Connector['id']; readonly along: number }
  | { readonly on: 'board'; readonly x: number; readonly y: number }

const share = /^(?:0(?:\.[0-9]+)?|1(?:\.0+)?)$/,
  number = /^-?[0-9]{1,14}(?:\.[0-9]{1,6})?$/
/** Reads b_1, b_1/0.25/0.5, e_1, e_1/0.4 and board/120/-40.5. */
export function commentSpot(at: string): CommentSpot | undefined {
  const [key, first, second, rest] = at.split('/')
  if (rest !== undefined) return undefined
  if (key === 'board') {
    if (first === undefined || second === undefined || !number.test(first) || !number.test(second)) return undefined
    const [x, y] = [readAs(distance, Number(first)), readAs(distance, Number(second))]
    return Result.isSuccess(x) && Result.isSuccess(y) ? { on: 'board', x: x.success, y: y.success } : undefined
  }
  const line = readAs(edgeId, key)
  if (Result.isSuccess(line)) {
    if (second !== undefined || (first !== undefined && !share.test(first))) return undefined
    return { on: 'line', id: line.success, along: first === undefined ? 0.5 : Number(first) }
  }
  const frame = readAs(objectId, key)
  if (Result.isFailure(frame)) return undefined
  if (first === undefined) return { on: 'frame', id: frame.success, x: 0.5, y: 0.5 }
  if (second === undefined || !share.test(first) || !share.test(second)) return undefined
  return { on: 'frame', id: frame.success, x: Number(first), y: Number(second) }
}
/** The frame or the line that a discussion is on. Undefined on the board itself. */
export function commentedOn({ at }: { readonly at: string }): string | undefined {
  const spot = commentSpot(at)
  return spot === undefined || spot.on === 'board' ? undefined : spot.id
}
