import { type Mark, scene, shapeMarks } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { Marks } from './marks.tsx'

test('the line below a participant can be told from a dark canvas, and its box stays as it is', () => {
  const board = new MemoryBoard()
  const refused = board.edit([
    {
      edit: 'insertDiagram',
      kind: 'sequence',
      x: 0,
      y: 0,
      participants: [
        { key: 'a', label: 'Browser' },
        { key: 'b', label: 'Server' },
      ],
      relations: [{ from: 'a', to: 'b', label: 'asks', kind: 'message' }],
    },
  ])
  expect(refused).toBeUndefined()
  const [participant] = scene(board.view().reader)
  if (participant === undefined) throw new Error('There is no participant')
  const drawn = (marks: readonly Mark[], tag: string) =>
    JSON.stringify(Marks({ marks: marks.filter((mark) => mark.tag === tag) }))
  const { marks } = shapeMarks(participant)
  expect(drawn(marks, 'line')).toContain('light-dark(')
  expect(drawn(marks, 'path')).not.toContain('light-dark(')
})
