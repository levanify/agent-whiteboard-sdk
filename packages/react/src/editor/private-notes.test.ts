import type { BoardEdit } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { growing } from './along.ts'
import { keptPrivate } from './private-notes.tsx'
import { adding } from './steps.ts'

const frame = { parent: null, x: 0, y: 0, width: 180, height: 180, label: 'Milk', locked: false, clip: true }
test('new notes are parted from the board however they are made, and nothing else is', () => {
  const note = adding('note', { x: 100, y: 100 }, [])
  expect(keptPrivate(note.edits)).toEqual({ notes: [{ id: note.id, x: 10, y: 10, words: '' }], others: [] })
  const pasted = note.edits.map((edit) => (edit.edit === 'addFrame' ? { ...edit, label: 'My secret' } : edit))
  expect(keptPrivate(pasted).notes.map(({ words }) => words)).toEqual(['My secret'])
  const list: BoardEdit = { edit: 'insertNotes', notes: ['One', 'Two', 'Three'], x: 0, y: 0, columns: 2 }
  expect(keptPrivate([list]).notes.map(({ x, y, words }) => [x, y, words])).toEqual([
    [0, 0, 'One'],
    [200, 0, 'Two'],
    [0, 200, 'Three'],
  ])
  for (const kind of ['rect', 'taskCard', 'text', 'section'] as const) {
    const { edits } = adding(kind, { x: 0, y: 0 }, [])
    expect(keptPrivate(edits)).toEqual({ notes: [], others: edits })
  }
  const write: BoardEdit = { edit: 'renameFrame', id: 'b_1', label: 'On the board already' }
  expect(keptPrivate([write, ...note.edits]).others).toEqual([write])
})
test('a note that grows out of another one becomes private without the arrow to it', () => {
  const style = { preset: 'note', fill: '#ffe27a', colour: '#192738', size: 16, bold: false, italic: false } as const
  const from = { ...frame, id: 'b_1', style } as never
  const { id, edits } = growing(from, 'right', [from])
  expect(edits.some(({ edit }) => edit === 'connectFrames')).toBe(true)
  expect(keptPrivate(edits)).toEqual({ notes: [{ id, x: 260, y: 0, words: '' }], others: [] })
})
