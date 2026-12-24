import { FromBrowser, FromServer } from '../kernel/messages/live.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { expect, test } from 'vitest'
import { boards, interact, scene, viewport, type PixelPoint } from '../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

function pixel(x: number, y: number): PixelPoint { return { space: 'pixel', x, y } }
function setup() {
  let id = 0
  const session = boards.create('Demo', { context: () => ({ ids: { next: () => String(++id) }, author: 'u_1', linked: () => undefined, upload: () => undefined, now: '2026-01-01T00:00:00Z' }) })
  value(session.edit([{ edit: 'addFrame', x: 20, y: 10, width: 100, height: 60, label: 'A', clip: true }]))
  const camera = value(viewport({ center: { x: 0, y: 0 }, width: 800, height: 600, zoom: 2 }))
  expect(interact).toBeTypeOf('function')
  const view = interact(session, camera, 'local')
  return { session, view }
}

test('previews many pixel moves and releases one world move at the captured offset', () => {
  const { session, view } = setup()
  const before = session.save()
  const drag = value(view.drag(pixel(448, 324)))
  for (let i = 0; i < 80; i++) expect(drag.preview(pixel(448 + i, 334))).toMatchObject({ x: 20 + i / 2, y: 15 })
  expect(session.save()).toEqual(before)
  value(drag.release(pixel(528, 334)))
  expect(scene(session.reader)).toMatchObject([{ x: 60, y: 15 }])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(scene(session.reader)).toMatchObject([{ x: 60, y: 15 }])
})

test('rejects stale releases and ignores cancellation and clicks', () => {
  const { session, view } = setup()
  const at = pixel(448, 324)
  value(value(view.drag(at)).release(at))
  const cancelled = value(view.drag(at))
  cancelled.cancel()
  expect(cancelled.release(pixel(490, 400))).toMatchObject({ refused: 'deleted' })
  expect(session.revision).toBe(1)
  const stale = value(view.drag(at))
  value(session.edit([{ edit: 'renameFrame', id: 'b_1', label: 'New' }]))
  expect(stale.release(pixel(500, 500))).toMatchObject({ refused: 'changed_since' })
  expect(scene(session.reader)).toMatchObject([{ x: 20, y: 10, label: 'New' }])
})

const peer = { id: 'u_2', name: 'Peer', connection: 'remote', colour: 'blue' }

test('follows core presence until local pan and projects the remote pointer locally', () => {
  const { view: leader } = setup(), { session, view } = setup()
  const before = session.save()
  value(leader.pan(pixel(100, 50)))
  const message = FromBrowser.parse(value(leader.here(pixel(400, 300))))
  if (message.kind !== 'here') throw new Error('Missing core presence')
  const people = FromServer.parse({ kind: 'people', people: [{ ...peer, place: message.place }, { ...peer, connection: 'other', place: 'cell' }] })
  value(view.receive(people, 10))
  expect(view.pointers(20)).toMatchObject([{ connection: 'remote', x: 300, y: 250 }])
  value(view.follow('remote'))
  expect(view.camera.camera.center).toEqual({ x: -50, y: -25 })
  value(view.pan(pixel(-40, 0)))
  value(view.receive(people, 30))
  expect(view.camera.camera.center).toEqual({ x: -30, y: -25 })
  expect(leader.camera.camera.center).toEqual({ x: -50, y: -25 })
  expect(session.save()).toEqual(before)
})

test('fits a requested frame, opts out and restores the previous view', () => {
  const { view, session } = setup()
  const before = session.save()
  expect(view.focus('b_1', false)).toMatchObject({ refused: 'not_allowed' })
  expect(view.camera.camera.zoom).toBe(2)
  value(view.focus('b_1', true))
  expect(view.camera.camera).toMatchObject({ center: { x: 70, y: 40 }, zoom: 8 })
  view.returnToView()
  expect(view.camera.camera.center).toEqual({ x: 0, y: 0 })
  expect(session.save()).toEqual(before)
})

test('drops temporary trails on expiry, disconnect or reopen', () => {
  const { view, session } = setup()
  const before = session.save()
  for (const at of [10, 30]) {
    const here = value(view.here(pixel(at, 40)))
    value(view.receive({ kind: 'people', people: [{ ...peer, place: here.place }] }, at))
  }
  expect(view.pointers(35, 20)).toMatchObject([{ x: 30, y: 40 }])
  expect(view.pointers(51, 20)).toEqual([])
  value(view.receive({ kind: 'people', people: [] }, 40))
  expect(view.pointers(41)).toEqual([])
  expect(session.save()).toEqual(before)
  expect(setup().view.pointers(41)).toEqual([])
})
