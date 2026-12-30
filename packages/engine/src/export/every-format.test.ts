import { expect, test } from 'vitest'
import {
  type BoardEdit,
  boards,
  onlyFrames,
  pdf,
  pptx,
  readBoardFile,
  saveBoardFile,
  sheetsOf,
  shownFile,
  vector,
} from '../index.ts'
import { labelMarks } from '../layout/label.ts'
import { attribute, elementsOf, textOf } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'
import {
  boardOf,
  every,
  fonts,
  frame,
  objectsOf,
  orders,
  png,
  redAndBlue,
  slideOf,
  streamIn,
  unzip,
  value,
} from './export.testing.ts'
import { jpegPixels } from './jpeg-read.ts'
import { pngPixels, readPng } from './pixels.ts'

test('what a crop hides is in no file for other people, and stays in the board file', async () => {
  for (const [upload, isRed] of [
    [redAndBlue, (red: number, blue: number) => red > blue],
    // Its dots count up from the left, from 144 in the half that shows. After 255 they start again at 5.
    [png(32, 16, false), (red: number) => red < 144 && red > 30],
  ] as const) {
    const whole = boardOf([{ edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' }], upload),
      id = value([...whole.frames.keys()][0])
    const state = boardOf(
      [
        { edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' },
        { edit: 'setPicture', id, crop: { x: 16, y: 0, width: 16, height: 16 } },
      ],
      upload,
    )
    const { sheets, leftOut } = value(await sheetsOf(state, {}, 'one')),
      sheet = value(sheets[0]),
      svg = Buffer.from(value(vector(sheet.state, sheet.area, fonts)).bytes).toString()
    expect(leftOut).toEqual([])
    const { files } = await slideOf(state),
      media = [...files].filter(([name]) => name.startsWith('ppt/media/')).map(([, data]) => data)
    const inSvg = [...svg.matchAll(/base64,([^"]+)"/g)].map(([, data]) => Buffer.from(value(data), 'base64')),
      isJpeg = upload === redAndBlue
    expect([...inSvg, ...media]).toHaveLength(2)
    for (const data of [...inSvg, ...media]) {
      const pixels = value(
        isJpeg ? jpegPixels(data, { x: 0, y: 0, width: 16, height: 16 }) : await pngPixels(value(readPng(data))),
      )
      expect([pixels.across, pixels.down]).toEqual([16, 16])
      for (let at = 0; at < 256; at++)
        expect(isRed(pixels.colours[at * 3] ?? 0, pixels.colours[at * 3 + 2] ?? 0)).toBe(false)
    }
    const printed = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
    expect(printed.filter((one) => one.includes('/Width 16 /Height 16') || one.includes('/Width 32'))).toHaveLength(1)
    expect(printed.some((one) => one.includes('/Width 32'))).toBe(false)
    expect(Buffer.from(value(saveBoardFile(state, 'Board'))).toString()).toContain(
      Buffer.from(upload).toString('base64'),
    )
  }
})

test('the hidden part of a picture can be taken off the board, and undo brings it back', async () => {
  const uploads = new Map<string, Uint8Array>([['whole', redAndBlue]])
  const context = () => ({
    ids: { next: () => '1' },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: (id: string) => uploads.get(id),
  })
  const session = boards.create('Board', { context }),
    whole = redAndBlue.toString('base64'),
    look = { corner: 6, alt: 'Blue', crop: { x: 16, y: 0, width: 16, height: 16 } }
  value(session.edit([{ edit: 'insertPicture', upload: 'whole', x: 0, y: 0, width: 320, label: 'Photo' }]))
  value(session.edit([{ edit: 'setPicture', id: 'b_1', ...look }]))
  const saved = () => Buffer.from(value(session.save())).toString(),
    photo = () => value([...value(session.reader).frames.values()][0]),
    before = saved(),
    { artwork: cropped, ...place } = photo()
  if (cropped?.kind !== 'picture') throw new Error('No picture')
  expect(before).toContain(whole)
  uploads.set('shown', value(await shownFile(cropped)))
  value(session.edit([{ edit: 'replacePicture', id: 'b_1', upload: 'shown', alt: 'Blue' }]))
  const { artwork: left, ...same } = photo()
  expect(same).toEqual(place)
  expect(left).toMatchObject({ across: 16, down: 16, corner: 6, alt: 'Blue' })
  expect(saved()).not.toContain('"crop"')
  expect(saved()).not.toContain(whole)
  const pixels = value(jpegPixels(value(uploads.get('shown')), { x: 0, y: 0, width: 16, height: 16 }))
  for (let at = 0; at < 256; at++) expect(pixels.colours[at * 3 + 2]).toBeGreaterThan(pixels.colours[at * 3] ?? 255)
  value(session.undo())
  expect(saved()).toBe(before)
})

test('a picture that cannot be cut is left out and named, because the rest of it may be private', async () => {
  const broken = Uint8Array.from(redAndBlue)
  // A kind of JPEG that almost no program writes.
  broken[broken.indexOf(0xc2, 150)] = 0xc9
  const state = boardOf(
    [
      { edit: 'insertPicture', upload: 'x', x: 0, y: 0, width: 320, label: 'Photo' },
      { edit: 'setPicture', id: 'b_1', crop: { x: 16, y: 0, width: 16, height: 16 } },
    ],
    broken,
  )
  const drawn = value(await sheetsOf(state, {}, 'one'))
  expect(drawn.leftOut).toEqual([expect.stringMatching(/cropped picture became an empty box/)])
  expect([...value(drawn.sheets[0]).state.frames.values()].map(({ label, artwork }) => [label, artwork])).toEqual([
    ['Photo', undefined],
  ])
})

test('all files break the lines of letters that our fonts do not have where the board does', async () => {
  const label = '我们需要在下个季度之前完成新产品的设计。\nமனிதப் பிறவியினர் சகலரும் சுதந்திரமாகவே',
    state = boardOf([{ ...frame('b_a', 0, label), width: 160, height: 160 }])
  const shown = labelMarks(value([...state.frames.values()][0]), fonts).marks.map(({ text = '' }) => text.trimEnd())
  expect(shown.length).toBeGreaterThan(5)

  const picture = readXml(
    Buffer.from(value(vector(state, { x: 0, y: 0, width: 160, height: 160 }, fonts)).bytes).toString('utf8'),
  )
  expect(every(picture, 'text').map((one) => textOf(one).trimEnd())).toEqual(shown)

  const { slide } = await slideOf(state)
  const paragraphs = every(slide, 'a:p').map((one) =>
    elementsOf(one).flatMap((part) => (part.name === 'a:br' ? ['\n'] : part.name === 'a:r' ? [textOf(part)] : [])),
  )
  expect(paragraphs).toHaveLength(2)
  expect(
    paragraphs
      .map((one) => one.join(''))
      .join('\n')
      .split('\n'),
  ).toEqual(shown)

  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    page = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
      .filter((one) => one.includes('/Filter /FlateDecode'))
      .map(streamIn)
      .find((one) => one.includes(' Tf'))
  expect(value(page).match(/\bBT\b/g)).toHaveLength(shown.length)
})

test('loose lines come along when they lie in what is exported', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One'),
    frame('b_b', 300, 'Two'),
    { edit: 'connectFrames', from: { x: 10, y: 10 }, to: { x: 90, y: 70 }, label: 'in' },
    { edit: 'connectFrames', from: { x: 10, y: 10 }, to: { x: 90, y: 270 }, label: 'out' },
    { edit: 'connectFrames', from: { id: 'b_b', side: 'right' }, to: { x: 500, y: 10 }, label: 'held' },
  ])
  const { sheets, leftOut } = value(await sheetsOf(state, {}, 'frames'))
  expect(sheets.map((sheet) => [...sheet.state.edges.values()].map(({ label }) => label))).toEqual([['in'], ['held']])
  expect(leftOut).toEqual(['Lines that are not in one page (1)'])
})

test('a chart that is exported without its table keeps its numbers, also in a board file', async () => {
  const state = boardOf([
    ...orders,
    { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'pie', labels: 'c_0', values: 'c_1' },
  ])
  const pictureOf = async (ids?: readonly string[]) => {
    const sheet = value(value(await sheetsOf(state, { ids }, 'frames')).sheets.at(-1))
    return Buffer.from(value(vector(sheet.state, sheet.area, fonts)).bytes).toString()
  }
  const alone = await pictureOf(['b_chart'])
  expect(alone).toContain('50 · 50%')
  expect(alone).toBe(await pictureOf())
  const part = value(onlyFrames(state, ['b_chart'])),
    file = value(readBoardFile(Buffer.from(value(saveBoardFile(part, 'Part'))).toString()))
  expect(file.frameCount).toBe(1)
  expect(Buffer.from(file.bytes).toString()).toContain('"kind":"pie"')
  expect([...part.frames.values()][0]?.matrix?.rows[1]?.cells).toEqual(['West', 50])
})

test('swimlanes are in every export with their names in the headings', async () => {
  const lanes = [
    { id: 'b_sales', title: 'Sales' },
    { id: 'b_store', title: 'Store' },
  ]
  const state = boardOf([{ edit: 'addSwimlanes', id: 'b_pool', x: 0, y: 0, title: 'Orders', lanes }])
  const { sheets } = value(await sheetsOf(state, {}, 'one'))
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  const { slide, leftOut } = await slideOf(state)
  expect(leftOut).toEqual([])
  const shapes = every(slide, 'p:sp').map((one) => {
    const [size] = every(one, 'a:ext').filter((ext) => ext.attributes.cx !== undefined)
    return [textOf(one), Math.round((Number(size?.attributes.cx) / Number(size?.attributes.cy)) * 100) / 100]
  })
  expect(shapes).toEqual(
    expect.arrayContaining([
      ['Orders', expect.any(Number)],
      ['Sales', 0.75],
      ['Store', 0.75],
      ['', 3.01],
    ]),
  )
  const drawn = Buffer.from(value(vector(state, { x: 0, y: -40, width: 1000, height: 400 }, fonts)).bytes).toString()
  for (const name of ['Orders', 'Sales', 'Store']) expect(drawn).toContain(name)
})

test('the slices of a pie have the colours that somebody gave them in every export', async () => {
  const state = boardOf([
    frame('b_1', 0, 'Orders'),
    {
      ...{ edit: 'setBoardTable', id: 'b_1' },
      rows: [
        { id: 'r_1', height: 24, cells: ['East', 3] },
        { id: 'r_2', height: 24, cells: ['West', 5] },
      ],
      columns: [
        { id: 'c_1', label: 'City', width: 60 },
        { id: 'c_2', label: 'Orders', width: 60 },
      ],
    } as BoardEdit,
    { edit: 'addChart', id: 'b_2', table: 'b_1', kind: 'pie', x: 300, y: 0 },
    { edit: 'setChart', id: 'b_2', slices: [{ row: 'r_2', colour: '#7a1fa2' }] },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'a:srgbClr').map(({ attributes }) => String(attributes['val']).toLowerCase())).toContain('7a1fa2')
  const drawn = value(vector(state, { x: -20, y: -20, width: 900, height: 500 }, fonts))
  expect(new TextDecoder().decode(drawn.bytes)).toContain('fill="#7a1fa2"')
})

test('branches lie above the other things in every export, as they do on the screen', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'Branch', branch: 'n_1' },
    { ...frame('b_2', 160, 'Later') },
  ])
  const drawn = value(vector(state, { x: -50, y: -50, width: 600, height: 400 }, fonts)),
    svg = Buffer.from(drawn.bytes).toString()
  expect(svg.indexOf('>Branch<')).toBeGreaterThan(svg.indexOf('>Later<'))
  const { slide } = await slideOf(state)
  expect(every(slide, 'p:sp').map((one) => every(one, 'a:t').map(textOf).join(''))).toEqual(['Map', 'Later', 'Branch'])
})

test('pages and slides carry what frames are said to show, a table on the table itself', async () => {
  const session = boards.create('Shop', {
    context: () => ({
      ids: { next: () => 'x1' },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      frame('b_a', 0, 'Orders'),
      frame('b_t', 300, 'Table'),
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: [{ id: 'c_1', label: 'City', width: 100 }],
        rows: [{ id: 'r_1', height: 30, cells: ['East'] }],
      },
      { edit: 'describeFrame', id: 'b_a', alt: 'Orders & returns' },
      { edit: 'describeFrame', id: 'b_t', alt: 'One city' },
    ]),
  )
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one')),
    pages = objectsOf(value(await pdf(sheets, 'Shop', fonts)).bytes)
  const alt = `/Span << /Alt <feff${[...'One city'].map((one) => one.charCodeAt(0).toString(16).padStart(4, '0')).join('')}> >> BDC`
  expect(pages.filter((one) => one.includes('/Filter /FlateDecode')).some((one) => streamIn(one).includes(alt))).toBe(
    true,
  )
  const files = unzip(value(await pptx(sheets, 'Shop', fonts)).bytes),
    slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8'))
  const said = (name: string) => every(slide, name).flatMap((one) => attribute(one, 'descr') ?? [])
  expect(said('p:cNvPr')).toEqual(['Orders & returns', 'One city'])
  expect(
    every(slide, 'p:graphicFrame').flatMap((one) => every(one, 'p:cNvPr').map((at) => attribute(at, 'descr'))),
  ).toEqual(['One city'])
})
test('says that comments are not in a picture or on pages', async () => {
  let id = 0
  const ids = { next: () => String(++id) },
    context = () => ({ ids, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
    session = boards.create('Talk', { context }),
    box = { edit: 'addFrame', y: 0, width: 160, height: 80, clip: true } satisfies Partial<BoardEdit>
  value(
    session.edit([
      { ...box, id: 'b_a', x: 0, label: 'A' },
      { ...box, id: 'b_b', x: 300, label: 'B' },
    ]),
  )
  const said = async (each: 'one' | 'frames', ids?: readonly string[]) =>
    value(await sheetsOf(value(session.reader), { ids }, each)).leftOut
  expect(await said('one')).toEqual([])
  value(session.edit([{ edit: 'addComment', at: 'b_a', text: 'Is this right?' }]))
  expect(await said('one')).toEqual(['Comments'])
  expect(await said('frames')).toEqual(['Comments'])
  expect(await said('one', ['b_b'])).toEqual([])
})
