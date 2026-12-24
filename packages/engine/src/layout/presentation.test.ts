import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, present, scene, timer, viewport, vote } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let id = 0
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
function setup() {
  const session = boards.create('Brief', host())
  const frame = {
    edit: 'addFrame',
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    label: 'Scene',
    clip: true,
  } satisfies BoardEdit
  value(
    session.edit([
      frame,
      { ...frame, x: 400 },
      { ...frame, width: 40 },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_1' },
    ]),
  )
  return session
}
const screen = { width: 800, height: 600 }
const hide = { edit: 'hideFrame', id: 'b_1', hidden: true } satisfies BoardEdit

test('hides a frame and subtree only for presentation through undo and redo', () => {
  expect(board.listed('hideFrame')?.role).toBe('editor')
  const session = setup()
  const before = session.save()
  value(session.edit([hide]))
  expect(scene(session.reader)).toHaveLength(3)
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  const reopened = value(boards.open(value(session.save()), host()))
  const show = value(present(reopened, ['b_1', 'b_2'], screen, true))
  expect(show.audience()).toMatchObject({ frame: 'b_2', items: [] })
  expect(scene(reopened.reader)).toHaveLength(3)
})

test('follows selected frame order and reveals children without moving the editor', () => {
  expect(present).toBeTypeOf('function')
  const session = setup()
  const camera = value(viewport({ ...screen, center: { x: -100, y: 20 }, zoom: 2 }))
  const before = session.save()
  const show = value(present(session, ['b_2', 'b_1'], screen, true))
  expect(show.audience()).toMatchObject({ frame: 'b_2', camera: { center: { x: 500, y: 50 }, zoom: 4 } })
  value(show.control.advance())
  expect(show.audience()).toMatchObject({ frame: 'b_1', items: [] })
  value(show.control.advance())
  expect(show.audience()).toMatchObject({ frame: 'b_1', items: ['b_3'] })
  expect(show.control.advance()).toMatchObject({ refused: 'invalid' })
  expect(session.save()).toEqual(before)
  expect(camera.camera.center).toEqual({ x: -100, y: 20 })
})

test('invalidates prior presenter control and leaves private notes out of the audience', () => {
  expect(present).toBeTypeOf('function')
  const show = value(present(setup(), ['b_1', 'b_2'], screen, false))
  value(show.control.notes('Presenter only'))
  const next = value(show.control.handoff())
  expect(show.control.advance()).toMatchObject({ refused: 'not_allowed' })
  expect(show.control.handoff()).toMatchObject({ refused: 'not_allowed' })
  expect(JSON.stringify(show.audience())).not.toContain('Presenter only')
  expect(next.privateNotes()).toBe('')
  value(next.advance())
  expect(show.audience()).toMatchObject({ frame: 'b_2' })
  value(next.end())
  expect(show.audience()).toMatchObject({ refused: 'deleted' })
})

test('counts one allocated ballot per participant and reveals only a final tally', () => {
  expect(vote).toBeTypeOf('function')
  const poll = value(vote(['a', 'b'], ['x', 'y', 'z'], 2))
  value(poll.cast('a', ['x', 'z']))
  value(poll.cast('a', ['z', 'x']))
  expect(poll.cast('a', ['y'])).toMatchObject({ refused: 'changed_since' })
  expect(poll.cast('c', ['x'])).toMatchObject({ refused: 'not_allowed' })
  expect(poll.cast('b', ['x', 'x'])).toMatchObject({ refused: 'invalid' })
  expect(poll.results()).toMatchObject({ refused: 'not_allowed' })
  value(poll.cast('b', ['x']))
  poll.close()
  expect(poll.results()).toEqual([
    { option: 'x', count: 2 },
    { option: 'y', count: 0 },
    { option: 'z', count: 1 },
  ])
  expect(poll.cast('b', ['x'])).toMatchObject({ refused: 'not_allowed' })
})

test('derives a late joiner countdown from the same deadline after resume', () => {
  expect(timer).toBeTypeOf('function')
  const clock = value(timer(1000, 30000))
  expect(clock.read(12000)).toEqual({ running: true, remaining: 19000, deadline: 31000 })
  value(clock.pause(13000))
  expect(clock.read(50000)).toEqual({ running: false, remaining: 18000 })
  value(clock.resume(51000))
  expect(clock.read(59000)).toEqual({ running: true, remaining: 10000, deadline: 69000 })
  expect(clock.read(69000)).toEqual({ running: false, remaining: 0 })
  expect(clock.pause(50000)).toMatchObject({ refused: 'invalid' })
  expect(timer(Number.MAX_SAFE_INTEGER, 1)).toMatchObject({ refused: 'invalid' })
})
