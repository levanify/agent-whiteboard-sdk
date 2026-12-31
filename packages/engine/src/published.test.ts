import { readFile } from 'node:fs/promises'
import { afterEach, expect, test, vi } from 'vitest'
import { box, presentation } from './import/office/made-files.ts'
import { Zip } from './import/office/unzip.ts'
import {
  boards,
  contentMarks,
  dayAt,
  groupOf,
  groupPicture,
  isRefusal,
  loadFonts,
  officeContents,
  pdf,
  pdfOn,
  pptx,
  pptxOn,
  type Refusal,
  readOffice,
  readOfficeBy,
  scene,
  sheetsOf,
  vector,
  vectorOn,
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

async function plan() {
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
  return { state, sheets, fonts }
}
const area = { x: 0, y: 0, width: 480, height: 200 }
const slide = async (file: { readonly bytes: Uint8Array }) =>
  textOfBytes(there(await new Zip(file.bytes).read('ppt/slides/slide1.xml')))

test('a calendar marks the day it is where this runs, on the screen, in a picture and on a slide', async () => {
  const { state, sheets, fonts } = await plan()
  const marked = async () => {
    return [
      JSON.stringify(contentMarks(there(scene(state)[0]))),
      textOfBytes(value(vector(state, area, fonts)).bytes),
      textOfBytes(value(groupPicture(there(groupOf(state, ['b_p'])), fonts)).bytes),
      await slide(value(await pptx(sheets, 'Plan', fonts))),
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

test('a server gives the day and the clock itself, and this computer is not asked', async () => {
  const { state, sheets, fonts } = await plan(),
    clock = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Asked this computer')
    })
  const drawn = (today: string) => textOfBytes(value(vectorOn(state, area, fonts, today)).bytes)
  expect(drawn('2026-07-02')).toContain('Today')
  expect(drawn('2026-07-04')).not.toContain('Today')
  const slides = async (today: string) => slide(value(await pptxOn(sheets, 'Plan', { fonts, today })))
  expect(await slides('2026-07-02')).toContain('Today')
  expect(await slides('2026-07-04')).not.toContain('Today')
  const pages = async (today: string) => value(await pdfOn(sheets, 'Plan', { fonts, today })).bytes.length
  expect(await pages('2026-07-02')).toBeGreaterThan(await pages('2026-07-04'))
  const file = await presentation([{ shapes: box(2, 'A', 0, 0, 90, 60) }]),
    help = { fonts, next: () => 'n1', picture: async (picture: Uint8Array) => picture }
  let time = 0
  const slow = () => (time += 15_001)
  expect(await readOfficeBy(file, {}, { ...help, now: slow })).toMatchObject({ refused: 'too_large' })
  expect(clock).not.toHaveBeenCalled()
})

test('a day begins at midnight where this runs', () => {
  expect(dayAt(new Date(2026, 6, 2, 23, 59).getTime())).toBe('2026-07-02')
  expect(dayAt(new Date(2026, 6, 3).getTime())).toBe('2026-07-03')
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
