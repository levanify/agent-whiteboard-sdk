import { expect, test } from 'vitest'
import { boards } from '../index.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

test('reopens a fractional brush with its original endpoint padding', () => {
  const host = {
    context: () => ({ ids: { next: () => '1' }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  }
  const session = boards.create('Fine line', host)
  const samples = [
    { x: 100, y: 100, pressure: 1 },
    { x: 110, y: 100, pressure: 1 },
  ]
  expect(session.edit([{ edit: 'drawStroke', width: 0.2, colour: '#220088', samples }])).toMatchObject({ revision: 1 })
  const copy = value(boards.open(value(session.save()), host))
  expect(value(boards.media(copy.reader, 'b_1')).samples).toEqual(samples)
  expect(copy.edit([{ edit: 'setInkPoint', id: 'b_1', index: 0, x: 0.09, y: 0.1, pressure: 1 }])).toMatchObject({
    refused: 'invalid',
  })
})
