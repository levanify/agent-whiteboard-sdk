import { expect, test } from 'vitest'
import { type BoardEdit, boards, routes } from '../index.ts'

const lane = { edit: 'addFrame', x: 0, y: 0, width: 180, height: 100, label: 'Lane', clip: true } satisfies BoardEdit
const card = { ...lane, x: 30, y: 20, width: 80, height: 40, label: 'Card' }

test('routes between nested cards through only their own lane boundaries', () => {
  let next = 0
  const file = boards.create('Handoff', {
    context: () => ({
      ids: { next: () => String(++next) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  expect(
    file.edit([
      lane,
      { ...lane, x: 180 },
      card,
      { ...card, x: 210 },
      { edit: 'reparentFrame', id: 'b_3', parent: 'b_1' },
      { edit: 'reparentFrame', id: 'b_4', parent: 'b_2' },
      { edit: 'connectFrames', from: { id: 'b_3', side: 'right' }, to: { id: 'b_4', side: 'left' }, label: 'Send' },
    ]),
  ).toMatchObject({ revision: 1 })
  expect(routes(file.reader)).toMatchObject([
    {
      origin: { x: 110, y: 40 },
      points: [
        { x: 110, y: 40 },
        { x: 118, y: 40 },
        { x: 202, y: 40 },
        { x: 210, y: 40 },
      ],
    },
  ])
  expect(
    file.edit([{ edit: 'resizeLane', axis: 'x', index: 0, lanes: ['b_1', 'b_2'], minimum: 50, size: 210 }]),
  ).toMatchObject({ revision: 2 })
  expect(routes(file.reader)).toMatchObject([
    {
      points: [
        { x: 110, y: 40 },
        { x: 118, y: 40 },
        { x: 232, y: 40 },
        { x: 240, y: 40 },
      ],
    },
  ])
  expect(file.edit([{ ...card, x: 90 }])).toMatchObject({ revision: 3 })
  // The card now covers the start, so there is no way round it. The arrow still shows.
  expect(routes(file.reader)).toMatchObject([{ id: 'e_5' }])
  expect(file.undo()).toMatchObject({ revision: 4 })
  expect(routes(file.reader)).toMatchObject([
    {
      points: [
        { x: 110, y: 40 },
        { x: 118, y: 40 },
        { x: 232, y: 40 },
        { x: 240, y: 40 },
      ],
    },
  ])
  file.dispose()
})
