import { expect, test } from 'vitest'
import { begin, currentIn, type Message, othersUnder, update } from './branch-model.ts'
import type { WorldFrame } from './frame-properties.tsx'

const branches = [
  { id: 'n_1', label: 'Root', parent: null, position: 0 },
  { id: 'n_2', label: 'First', parent: 'n_1', position: 0 },
  { id: 'n_3', label: 'Second', parent: 'n_1', position: 1 },
] as unknown as NonNullable<WorldFrame['branches']>
const after = (...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin())
const submitted: Message = { _tag: 'Submitted', id: 'b_m', branches }
const editsAfter = (...messages: readonly Message[]) =>
  update(after(...messages), submitted)[1].flatMap(({ edits }) => edits)

test('a picked branch fills the form, and one that is gone empties it', () => {
  const second = after({ _tag: 'Picked', id: 'n_3', branches })
  expect(second).toEqual({ selected: 'n_3', parent: 'n_1', position: '1', label: 'Second' })
  expect([othersUnder(second, branches), othersUnder(begin(), branches)]).toEqual([1, 1])
  expect(update(second, { _tag: 'Picked', id: '', branches })[0]).toEqual(begin())
  expect(currentIn(second, branches.slice(0, 2))).toBeUndefined()
})
test('only what is new about a branch is sent', () => {
  const picked: Message = { _tag: 'Picked', id: 'n_3', branches },
    renamed: Message = { _tag: 'LabelWritten', label: 'Other' }
  expect(editsAfter(picked)).toEqual([])
  expect(update(after(picked), submitted)[0]).toEqual(begin())
  expect(editsAfter(picked, renamed)).toEqual([{ edit: 'renameBranch', id: 'b_m', branch: 'n_3', label: 'Other' }])
  const move = { edit: 'moveBranch', branch: 'n_3', id: 'b_m' }
  expect(editsAfter(picked, { _tag: 'PositionWritten', position: '0' })).toEqual([
    { ...move, parent: 'n_1', position: 0 },
  ])
  expect(editsAfter(picked, { _tag: 'ParentPicked', parent: 'n_2' })).toEqual([{ ...move, parent: 'n_2', position: 0 }])
})
test('a new branch needs a label, and the form is empty once it is there', () => {
  expect(update(begin(), submitted)).toEqual([begin(), []])
  const named = after({ _tag: 'ParentPicked', parent: 'n_1' }, { _tag: 'LabelWritten', label: 'Third' })
  expect(update(named, submitted)[1]).toEqual([
    {
      ...{ _tag: 'Send', says: 'Add branch' },
      edits: [{ edit: 'addBranch', id: 'b_m', label: 'Third', parent: 'n_1', position: 0 }],
    },
  ])
  // A refusal leaves what was written.
  expect(update(named, submitted)[0]).toBe(named)
  expect(update(named, { _tag: 'Done' })[0]).toEqual(begin())
})
test('only a branch that is still there is deleted', () => {
  const picked = after({ _tag: 'Picked', id: 'n_2', branches })
  expect(update(picked, { _tag: 'Deleted', id: 'b_m', branches })[1]).toMatchObject([
    { edits: [{ edit: 'deleteBranch', id: 'b_m', branch: 'n_2' }] },
  ])
  expect(update(picked, { _tag: 'Deleted', id: 'b_m', branches: [] })[1]).toEqual([])
})
