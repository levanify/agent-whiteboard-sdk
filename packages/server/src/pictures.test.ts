import { type BoardEdit, boards, board as boardType } from '@agent-whiteboard/engine'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { afterAll, expect, test } from 'vitest'
import { Looks } from './looks.testing.ts'

const looks = new Looks()
afterAll(looks.close)
const whole = { x: 0, y: 0, width: 100, height: 100 }

/** A row of blue pictures, each 100 units wide, 120 units apart. Cropped ones keep their scale, so they are smaller. */
async function rowOf(count: number, across: number, down: number, crop?: object): Promise<Uint8Array> {
  const paint = createCanvas(across, down),
    pen = paint.getContext('2d')
  pen.fillStyle = '#1040c0'
  pen.fillRect(0, 0, across, down)
  // Each has another dot in its corner. The same picture twice is only read once.
  const photos: Uint8Array[] = []
  for (let i = 0; i < count; i++) {
    pen.fillStyle = `rgb(${i} 0 0)`
    pen.fillRect(0, 0, 1, 1)
    photos.push(new Uint8Array(await paint.encode('png')))
  }
  let id = 0
  const session = boards.create('Photos', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: (id: string) => photos[Number(id)],
    }),
  })
  session.edit(
    Array.from(
      { length: count },
      (_, i): BoardEdit => ({
        edit: 'insertPicture',
        upload: String(i),
        x: i * 120,
        y: 0,
        width: 100,
        label: `Photo ${i}`,
      }),
    ),
  )
  if (crop !== undefined)
    for (const frame of session.reader?.frames.keys() ?? [])
      session.edit([{ edit: 'setPicture', id: frame, crop } as BoardEdit])
  return session.save() as Uint8Array
}
async function blueIn(board: Uint8Array, count: number) {
  const made = await looks.picture('u_1', {
    board: () => board,
    size: 1200,
    region: { x: 0, y: 0, width: count * 120, height: 100 },
  })
  if (!('png' in made)) throw new Error(made.message)
  const { width, height, scale, warning } = made.about,
    paint = createCanvas(width, height),
    pen = paint.getContext('2d')
  pen.drawImage(await loadImage(Buffer.from(made.png)), 0, 0)
  const isBlue = (i: number) => (pen.getImageData((i * 120 + 33) * scale, 33 * scale, 1, 1).data[2] ?? 0) === 192
  return { shown: Array.from({ length: count }, (_, i) => i).filter(isBlue).length, warning }
}

test('a picture of a board shows all of its photos, however many there are', { timeout: 60_000 }, async () => {
  expect(await blueIn(await rowOf(24, 2_000, 2_000), 24)).toEqual({ shown: 24, warning: undefined })
  const cropped = await rowOf(3, 3_000, 2_000, { x: 500, y: 500, width: 1_000, height: 1_000 })
  expect(await blueIn(cropped, 3)).toEqual({ shown: 3, warning: undefined })
})

test('a picture of a board has the background that people see', async () => {
  const session = boards.create('Night', {
    context: () => ({ ids: { next: () => '1' }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  })
  session.edit([{ edit: 'setBackground', colour: '#102040' }])
  const made = await looks.picture('u_1', { board: () => session.save() as Uint8Array, size: 200, region: whole })
  if (!('png' in made)) throw new Error(made.message)
  const pen = createCanvas(200, 200).getContext('2d')
  pen.drawImage(await loadImage(Buffer.from(made.png)), 0, 0)
  expect([...pen.getImageData(50, 50, 1, 1).data]).toEqual([0x10, 0x20, 0x40, 255])
})

test('a photo that is too large to draw is named, so that nobody takes it for an empty frame', async () => {
  const { shown, warning } = await blueIn(await rowOf(1, 8_000, 7_000), 1)
  expect(shown).toBe(0)
  expect(warning).toContain('1 picture is too large to draw here')
})

test('whoever asks for too much hears why it was stopped and what to do', async () => {
  const hasty = new Looks(1),
    board = () => boardType.empty('Plan')
  try {
    const file = await hasty.file('u_1', { board, title: 'Plan', format: 'pdf' })
    expect(file).toMatchObject({ refused: 'too_large', message: expect.stringContaining('Export some of the frames') })
    const check = await hasty.check('u_1', { board })
    expect(check).toMatchObject({ refused: 'too_large', message: expect.stringContaining('look_at_board') })
  } finally {
    hasty.close()
  }
})
