import type { Camera, PersonHere } from '@agent-whiteboard/engine'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type Say, Together } from './together.ts'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('requestAnimationFrame', (go: () => void) => Number(setTimeout(go, 16)))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const start: Camera = { x: 0, y: 0, zoom: 1, width: 800, height: 600 }
const ann = (camera: Camera, connection = 'c_ann'): PersonHere => ({
  id: 'u_ann',
  name: 'Ann',
  via: 'web',
  connection,
  here: { camera },
})
/** An editor that shows whatever place it is moved to, as the canvas does. */
function open() {
  const said: [string, unknown][] = []
  const say: Say = async (_method, path, body) => {
    said.push([path, body])
    return undefined
  }
  const together = new Together(say)
  const seen: Camera[] = []
  together.leads((camera) => {
    seen.push(camera)
    together.look(camera)
  })
  together.look(start)
  together.hear({ kind: 'joined', connection: 'c_me' })
  return { together, said, seen }
}
const pass = (milliseconds: number) => vi.advanceTimersByTimeAsync(milliseconds)

test('following glides to the other view and keeps up, until this person moves', async () => {
  const { together, seen } = open()
  together.hear({ kind: 'people', people: [ann({ ...start, x: 1000 })] })
  together.follow('c_ann')
  await pass(1500)
  expect(seen.length).toBeGreaterThan(10)
  expect(seen[0]?.x).toBeLessThan(500)
  expect(together.camera).toEqual({ ...start, x: 1000 })
  together.hear({ kind: 'moved', moved: [{ connection: 'c_ann', here: { camera: { ...start, x: 2000, zoom: 2 } } }] })
  await pass(1500)
  expect(together.camera).toEqual({ ...start, x: 2000, zoom: 2 })
  expect(together.view().following?.name).toBe('Ann')

  together.look({ ...start, x: 1990, zoom: 2 })
  expect(together.view().following).toBeUndefined()
  together.hear({ kind: 'moved', moved: [{ connection: 'c_ann', here: { camera: start } }] })
  await pass(500)
  expect(together.camera?.x).toBe(1990)
})

test('being asked to look moves nobody who does not want it', async () => {
  const { together, seen } = open()
  together.hear({ kind: 'people', people: [ann({ ...start, x: 1000 })] })
  together.hear({ kind: 'gathered', connection: 'c_ann', name: 'Ann' })
  expect(together.view().asked?.name).toBe('Ann')
  together.notNow()
  await pass(500)
  expect(together.view().asked).toBeUndefined()
  expect(seen).toEqual([])
  together.hear({ kind: 'gathered', connection: 'c_ann', name: 'Ann' })
  together.hear({ kind: 'people', people: [] })
  expect(together.view().asked).toBeUndefined()
})

test('a fast mouse becomes a few messages with the newest place', async () => {
  const { together, said } = open()
  await pass(100)
  said.length = 0
  together.toggleLaser()
  for (let x = 0; x < 60; x++) {
    together.point({ x, y: 0 })
    await pass(5)
  }
  await pass(100)
  expect(said.length).toBeLessThan(8)
  expect(said.at(-1)).toMatchObject(['here', { connection: 'c_me', here: { pointer: { x: 59, y: 0 } } }])
  const points = said.flatMap(([, body]) => (body as { here: { laser: { x: number }[] } }).here.laser.map(({ x }) => x))
  expect(points).toEqual(Array.from({ length: 60 }, (_, x) => x))
  expect(together.view().lit).toBe(true)
  await pass(1500)
  expect(together.view().lit).toBe(false)
})

test('after a break in the line everything is told again under the new name', async () => {
  const { together, said } = open()
  together.choose(['b_1'])
  await pass(200)
  said.length = 0
  together.hear({ kind: 'joined', connection: 'c_again' })
  await pass(200)
  expect(said).toEqual([['here', { connection: 'c_again', here: { camera: start, chosen: ['b_1'] } }]])
})

test('without a connection nobody is shown, and whoever is followed is followed again after it', async () => {
  const { together } = open()
  const people = [ann({ ...start, x: 1000 })]
  together.hear({ kind: 'people', people })
  together.follow('c_ann')
  together.hear({ kind: 'gathered', connection: 'c_ann', name: 'Ann' })
  await pass(1500)
  together.alone()
  expect(together.view()).toMatchObject({ peers: [], following: undefined, asked: undefined })
  together.hear({ kind: 'people', people })
  expect(together.view().following?.name).toBe('Ann')
})

test('a ballot shows at once, and of quick changes the last one counts', async () => {
  const answers: ((wrong?: string) => void)[] = [],
    sent: unknown[] = []
  const together = new Together((_method, _path, body) => {
    sent.push(body)
    return new Promise((done) => answers.push(done))
  })
  const vote = { state: 'open', id: 'v_1', byName: 'Ann', frames: ['b_1'], each: 3, voted: 0, mine: [] } as const
  together.hear({ kind: 'meeting', meeting: { timer: null, vote, round: null } })
  const mine = () => {
    const { vote } = together.view().meeting
    return vote?.state === 'open' ? vote.mine : undefined
  }
  const done = together.cast('v_1', ['b_1'])
  void together.cast('v_1', ['b_1', 'b_1'])
  void together.cast('v_1', ['b_1', 'b_1', 'b_1'])
  expect(mine()).toHaveLength(3)
  answers[0]?.()
  await pass(0)
  answers[1]?.('This vote is closed')
  expect(await done).toBe('This vote is closed')
  expect(sent).toHaveLength(2)
  expect(sent.at(-1)).toMatchObject({ votes: ['b_1', 'b_1', 'b_1'] })
  expect(mine()).toEqual([])
})
