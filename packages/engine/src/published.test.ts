import { readFile } from 'node:fs/promises'
import { afterEach, expect, test, vi } from 'vitest'
import { box, presentation } from './import/office/made-files.ts'
import { Zip } from './import/office/unzip.ts'
import {
  boards,
  contentMarks,
  groupOf,
  groupPicture,
  isRefusal,
  loadFonts,
  officeContents,
  pdf,
  pptx,
  type Refusal,
  readOffice,
  scene,
  sheetsOf,
  vector,
} from './index.ts'
import { there } from './there.testing.ts'
import { textOfBytes } from './xml/encoding.ts'

const fontsHere = () => loadFonts((file) => readFile(new URL(`../fonts/${file}`, import.meta.url)))
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('a calendar marks the day it is where this runs, on the screen, in a picture and on a slide', async () => {
  let id = 0
  const fonts = await fontsHere(),
    context = () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
    session = boards.create('Plan', { context })
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_p', label: 'Plan', x: 0, y: 0, width: 480, height: 128, clip: true },
      { edit: 'addTask', id: 'b_p', task: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03' },
    ]),
  )
  const state = there(session.reader),
    { sheets } = value(await sheetsOf(state, {}, 'one'))
  const marked = async () => {
    const slides = new Zip(value(await pptx(sheets, 'Plan', fonts)).bytes)
    return [
      JSON.stringify(contentMarks(there(scene(state)[0]))),
      textOfBytes(value(vector(state, { x: 0, y: 0, width: 480, height: 200 }, fonts)).bytes),
      textOfBytes(value(groupPicture(there(groupOf(state, ['b_p'])), fonts)).bytes),
      textOfBytes(there(await slides.read('ppt/slides/slide1.xml'))),
    ].map((text) => text.includes('Today'))
  }
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 2, 23, 59) })
  expect(await marked()).toEqual([true, true, true, true])
  const page = async () => value(await pdf(sheets, 'Plan', fonts)).bytes,
    before = await page()
  vi.setSystemTime(new Date(2026, 6, 4, 0, 1))
  expect(await marked()).toEqual([false, false, false, false])
  expect((await page()).length).toBeLessThan(before.length)
})

test('an Office file is read for 15 seconds at most, by the clock of this computer', async () => {
  let id = 0
  const file = await presentation([{ shapes: box(2, 'A', 0, 0, 90, 60) }]),
    help = { fonts: await fontsHere(), next: () => `n${++id}`, picture: async (picture: Uint8Array) => picture }
  expect(await officeContents(file)).toMatchObject({ kind: 'pptx', slides: [{ isHidden: false }] })
  expect(await readOffice(file, {}, help)).toMatchObject({ kind: 'pptx', leftOut: [] })
  const tooLong = { refused: 'too_large', message: expect.stringContaining('longer than 15 seconds') }
  for (const read of [() => officeContents(file), () => readOffice(file, {}, help)]) {
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValue(15_001)
    expect(await read()).toMatchObject(tooLong)
    vi.spyOn(Date, 'now').mockReset().mockReturnValueOnce(0).mockReturnValue(15_000)
    expect(await read()).toMatchObject({ kind: 'pptx' })
  }
})
