import { scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from './memory-board.ts'
import { StillBoard } from './still-board.ts'

test('an earlier version is shown as it was, and nothing on it can be changed', async () => {
  const board = new MemoryBoard()
  board.edit([{ edit: 'addFrame', id: 'b_1', label: 'Old', x: 0, y: 0, width: 100, height: 50, clip: false }])
  const still = new StillBoard('a_1', 'Before', 3, board.save()),
    seen: unknown[] = []
  expect(still.view()).toMatchObject({ id: 'a_1', title: 'Before', revision: 3, role: 'viewer', canUndo: false })
  expect(scene(still.view().reader).map(({ label }) => label)).toEqual(['Old'])

  const leave = still.subscribe(() => seen.push(still.view().goTo))
  still.goTo('b_1')
  still.goTo('b_1')
  leave()
  still.goTo('b_2')
  expect(seen).toEqual([
    { place: 'b_1', turn: 1 },
    { place: 'b_1', turn: 2 },
  ])
  expect(still.edit()).toMatchObject({ refusal: { refused: 'not_allowed' } })
  await expect(still.sendFile()).rejects.toThrow('An earlier version cannot be changed')
  expect(still.view().revision).toBe(3)
})
