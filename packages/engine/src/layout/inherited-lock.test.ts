import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

import { expect, it } from 'vitest'
import { boards, interact, scene, viewport } from '../index.ts'

function checked<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw Error(result.message)
  return result
}

it('blocks previews through a locked Board grandparent before and after reopening', () => {
  const frame = {
    id: 'b_root',
    label: 'Group',
    locked: true,
    x: 0,
    y: 0,
    width: 300,
    height: 240,
    parent: null,
    clip: true,
  }
  const section = {
    ...frame,
    id: 'b_section',
    label: 'Section',
    locked: false,
    x: 10,
    y: 10,
    width: 160,
    height: 120,
    parent: frame.id,
  }
  const card = { ...section, id: 'b_card', label: 'Card', width: 80, height: 60, parent: section.id }
  const snapshot = new TextEncoder().encode(
    JSON.stringify({ version: 1, title: 'Plan', frames: [frame, section, card] }),
  )
  const host = {
    context: () => ({
      ids: { next: () => 'x' },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  }
  const session = checked(boards.open(snapshot, host))
  const original = checked(session.save())
  const camera = checked(viewport({ center: { x: 0, y: 0 }, zoom: 1, width: 600, height: 400 }))
  const point = { space: 'pixel', x: 330, y: 230 } as const
  const view = interact(session, camera, 'me')
  expect(view.drag(point)).toMatchObject({ refused: 'locked' })
  expect(session.edit([{ edit: 'lockFrame', id: card.id, locked: false }])).toHaveProperty('refused', 'locked')
  expect(session.save()).toEqual(original)
  const unlock = { edit: 'lockFrame', id: frame.id, locked: false } as const
  checked(session.edit([unlock]))
  const gesture = checked(view.drag(point))
  expect(gesture.id).toBe(card.id)
  checked(session.edit([{ ...unlock, locked: true }]))
  expect(gesture.release({ ...point, x: 360 })).toHaveProperty('refused', 'changed_since')
  expect(view.drag(point)).toHaveProperty('refused', 'locked')
  expect(session.save()).toEqual(original)
  checked(session.edit([unlock]))
  checked(checked(view.drag(point)).release({ ...point, x: 360 }))
  expect(scene(session.reader)[2]).toMatchObject({ id: card.id, x: 50, y: 20, local: { x: 40, y: 10 } })
  checked(session.undo())
  checked(session.undo())
  expect(session.save()).toEqual(original)
  checked(session.redo())
  checked(session.redo())
  expect(scene(checked(boards.open(checked(session.save()), host)).reader)[2]).toMatchObject({
    id: card.id,
    x: 50,
    y: 20,
  })
  expect(
    boards.open(
      new TextEncoder().encode(JSON.stringify({ version: 1, title: 'Invalid', frames: [{ ...frame, locked: 'yes' }] })),
      host,
    ),
  ).toHaveProperty('refused', 'invalid')
})
