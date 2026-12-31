import type { SentChange } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { OwnChanges } from './own-changes.ts'

const sent = (baseRevision: number, connection: string): SentChange => ({
  ...{ changeId: 'change_1', says: 'Write', edits: [] },
  ...{ baseRevision, connection },
})
const of = ({ baseRevision, connection }: SentChange) => [baseRevision, connection]

test('a change starts from what was saved right before it, and never from what others did', () => {
  const own = new OwnChanges('new')
  expect(of(own.onTop(sent(4, 'new')))).toEqual([4, 'new'])
  own.saved({ revision: 5, session: 'old' })
  own.saved({ revision: 6, session: 'new' })
  expect(of(own.onTop(sent(4, 'new')))).toEqual([6, 'new'])
  // Somebody else made the third revision.
  expect(of(own.onTop(sent(2, 'new')))).toEqual([2, 'new'])
})
test('behind a change of somebody else it goes under the name of what is saved there', () => {
  const own = new OwnChanges('new')
  own.saved({ revision: 5, session: 'old' })
  expect(of(own.onTop(sent(3, 'new')))).toEqual([3, 'old'])
})
test('a change keeps the name of the page that made it', () => {
  const own = new OwnChanges('new')
  own.made('change_1', 'old')
  expect([own.nameOf('change_1'), own.nameOf('change_2'), own.nameOf(undefined)]).toEqual(['old', 'new', 'new'])
})
