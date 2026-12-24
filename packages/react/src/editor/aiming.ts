import type { MouseEvent } from 'react'
import type { Box } from './chosen.ts'
import type { Controls } from './frame-properties.tsx'
import { inFreeRoom } from './free-room.ts'
import type { Size } from './sight.ts'

/** Something that is ready to go on the board and has a size already. Only its place is missing. */
export interface Ready {
  readonly name: string
  readonly size: Size
  /** Puts its top left corner here, and says whether the board took it. */
  readonly put: (corner: { readonly x: number; readonly y: number }) => boolean
  /** Puts it in the middle of the screen, or beside what is there. */
  readonly middle: () => boolean
}
export type Aim = (ready: Ready) => void

/** Whether a button was pressed with a pointer. Keys have no place on the board, so what they add goes to the middle. */
export const byPointer = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail > 0

interface Room {
  readonly center: { readonly x: number; readonly y: number }
  readonly frames: Parameters<typeof inFreeRoom>[2]
  readonly send: Controls['send']
  /** Moves the board so that a box is in the middle. */
  readonly look: (box: Box) => void
}
/** A step whose size shows only on trial, such as a diagram. One that the board refuses goes there, so that it says why. */
export function readied(
  name: string,
  says: string,
  step: Parameters<typeof inFreeRoom>[0],
  { center, frames, send, look }: Room,
): Ready | undefined {
  const { step: placed, box } = inFreeRoom(step, center, frames)
  if (box === undefined) return undefined
  return {
    name,
    size: { width: box.width, height: box.height },
    put: ({ x, y }) => send([{ ...placed, x: placed.x + x - box.x, y: placed.y + y - box.y }], says),
    middle: () => {
      if (!send([placed], says)) return false
      look(box)
      return true
    },
  }
}
