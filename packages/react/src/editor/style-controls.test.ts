import { boards, isRefusal, type Refusal, scene } from '@agent-whiteboard/engine'
import type { KeyboardEvent } from 'react'
import { expect, test, vi } from 'vitest'
import { enterLeaves } from '../controls/enter-leaves.ts'
import type { Command } from './frame-properties.tsx'
import { notesFrom } from './notes-form.tsx'
import { turnTo } from './rotate-handle.tsx'
import { copyStyle, pasteStyle, styleClipboard } from './style-clipboard.ts'
import { wholeLink } from './style-controls.tsx'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function setup(...edits: readonly Command[]) {
  let id = 0
  const session = boards.create('Editor', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit(edits))
  const frame = (id: string) => {
    const found = scene(session.reader).find((one) => one.id === id)
    if (found === undefined) throw new Error(`No ${id}`)
    return found
  }
  return { session, frame }
}
const add = (id: string, x: number, y: number, width = 100, height = 100): Command => ({
  edit: 'addFrame',
  id,
  x,
  y,
  width,
  height,
  label: id,
  clip: true,
})

test('a pasted style brings all of the look and leaves the shape and the turn', () => {
  const { session, frame } = setup(
    add('b_a', 0, 0),
    add('b_b', 200, 0),
    { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'cloud', degrees: 45, fill: 'none', dash: 'dotted' } },
    { edit: 'restyleFrames', ids: ['b_b'], set: { preset: 'star', degrees: 10, underline: true, opacity: 0.5 } },
  )
  styleClipboard.keep(copyStyle(frame('b_a')))
  const held = styleClipboard.held()
  if (held === undefined) throw new Error('Nothing was copied')
  value(session.edit(pasteStyle(held, ['b_b'])))
  const { style } = frame('b_b')
  expect(style).toMatchObject({ preset: 'star', degrees: 10, fill: 'none', dash: 'dotted' })
  expect(style).not.toHaveProperty('underline')
  expect(style).not.toHaveProperty('opacity')
  value(session.undo())
  expect(frame('b_b').style).toMatchObject({ underline: true, opacity: 0.5 })
  expect(pasteStyle(held, [])).toEqual([])
})

test('the handle turns to where it is pulled, and Shift keeps to steps of 15', () => {
  expect([turnTo(0, -10, false), turnTo(10, 0, false), turnTo(0, 10, false), turnTo(-10, 0, false)]).toEqual([
    0, 90, 180, -90,
  ])
  expect([turnTo(3, -10, false), turnTo(3, -10, true), turnTo(-0.01, 10, true)]).toEqual([17, 15, 180])
})

test('an address can be typed without its scheme, and a scheme that was typed is kept for the board to judge', () => {
  expect(
    ['', 'example.com/a', 'localhost:3000', 'ann@example.com', 'http://a.b', 'javascript:alert(1)'].map(wholeLink),
  ).toEqual([
    null,
    'https://example.com/a',
    'https://localhost:3000',
    'mailto:ann@example.com',
    'http://a.b',
    'javascript:alert(1)',
  ])
})

test('a list becomes one note for each line, without its signs and empty lines', () => {
  expect(notesFrom('- One\r\n2. Two\n\n  • Three\n3D view\n-5 degrees\n')).toEqual([
    'One',
    'Two',
    'Three',
    '3D view',
    '-5 degrees',
  ])
})

test('Enter in a field saves it and stays there, but not with a word that is still being composed', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const press = (key: string, isComposing = false) => {
    const did: string[] = [],
      event = {
        key,
        nativeEvent: { isComposing },
        currentTarget: {
          blur: () => did.push('saved'),
          focus: () => did.push('back'),
          select: () => did.push('chosen'),
        },
        preventDefault: () => did.push('used up'),
      }
    enterLeaves(event as unknown as KeyboardEvent<HTMLInputElement>)
    return did
  }
  expect(press('Enter')).toEqual(['used up', 'saved', 'back', 'chosen'])
  expect(press('Enter', true)).toEqual([])
  expect(press('a')).toEqual([])
  vi.unstubAllGlobals()
})
