import type { Point } from './chosen.ts'

/** What a pointer event says about itself. */
export interface Contact {
  readonly pointerId: number
  readonly pointerType: string
  readonly isPrimary: boolean
  readonly clientX: number
  readonly clientY: number
  readonly timeStamp: number
}
/** How far a pointer may go before it moves something, in pixels. A finger is less steady than a mouse. */
export const slackOf = (pointerType: string): number => (pointerType === 'touch' ? 10 : pointerType === 'pen' ? 6 : 4)
/** In milliseconds: how long a press is held for the menu, how soon a second tap comes, how long a hand still rests. */
export const patience = 500
const soon = 350,
  resting = 500,
  nearby = 30
const pointOf = ({ clientX, clientY }: Contact): Point => ({ x: clientX, y: clientY })
const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * The fingers and the pen that are on the canvas now. While a pen draws, and shortly after, the hand that holds it rests
 * on the screen as well, so fingers do nothing then.
 */
export function watchFingers() {
  const down = new Map<number, Point>()
  let pen: number | undefined,
    lifted = Number.NEGATIVE_INFINITY,
    press: { readonly id: number; readonly at: Point; readonly time: number; readonly isTap: boolean } | undefined,
    tap: { readonly at: Point; readonly time: number } | undefined,
    second: Point | undefined,
    timer: ReturnType<typeof setTimeout> | undefined
  const forget = () => {
    clearTimeout(timer)
    press = undefined
  }
  return {
    /** Where the fingers are, in the order in which they came down. */
    points: (): readonly Point[] => [...down.values()],
    ids: (): readonly number[] => [...down.keys()],
    /** Says how many fingers are down with this one, or that it is only a resting hand. */
    down: (event: Contact, isTap: boolean): number | 'resting' => {
      second = undefined
      if (pen !== undefined || event.timeStamp - lifted < resting) return 'resting'
      // The first finger down is the only one, whatever happened to the ones before it.
      if (event.isPrimary) down.clear()
      down.set(event.pointerId, pointOf(event))
      forget()
      if (down.size === 1) press = { id: event.pointerId, at: pointOf(event), time: event.timeStamp, isTap }
      else tap = undefined
      return down.size
    },
    /** A pen came down, so the fingers that are there are the hand that holds it. */
    penDown: (event: Contact): void => {
      down.clear()
      forget()
      tap = undefined
      pen = event.pointerId
    },
    /** Calls back if the pointer stays where it is for long enough. */
    whenHeld: (event: Contact, go: () => void): void => {
      press ??= { id: event.pointerId, at: pointOf(event), time: event.timeStamp, isTap: false }
      timer = setTimeout(() => {
        forget()
        go()
      }, patience)
    },
    move: (event: Contact): void => {
      if (down.has(event.pointerId)) down.set(event.pointerId, pointOf(event))
      if (press?.id === event.pointerId && apart(press.at, pointOf(event)) >= slackOf(event.pointerType)) forget()
    },
    up: (event: Contact, isCancelled = false): void => {
      if (pen === event.pointerId) {
        pen = undefined
        lifted = event.timeStamp
      }
      down.delete(event.pointerId)
      if (press?.id !== event.pointerId) return
      const { at, time, isTap } = press
      forget()
      if (!isTap || isCancelled || event.timeStamp - time > soon) return
      if (tap !== undefined && event.timeStamp - tap.time < soon * 1.3 && apart(tap.at, at) < nearby) {
        tap = undefined
        second = at
      } else tap = { at, time: event.timeStamp }
    },
    /** Where the second of two quick taps was, told once. */
    takeSecondTap: (): Point | undefined => {
      const at = second
      second = undefined
      return at
    },
    isDown: (): boolean => down.size > 0 || pen !== undefined,
  }
}

/** Which way a finger that was just lifted has swiped: on to the left, or back to the right. A tap is neither. */
export function watchSwipe() {
  let from: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'> | undefined
  return {
    down: (event: Pick<PointerEvent, 'pointerId' | 'pointerType' | 'clientX' | 'clientY'>) => {
      from = event.pointerType === 'touch' && from === undefined ? event : undefined
    },
    up: (event: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>): 'on' | 'back' | undefined => {
      if (from?.pointerId !== event.pointerId) return undefined
      const x = event.clientX - from.clientX,
        y = event.clientY - from.clientY
      from = undefined
      return Math.abs(x) < 40 || Math.abs(x) < Math.abs(y) ? undefined : x < 0 ? 'on' : 'back'
    },
    cancel: () => {
      from = undefined
    },
  }
}
