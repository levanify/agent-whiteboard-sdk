import { expect, test } from 'vitest'
import type { Moment } from './server.ts'
import { sittings } from './sittings.ts'

const moment = (revision: number, byName: string, at: string, via = 'web'): Moment => ({
  id: `h_${revision}`,
  revision,
  by: 'u_ann',
  byName,
  via,
  at: new Date(`2026-03-04T${at}:00`).toISOString(),
  says: 'Move',
  undoes: [],
})
test('changes are put together by who made them, until a long break', () => {
  const found = sittings([
    moment(5, 'Ann', '15:00'),
    moment(4, 'Ann', '10:20'),
    moment(3, 'Claude for Ann', '10:15', 'agent'),
    moment(2, 'Ann', '10:10'),
    moment(1, 'Ann', '09:50'),
  ])
  expect(found.map(({ byName, isAgent, moments }) => [byName, isAgent, moments.map((one) => one.revision)])).toEqual([
    ['Ann', false, [5]],
    ['Ann', false, [4]],
    ['Claude for Ann', true, [3]],
    ['Ann', false, [2, 1]],
  ])
})
