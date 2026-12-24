import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { herald } from './herald.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
/** As much of an element as a line needs to come and go. */
function place() {
  const lines: { textContent: string }[] = [],
    createElement = () => {
      const line = { textContent: '', remove: () => void lines.splice(lines.indexOf(line), 1) }
      return line
    }
  const node = { ownerDocument: { createElement }, append: (line: { textContent: string }) => void lines.push(line) }
  return { node: node as unknown as HTMLElement, said: () => lines.map((line) => line.textContent) }
}

test('the same words twice are two lines, and lines do not stay', () => {
  const { say, region } = herald(),
    { node, said } = place()
  region(node)
  say('Time is up')
  say('Time is up')
  expect(said()).toEqual(['Time is up', 'Time is up'])
  vi.advanceTimersByTime(10_000)
  expect(said()).toEqual([])
})
test('of many small steps only the last is said', () => {
  const { say, region } = herald(),
    { node, said } = place()
  region(node)
  for (const at of [1, 2, 3]) {
    say(`Moved to ${at}`, 'done')
    vi.advanceTimersByTime(200)
  }
  expect(said()).toEqual([])
  vi.advanceTimersByTime(600)
  expect(said()).toEqual(['Moved to 3'])
})
test('while something covers the board, what is on top says it', () => {
  const { say, region } = herald(),
    board = place(),
    slides = place()
  region(board.node)
  const close = region(slides.node)
  say('Slide 2 of 3')
  close?.()
  say('Undone')
  expect([slides.said(), board.said()]).toEqual([['Slide 2 of 3'], ['Undone']])
})
