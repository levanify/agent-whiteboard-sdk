import { expect, test } from 'vitest'
import { pdf, sheetsOf, vector } from '../index.ts'
import { attribute, textOf } from '../xml/element.ts'
import {
  boardOf,
  every,
  fonts,
  frame,
  kinds,
  objectsOf,
  orders,
  png,
  sample,
  slideOf,
  streamIn,
  value,
  written,
} from './export.testing.ts'
import { pathSteps } from './path-steps.ts'
import { pathMarks } from './pdf.ts'
import { pngPixels, readPng } from './pixels.ts'

test('a PDF has a page for each frame, text that can be searched and pictures with their clear parts', async () => {
  const drawn = value(await sheetsOf(sample(), {}, 'frames'))
  expect(drawn.sheets.map(({ name }) => name)).toEqual(['Room', 'Table', 'Photo'])
  expect(drawn.leftOut).toEqual(['Lines that are not in one page (1)'])
  const made = value(await pdf(drawn.sheets, 'Plan', fonts)),
    objects = objectsOf(made.bytes)
  expect(made.leftOut).toEqual([])
  expect(objects.filter((one) => one.includes('/Type /Page '))).toHaveLength(3)
  expect(objects.filter((one) => one.includes('/Subtype /Image') && one.includes('/SMask'))).toHaveLength(1)
  const meanings = objects.filter((one) => one.includes('/Filter /FlateDecode')).map(streamIn)
  expect(meanings.some((one) => one.includes('beginbfchar') && one.includes('<00e9>'))).toBe(true)
  // A whole font has 400 KB. A few words need little of it.
  expect(made.bytes.length).toBeLessThan(60_000)
})

test('a PDF of chosen frames shows only them, and a frame that is not there is refused', async () => {
  const state = sample()
  const one = value(await sheetsOf(state, { ids: ['b_b'] }, 'one')).sheets[0]
  expect([...(one?.state.frames.keys() ?? [])]).toEqual(['b_b'])
  expect(one?.area).toEqual({ x: 476, y: 176, width: 208, height: 128 })
  expect(await sheetsOf(state, { ids: ['b_gone'] }, 'one')).toMatchObject({ refused: 'deleted' })
  expect(await pdf([], 'Plan', fonts)).toMatchObject({ refused: 'invalid' })
})

test('curves of every kind that a board draws become the curves of a PDF', () => {
  expect(pathMarks('M0 0H10v5l-10 0Q0 0 3 3Z')).toBe('0 0 m\n10 0 l\n10 5 l\n0 5 l\n0 1.6667 1 1 3 3 c\nh')
  expect(pathMarks('M1 1C1 2 3 4 5 6')).toBe('1 1 m\n1 2 3 4 5 6 c')
  expect(pathMarks('M0 0A5 5 0 0 1 9 9')).toBeUndefined()
})

test('dots of an interlaced PNG are where they belong', async () => {
  const whole = value(await pngPixels(value(readPng(png(13, 9, true)))))
  expect(whole).toEqual(await pngPixels(value(readPng(png(13, 9, false)))))
  expect([...whole.colours.subarray((2 * 13 + 5) * 3, (2 * 13 + 5) * 3 + 3)]).toEqual([45, 18, 77])
  expect(whole.solid[14]).toBe(90)
  const cut = png(13, 9, false).slice(0, 80)
  expect(await pngPixels(value(readPng(cut)))).toBeUndefined()
})

test('a PDF keeps the spaces of code and leads to where a word in a text leads', async () => {
  const state = boardOf(written),
    { sheets } = value(await sheetsOf(state, {}, 'one')),
    { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts)),
    page = value(objectsOf(bytes).find((one) => one.includes('/Type /Page ')))
  expect(leftOut).toEqual([])
  const [left = 0, bottom = 0, right = 0, top = 0] = value(/\/Rect \[([^\]]+)\]/.exec(page)?.[1])
    .split(' ')
    .map(Number)
  expect(page).toContain('/URI (https://example.com/plan)')
  // Eight letters of 14 units, somewhere in the first frame.
  expect(right - left).toBeGreaterThan(25)
  expect(right - left).toBeLessThan(60)
  expect(top - bottom).toBeCloseTo(14 * 1.25 * 0.75)
  expect(right).toBeLessThan(18 + 300 * 0.75)
})

test('a PDF keeps the spaces at the start of a line of code', async () => {
  const state = boardOf([
      frame('b_a', 0, 'x\n    x'),
      { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'code' } },
    ]),
    { sheets } = value(await sheetsOf(state, {}, 'one'))
  const page = objectsOf(value(await pdf(sheets, 'Board', fonts)).bytes)
    .filter((one) => one.includes('/Filter /FlateDecode'))
    .map(streamIn)
    .find((one) => one.includes(' Tf'))
  const letters = [...value(page).matchAll(/<([0-9a-f]+)> Tj/g)].map(([, codes]) => value(codes).length / 4)
  expect(letters.reduce((all, one) => all + one, 0)).toBe('x'.length + '    x'.length)
})

test('a PDF has links to click, and what is see-through is see-through as a whole', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One'),
    { edit: 'restyleFrames', ids: ['b_a'], set: { opacity: 0.5 } },
    { edit: 'linkFrame', id: 'b_a', link: 'https://example.com/a(b)' },
    { edit: 'insertLink', address: 'https://example.com/plan', title: 'Plan', x: 200, y: 0 },
    { edit: 'connectFrames', from: { x: 20, y: 200 }, to: { x: 300, y: 200 }, label: 'maybe' },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'one')),
    { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts)),
    objects = objectsOf(bytes)
  expect(leftOut).toEqual([])
  const page = value(objects.find((one) => one.includes('/Type /Page ')))
  expect([...page.matchAll(/\/URI \((.*?[^\\])\) >>/g)].map(([, to]) => to)).toEqual([
    'https://example.com/a\\(b\\)',
    'https://example.com/plan',
  ])
  // The room around everything is 24 units and a unit is 0.75 points.
  expect(/\/Rect \[([^\]]+)\]/.exec(page)?.[1]?.split(' ')[0]).toBe('18')
  expect(objects.filter((one) => one.includes('/S /Transparency'))).toHaveLength(1)
  expect(objects.some((one) => one.includes('<< /ca 0.5 /CA 0.5 >>'))).toBe(true)
})

test('pages go in the order of the slides, and a page has room for the branches of a mind map', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'First on the board') },
    { ...frame('b_2', 500, 'Second') },
    { ...frame('b_3', 1000, 'Map') },
    { edit: 'addBranch', id: 'b_3', parent: null, position: 0, label: 'Branch' },
    { edit: 'arrangeSlides', slides: ['b_3', 'b_2'] },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'frames'))
  expect(sheets.map(({ name }) => name)).toEqual(['Map', 'Second', 'First on the board'])
  const map = value(sheets[0]).area,
    second = value(sheets[1]).area
  expect(map.width).toBeGreaterThan(second.width + 200)
})

test('charts of every kind, a schedule and a kanban are drawn completely in a PDF and on a slide', async () => {
  const state = boardOf([
    ...orders,
    { edit: 'insertBoardColumn', id: 'b_table', column: 'c_2', label: 'Actual', cells: [8, 9, 7] },
    ...kinds.map((kind, at) => {
      const columns =
        kind === 'scatter' ? { labels: 'c_1', values: ['c_2'] } : { labels: 'c_0', values: ['c_1'], yTitle: 'Upright' }
      return { edit: 'addChart', table: 'b_table', kind, ...columns, x: at * 520, y: 300 } as const
    }),
    { ...frame('b_plan', 600, 'Plan'), width: 500, height: 160 },
    { edit: 'addTask', id: 'b_plan', task: 'r_1', label: 'Design', start: '2026-07-01', end: '2026-07-08' },
    { edit: 'addTask', id: 'b_plan', label: 'Build', start: '2026-07-09', end: '2026-07-20', after: ['r_1'] },
    { edit: 'addKanban', x: 0, y: 700, title: 'Launch', columns: [{ id: 'b_todo', title: 'To do' }] },
    { edit: 'addCard', column: 'b_todo', title: 'Alpha', person: 'Ana', due: '2026-07-03' },
  ])
  const { sheets } = value(await sheetsOf(state, {}, 'one'))
  expect(value(await pdf(sheets, 'Board', fonts)).leftOut).toEqual([])
  const { slide, leftOut } = await slideOf(state)
  expect(leftOut).toEqual([
    'Text that a table cell cuts off on the board makes its row higher in PowerPoint',
    'Charts and schedules are groups of shapes in PowerPoint, not charts with data',
  ])
  const texts = every(slide, 'p:sp').map(textOf)
  expect(texts).toEqual(
    expect.arrayContaining(['Launch', 'To do', 'Alpha', 'Ana', 'Due 3 Jul 2026', 'Build', '50 · 50%']),
  )
  // The names of upright axes are turned, and slices and the links of a schedule keep their form.
  expect(every(slide, 'a:xfrm').filter((one) => attribute(one, 'rot') === '-5400000')).toHaveLength(5)
  expect(every(slide, 'a:pathLst').filter((one) => every(one, 'a:cubicBezTo').length > 0)).toHaveLength(6)
  expect(every(slide, 'a:pathLst').every((one) => every(one, 'a:pt').length > 1)).toBe(true)
  // The fillings of an area, a radar and a funnel let the lines behind them through.
  expect(every(slide, 'a:alpha').map((one) => attribute(one, 'val'))).toEqual([
    '14000',
    '12000',
    '12000',
    '18000',
    '18000',
  ])
})

test('a PDF has the shapes of the Chinese, Korean, Tamil and emoji that it shows, and names only what is rarer', async () => {
  const pdfOf = async (label: string) => {
    const { sheets } = value(await sheetsOf(boardOf([frame('b_a', 0, label)]), {}, 'one')),
      { bytes, leftOut } = value(await pdf(sheets, 'Board', fonts))
    return { size: bytes.length, leftOut, objects: objectsOf(bytes) }
  }
  const { size, leftOut, objects } = await pdfOf('设计 한국\nமணி 🚀')
  expect(leftOut).toEqual(['Emoji have no colours in a PDF'])
  expect(size).toBeLessThan(60_000)
  const meant = objects.filter((one) => one.includes('/FlateDecode')).map(streamIn),
    found = meant.flatMap((one) => [...one.matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)]).map(([, , code]) => code)
  for (const letter of '设计한국🚀')
    expect(found).toContain(
      Array.from({ length: letter.length }, (_, i) => letter.charCodeAt(i).toString(16).padStart(4, '0')).join(''),
    )

  const hb = await import('harfbuzzjs'),
    face = (await fonts.toDraw('设')).shape('设', { family: 'Arial', bold: false, italic: false })[0],
    glyph = value(face?.glyphs[0]).id,
    file = value(objects.find((one) => /\/FontFile2/.test(one) && one.includes('NotoSansSC'))),
    inside = streamIn(value(objects[Number(/\/FontFile2 (\d+)/.exec(file)?.[1]) - 1])),
    font = new hb.Font(new hb.Face(new hb.Blob(new Uint8Array(Buffer.from(inside, 'latin1')))))
  const sides = (path: string) => {
    const at = value(pathSteps(path)).flatMap((step) => step.at.slice(-2))
    const [xs, ys] = [at.filter((_, i) => i % 2 === 0), at.filter((_, i) => i % 2 === 1)]
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  }
  const drawn = sides(font.glyphToPath(glyph))
  for (const [i, side] of sides(value(face).face.outline(glyph)).entries())
    expect(Math.abs((drawn[i] ?? 0) - side)).toBeLessThan(3)
  expect(font.glyphHAdvance(glyph)).toBe(1000)

  expect((await pdfOf('Tea 茶 \u{20bb7} \u{20bb7}\n\u1780')).leftOut).toEqual([
    'The fonts here lack \u{20bb7} \u1780, so they show as empty boxes',
  ])
  const bold = boardOf([frame('b_a', 0, '茶 Tea'), { edit: 'restyleFrames', ids: ['b_a'], set: { bold: true } }])
  expect(value(await pdf(value(await sheetsOf(bold, {}, 'one')).sheets, 'Board', fonts)).leftOut).toEqual([
    'Bold and italic do not show on Chinese, Japanese, Korean and Tamil letters in a PDF',
  ])
  // An SVG has the words themselves, and a computer draws them with its own fonts.
  const svg = vector(boardOf([frame('b_a', 0, '茶 \u{20bb7}')]), { x: 0, y: 0, width: 200, height: 100 }, fonts)
  expect(value(svg).warnings).toEqual([])
})
