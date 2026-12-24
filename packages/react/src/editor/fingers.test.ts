import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type Contact, patience, slackOf, watchFingers, watchSwipe } from './fingers.ts'

const at = (
  pointerId: number,
  clientX: number,
  clientY: number,
  timeStamp: number,
  more?: Partial<Contact>,
): Contact => ({
  pointerId,
  pointerType: 'touch',
  isPrimary: pointerId === 1,
  clientX,
  clientY,
  timeStamp,
  ...more,
})
const pen = { pointerType: 'pen', isPrimary: true }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

test('A finger may shake more than a pen, and a pen more than a mouse, before anything moves', () => {
  expect(slackOf('touch')).toBeGreaterThan(slackOf('pen'))
  expect(slackOf('pen')).toBeGreaterThan(slackOf('mouse'))
})

test('Holding a finger still opens the menu, and moving it or a second finger does not', () => {
  const opened = vi.fn(),
    fingers = watchFingers()
  const hold = (id: number, time: number) => {
    const event = at(id, 50, 50, time)
    fingers.down(event, true)
    fingers.whenHeld(event, opened)
  }
  hold(1, 0)
  fingers.move(at(1, 54, 53, 100))
  vi.advanceTimersByTime(patience)
  expect(opened).toHaveBeenCalledTimes(1)
  fingers.up(at(1, 54, 53, 600))
  expect(fingers.takeSecondTap()).toBeUndefined()

  hold(1, 2000)
  fingers.move(at(1, 80, 50, 2050))
  vi.advanceTimersByTime(patience)
  fingers.up(at(1, 80, 50, 2600))

  hold(1, 4000)
  fingers.down(at(2, 200, 50, 4100), true)
  vi.advanceTimersByTime(patience)
  expect(opened).toHaveBeenCalledTimes(1)
  expect(fingers.points()).toHaveLength(2)
})

test('Two quick taps at one place count as a double tap once', () => {
  const fingers = watchFingers()
  const tap = (x: number, time: number) => {
    fingers.down(at(1, x, 50, time), true)
    fingers.up(at(1, x, 50, time + 60))
    return fingers.takeSecondTap()
  }
  expect(tap(50, 0)).toBeUndefined()
  expect(tap(55, 200)).toEqual({ x: 55, y: 50 })
  expect(fingers.takeSecondTap()).toBeUndefined()
  // A third tap starts anew, one far away is another tap, and so is a late one.
  expect(tap(55, 400)).toBeUndefined()
  expect(tap(155, 600)).toBeUndefined()
  expect(tap(155, 2000)).toBeUndefined()
})

test('The hand that holds a pen does nothing, neither before, nor while, nor right after the pen writes', () => {
  const fingers = watchFingers()
  expect(fingers.down(at(1, 300, 600, 0), true)).toBe(1)
  fingers.penDown(at(7, 50, 50, 100, pen))
  expect(fingers.points()).toEqual([])
  expect(fingers.down(at(2, 310, 610, 200), true)).toBe('resting')
  fingers.up(at(7, 90, 50, 300, pen))
  expect(fingers.isDown()).toBe(false)
  expect(fingers.down(at(1, 300, 600, 500), true)).toBe('resting')
  expect(fingers.down(at(1, 300, 600, 1000), true)).toBe(1)
})

test('A finger that swipes left goes on, to the right goes back, and a tap or a mouse does neither', () => {
  const swipe = watchSwipe()
  const go = (x: number, y: number, pointerType = 'touch') => {
    swipe.down(at(1, 200, 300, 0, { pointerType }))
    return swipe.up(at(1, 200 + x, 300 + y, 0, { pointerType }))
  }
  expect(go(-120, 20)).toBe('on')
  expect(go(120, -20)).toBe('back')
  expect(go(5, 3)).toBeUndefined()
  expect(go(60, 200)).toBeUndefined()
  expect(go(-120, 0, 'mouse')).toBeUndefined()
})
