import { expect, test } from 'vitest'
import { type BoardEdit, boards, describeBoard, isRefusal, type RawEdit } from '../../index.ts'

const dot = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
)

test('a box shows only what fits in it, unless told otherwise', () => {
  const session = boards.create('Plan', {
    context: () => ({ ids: { next: () => '1' }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  })
  expect(session.edit([{ edit: 'addFrame', x: 0, y: 0, width: 100, height: 50, label: 'Plan' }])).toHaveProperty(
    'revision',
    1,
  )
  expect([...(session.reader?.frames.values() ?? [])]).toMatchObject([{ clip: true }])
})

test('a picture, a link and a pen stroke can be named, and used later in the same batch', () => {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => dot,
    }),
  })
  const samples = [
    { x: 0, y: 300, pressure: 1 },
    { x: 50, y: 300, pressure: 1 },
  ]
  const made = [
    { edit: 'insertPicture', id: 'b_photo', upload: 'u', x: 0, y: 0, width: 100, label: 'Photo' },
    { edit: 'insertLink', id: 'b_link', address: 'https://example.com', title: 'Site', x: 300, y: 0 },
    { edit: 'drawStroke', id: 'b_ink', colour: '#102040', width: 4, samples, smooth: true },
  ] satisfies BoardEdit[]
  const used = [
    { edit: 'connectFrames', from: { id: 'b_photo' }, to: { id: 'b_link' }, label: '' },
    { edit: 'moveFrame', id: 'b_ink', x: 0, y: 500 },
  ] satisfies BoardEdit[]
  expect(session.edit([...made, ...used])).toMatchObject({ revision: 1 })
  expect([...(session.reader?.frames.keys() ?? [])]).toEqual(['b_photo', 'b_link', 'b_ink'])
  const reader = session.reader ?? expect.fail('No board')
  expect(describeBoard(reader).frames[2]).toMatchObject({ stroke: { points: 2, smooth: true } })
  const [ink] = describeBoard(reader, { ids: ['b_ink'] }).frames
  expect(ink).toMatchObject({ stroke: { points: [{ pressure: 1 }, { pressure: 1 }] } })
  for (const again of made) {
    const refused = session.edit([again as RawEdit as never])
    expect(isRefusal(refused) ? refused.message : '').toBe('Use an ID that is not on the board yet')
  }
})
