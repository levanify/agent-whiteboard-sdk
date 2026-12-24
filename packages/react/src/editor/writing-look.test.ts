import { firstStyle, isRefusal, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { wordless } from './writing-look.ts'

test('a shape keeps its form while somebody writes on it, and only its words go to the field', () => {
  const board = new MemoryBoard()
  const refused = board.edit(
    (['star', 'diamond', 'rect', 'note'] as const).flatMap((preset, i) => [
      { edit: 'addFrame', id: `b_${preset}`, x: i * 300, y: 0, width: 160, height: 110, label: preset, clip: false },
      { edit: 'styleFrame', id: `b_${preset}`, ...firstStyle(preset) },
    ]),
  )
  expect(refused).toBeUndefined()
  const { reader } = board.view()
  if (isRefusal(reader)) throw new Error('No board')
  const kept = scene(reader).map((frame) => wordless(frame))
  expect(kept.map((frame) => frame?.style?.preset)).toEqual(['star', 'diamond', undefined, undefined])
  expect(kept[0]).toMatchObject({ label: '', width: 160 })
})
