import { expect, test } from 'vitest'
import { type BoardEdit, boards, isRefusal, routeEach, scene } from '../index.ts'

/** Where a line from this side of a frame of 200 by 100 around (100, 50) begins. */
function start(side: string, look: { readonly degrees: number; readonly preset?: string }) {
  const session = boards.create('Turned', {
    context: () => ({
      ids: { next: () => 'c1' },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const done = session.edit([
    { edit: 'addFrame', id: 'b_a', x: 0, y: 0, width: 200, height: 100, label: '', clip: false },
    { edit: 'restyleFrames', ids: ['b_a'], set: look },
    { edit: 'connectFrames', from: { id: 'b_a', side }, to: { x: 900, y: 700 }, label: '' },
  ] as BoardEdit[])
  if (isRefusal(done) || session.reader === undefined) throw new Error('Refused')
  const [routed] = routeEach(session.reader.edges.values(), scene(session.reader))
  if (routed === undefined || isRefusal(routed.path)) throw new Error('No way')
  const { x, y } = routed.path.origin
  return [Math.round(x), Math.round(y)]
}

test('a line touches a frame that is turned, on the side where it leaves', () => {
  expect(start('right', { degrees: 0 })).toEqual([200, 50])
  // On its side it is 100 wide and 200 high.
  expect(start('right', { degrees: 90 })).toEqual([150, 50])
  expect(start('top', { degrees: -90 })).toEqual([100, -50])
  expect(start('left', { degrees: 180 })).toEqual([0, 50])
  // Straight up from the middle, the long side is 50 / cos 30 away.
  expect(start('top', { degrees: 30 })).toEqual([100, -8])
  expect(start('right', { degrees: 90, preset: 'ellipse' })).toEqual([150, 50])
  expect(start('right', { degrees: 45, preset: 'ellipse' })).toEqual([163, 50])
  expect(start('right', { degrees: 45, preset: 'diamond' })).toEqual([147, 50])
})
