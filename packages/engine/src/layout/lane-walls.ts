import type { Frame, FrameId } from '../model/frame.ts'
import { laneHead } from '../model/swimlanes.ts'
import type { Placed } from './obstacles.ts'

/** A frame on the board, and the way of its lane if it is a swimlane. */
export type Seen = Placed & Partial<Pick<Frame, 'lane'>>
/**
 * What connectors go round. Of a swimlane that is only its name, also for the steps in it. It has an ID of its own, as
 * those steps would otherwise be free to cross it.
 */
export const wallOf = (frame: Seen): Placed =>
  frame.lane === undefined ? frame : { ...frame, ...laneHead(frame), id: `${frame.id}/name` as FrameId }
