import { Result } from 'effect'
import { expect, test } from 'vitest'
import { readAs } from '../define/read-as.ts'
import { coloursOf, type Here, Here as HereShape, joined, movedOn, type PersonHere, viewOf } from './presence.ts'

const camera = { x: 100, y: 50, zoom: 2, width: 800, height: 600 }
const mine = { x: 0, y: 0, zoom: 1, width: 400, height: 600 }
const window = (connection: string, here: Here, via: PersonHere['via'] = 'web'): PersonHere => ({
  id: `u_${connection}`,
  name: connection,
  via,
  connection,
  here,
})

test('a smaller window shows all that the followed one shows', () => {
  expect(viewOf('a', [window('a', { camera })], mine)).toEqual({ x: 100, y: 50, zoom: 1, width: 400, height: 600 })
})

test('following somebody who follows leads to the one in front, and a circle leads nowhere', () => {
  const front = window('front', { camera }),
    second = window('second', { camera: mine, follows: 'front' })
  expect(viewOf('second', [front, second], mine)).toMatchObject({ x: 100, y: 50 })
  const one = window('one', { camera, follows: 'two' }),
    two = window('two', { camera, follows: 'one' })
  expect(viewOf('one', [one, two], mine)).toBeUndefined()
  expect(viewOf('gone', [front], mine)).toBeUndefined()
})

test('an agent has no window, so following it keeps the zoom and moves to where it works', () => {
  const agent = window('agent', { pointer: { x: 7, y: 8 } }, 'agent')
  expect(viewOf('agent', [agent], mine)).toEqual({ ...mine, x: 7, y: 8 })
})

test('laser points are passed on and not kept, and no message grows without end', () => {
  const points = Array.from({ length: 60 }, (_, x) => ({ x, y: 0 }))
  expect(movedOn({ chosen: ['b_1'] }, { pointer: null, laser: points })).toEqual({ chosen: ['b_1'], pointer: null })
  const both = joined({ laser: points, chosen: ['b_1'] }, { laser: points, pointer: { x: 1, y: 1 } })
  expect(both).toMatchObject({ chosen: ['b_1'], pointer: { x: 1, y: 1 } })
  expect(Result.isSuccess(readAs(HereShape, both))).toBe(true)
})

test('each person on a board has a colour of their own, and newcomers change nobody', () => {
  const ids = Array.from({ length: 30 }, (_, at) => `u_${at}`)
  for (let from = 0; from < 20; from++) {
    const some = ids.slice(from, from + 10),
      all = coloursOf(some)
    expect(new Set(all.values()).size).toBe(10)
    expect([...coloursOf(some.slice(0, 4))]).toEqual([...all].slice(0, 4))
    // Two windows of one person are one person.
    expect(coloursOf([...some, ...some])).toEqual(all)
  }
  expect(coloursOf(ids).size).toBe(30)
})
