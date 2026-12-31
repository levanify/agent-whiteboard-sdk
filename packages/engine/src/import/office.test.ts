import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { zip } from '../export/zip.ts'
import {
  besideAll,
  boards,
  type FontBook,
  inserting,
  isRefusal,
  loadFonts,
  nextSlide,
  type OfficeWish,
  officeContents,
  pptx,
  type Refusal,
  readOffice,
  sheetsOf,
} from '../index.ts'
import { fromBase64 } from '../xml/base64.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { box, packed, paragraph, presentation, wordDocument, words, workbook, xy } from './office/made-files.ts'
import { Zip } from './office/unzip.ts'
import { readOffice as readOfficeUntil } from './office.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
const why = (result: unknown): string => (isRefusal(result) ? result.message : 'It was read')
let id = 0
const next = () => `n${++id}`
const read = (bytes: Uint8Array, wish: OfficeWish = {}) =>
  readOffice(bytes, wish, { fonts, next, picture: async (picture) => picture })
function open() {
  const session = boards.create('Plan', {
    context: () => ({ ids: { next }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
  })
  const reader = () => value(session.reader)
  value(
    session.edit([{ edit: 'addFrame', id: 'b_old', x: 0, y: 20, width: 100, height: 80, label: 'Old', clip: true }]),
  )
  return { session, reader }
}
/** Two dots across and one down. */
const png = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DwHwgYAAsAAv8B/6l1AAAAAElFTkSuQmCC',
)
const line = (form: string, x: number, y: number, width: number, height: number, holds = '') =>
  `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="50" name="L"/><p:cNvCxnSpPr>${holds}</p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm>${xy(x, y, width, height)}</a:xfrm><a:prstGeom prst="${form}"/><a:ln w="19050"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:prstDash val="dash"/><a:tailEnd type="oval"/></a:ln></p:spPr></p:cxnSp>`

test('slides become sections with shapes, text, lines, notes and an order, in one step that can be undone', async () => {
  const file = await presentation([
    {
      shapes: `<p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/>${words('Our plan')}</p:sp>${box(3, 'A', 100, 200, 120, 60, undefined, { form: 'roundRect', body: words('Ask', 'sz="1200" b="1"') })}${box(4, 'B', 400, 200, 100, 60, undefined, { form: 'flowChartDecision' })}${line('bentConnector3', 220, 230, 180, 0, '<a:stCxn id="3" idx="3"/><a:endCxn id="4" idx="1"/>')}`,
      notes: 'Say hello\nThen begin',
    },
    { shapes: box(2, 'Secret', 0, 0, 10, 10), isHidden: true },
    { shapes: box(2, 'C', 10, 10, 50, 50, undefined, { about: 'rot="2700000"' }) },
  ])
  const { session, reader } = open(),
    before = [...reader().frames.values()],
    made = value(await read(file, { from: nextSlide(reader()) }))
  expect(made.kind).toBe('pptx')
  expect(made.leftOut).toEqual(['1 hidden slide is not here. Choose them to have them too'])
  const at = besideAll(reader())
  value(session.edit(inserting(made, at.x, at.y)))

  const frames = [...reader().frames.values()],
    slides = frames.filter((frame) => frame.style?.preset === 'section'),
    named = (label: string) => value(frames.findLast((frame) => frame.label === label))
  expect(slides).toMatchObject([
    {
      ...{ label: 'Our plan', width: 960, height: 540, slide: 1, speakerNotes: 'Say hello\nThen begin' },
      style: { fill: '#eeeeee' },
    },
    { label: 'Slide 3', slide: 2, style: { fill: '#eeeeee' } },
  ])
  const inside = frames.filter((frame) => frame.parent === slides[0]?.id)
  // The bar of the master lies under everything else.
  expect(inside[0]).toMatchObject({ y: 520, height: 20, style: { fill: '#4472c4', dash: 'none' } })
  // The title has its place from the layout and its look from the master.
  expect(named('Our plan')).toMatchObject({
    parent: slides[0]?.id,
    style: { ...{ preset: 'text', size: 40, bold: true, font: 'Cambria' }, align: 'center', verticalAlign: 'middle' },
  })
  expect(named('Ask')).toMatchObject({
    ...{ x: 100, y: 200, width: 120, height: 60 },
    style: { preset: 'rounded', fill: '#ffdd66', size: 16, bold: true, font: 'Calibri', colour: '#111111' },
  })
  const decision = value(inside.find((frame) => frame.style?.preset === 'diamond'))
  expect(frames.at(-1)).toMatchObject({ parent: slides[1]?.id, width: 50, style: { preset: 'rect', degrees: 45 } })
  expect([...reader().edges.values()]).toMatchObject([
    {
      from: { id: named('Ask').id, side: 'right' },
      to: { id: decision.id, side: 'left' },
      ...{ line: 'elbow', colour: '#c00000', width: 2, dash: 'dashed', fromHead: 'none', toHead: 'circle' },
    },
  ])

  value(session.undo())
  expect([...reader().frames.values()]).toEqual(before)
  expect(reader().edges.size).toBe(0)
})

test('a slide keeps groups, pictures, tables and the numbers of its charts', async () => {
  const cell = (text: string, about = '') =>
      `<a:tc><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr>${about}</a:tcPr></a:tc>`,
    graphic = (inside: string) =>
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="G"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${xy(500, 100, 300, 200)}</p:xfrm><a:graphic><a:graphicData>${inside}</a:graphicData></a:graphic></p:graphicFrame>`,
    points = (texts: readonly string[]) => texts.map((text, i) => `<c:pt idx="${i}"><c:v>${text}</c:v></c:pt>`).join('')
  const file = await presentation(
    [
      {
        shapes: `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr><a:xfrm>${xy(100, 100, 200, 100)}<a:chOff x="0" y="0"/><a:chExt cx="952500" cy="476250"/></a:xfrm></p:grpSpPr>${box(2, 'A', 0, 0, 50, 50)}${box(3, 'B', 50, 0, 50, 50)}</p:grpSp>
<p:pic><p:nvPicPr><p:cNvPr id="4" name="P" descr="Two dots"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="pic"/><a:srcRect r="50000"/></p:blipFill><p:spPr><a:xfrm>${xy(10, 10, 80, 80)}</a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>
<p:pic><p:nvPicPr><p:cNvPr id="5" name="Q"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:link="far"/></p:blipFill><p:spPr><a:xfrm>${xy(10, 10, 80, 80)}</a:xfrm></p:spPr></p:pic>
${graphic(`<a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="952500"/><a:gridCol w="1905000"/></a:tblGrid><a:tr h="381000">${cell('City')}${cell('People')}</a:tr><a:tr h="381000">${cell('Oslo', '<a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill>')}${cell('700000')}</a:tr></a:tbl>`)}
${graphic('<c:chart r:id="chart"/>')}${graphic('<p:oleObj/>')}`,
      },
    ],
    {
      'ppt/media/a.png': png,
      'ppt/charts/c.xml': `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:barDir val="bar"/><c:ser><c:tx><c:v>Sold</c:v></c:tx><c:cat>${points(['May', 'June'])}</c:cat><c:val>${points(['3', '4.5'])}</c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`,
    },
    [
      ['ppt/slides/s1.xml', 'pic', 'image', 'ppt/media/a.png'],
      ['ppt/slides/s1.xml', 'far', 'image', 'http://127.0.0.1:9/far.png', true],
      ['ppt/slides/s1.xml', 'chart', 'chart', 'ppt/charts/c.xml'],
    ],
  )
  const { frames, leftOut } = value(await read(file)),
    grouped = frames.filter((frame) => frame.group !== undefined)
  expect(grouped).toMatchObject([
    { x: 100, y: 100, width: 100, height: 100 },
    { x: 200, y: 100, width: 100, height: 100 },
  ])
  expect(new Set(grouped.map(({ group }) => group)).size).toBe(1)
  expect(frames.find((frame) => frame.artwork !== undefined)).toMatchObject({
    artwork: { kind: 'picture', across: 2, crop: { x: 0, y: 0, width: 1, height: 1 }, alt: 'Two dots' },
  })
  const [table, chart] = frames.flatMap(({ matrix }) => (matrix === undefined ? [] : [matrix]))
  expect(table).toMatchObject({
    heading: false,
    columns: [
      { label: 'City', width: 100 },
      { label: 'People', width: 200 },
    ],
    rows: [
      { cells: ['City', 'People'], looks: [{ bold: true }, { bold: true }] },
      { height: 40, cells: ['Oslo', 700000], looks: [{ fill: '#ddeeff' }, { align: 'left' }] },
    ],
  })
  expect(chart).toMatchObject({
    columns: [{ label: 'Name' }, { label: 'Sold' }],
    rows: [{ cells: ['May', 3] }, { cells: ['June', 4.5] }],
    plot: { kind: 'bar', labels: 'c_1', values: ['c_2'] },
  })
  expect(leftOut).toEqual([
    'A picture that is not in the file but on another computer. It was not fetched',
    'Text in a table has the size and the colour that all tables of a board have',
    'An object of another program became an empty box',
  ])
})

test('a text keeps its lists and links and says what of its look one frame cannot have', async () => {
  const text = `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:buChar char="-"/></a:pPr><a:r><a:rPr sz="1800"/><a:t>Read the </a:t></a:r><a:r><a:rPr sz="1800" i="1"><a:hlinkClick r:id="web"/></a:rPr><a:t>guide</a:t></a:r></a:p><a:p><a:pPr><a:buChar char="-"/></a:pPr><a:r><a:rPr sz="900"/><a:t>small</a:t></a:r><a:r><a:rPr sz="1800"><a:hlinkClick r:id="bad"/></a:rPr><a:t>!</a:t></a:r></a:p></p:txBody>`
  const file = await presentation([{ shapes: box(2, 'A', 0, 0, 200, 90, '<a:noFill/>', { body: text }) }], {}, [
    ['ppt/slides/s1.xml', 'web', 'hyperlink', 'https://example.com/guide', true],
    ['ppt/slides/s1.xml', 'bad', 'hyperlink', 'javascript:alert(1)', true],
  ])
  const { frames, leftOut } = value(await read(file)),
    label = value(frames.find((frame) => frame.label.startsWith('Read')))
  expect(label).toMatchObject({
    label: 'Read the guide\nsmall!',
    style: { preset: 'text', size: 24, list: 'bullets', align: 'left' },
    runs: [
      { text: 'Read the ' },
      { text: 'guide', italic: true, link: 'https://example.com/guide' },
      { text: '\nsmall!' },
    ],
  })
  expect(leftOut).toEqual([
    'A link that is not a web or mail address',
    'Letters of different sizes in one text became one size',
  ])
})

test('what our own export writes for PowerPoint comes back as it was', async () => {
  const { session, reader } = open(),
    plain = { clip: true, locked: false },
    look = { colour: '#192738', size: 14, italic: false, fill: '#ffffff' }
  value(
    session.edit([
      {
        edit: 'insertFrames',
        ...{ x: 0, y: 200, connectors: [] },
        frames: [
          {
            ...{ ...plain, id: 'b_s', parent: null, x: 0, y: 200, width: 960, height: 540, label: 'Start' },
            style: { ...look, preset: 'section', bold: true },
          },
          { ...plain, id: 'b_a', parent: 'b_s', x: 50, y: 50, width: 160, height: 80, label: 'One' },
          { ...plain, id: 'b_c', parent: 'b_s', x: 400, y: 50, width: 160, height: 80, label: 'Two' },
        ],
      },
      { edit: 'connectFrames', id: 'e_1', from: { id: 'b_a', side: 'right' }, to: { id: 'b_c', side: 'left' } },
    ]),
  )
  const { sheets } = value(await sheetsOf(reader(), { ids: ['b_s'] }, 'frames')),
    file = value(await pptx(sheets, 'Plan', fonts)),
    { frames, connectors } = value(await read(file.bytes))
  const [one, two] = ['One', 'Two'].map((label) => value(frames.find((frame) => frame.label === label)))
  expect((two?.x ?? 0) - (one?.x ?? 0)).toBeCloseTo((350 * (one?.width ?? 0)) / 159, 0)
  expect(one?.style).toMatchObject({ preset: 'rect', fill: '#ffffff', align: 'center', verticalAlign: 'middle' })
  expect(connectors).toMatchObject([
    { from: { id: one?.id, side: 'right' }, to: { id: two?.id, side: 'left' }, toHead: 'triangle' },
  ])
})
test('a board with a pattern behind it and a kanban keeps its light ground and its small corners there and back', async () => {
  const { session, reader } = open()
  value(
    session.edit([
      { edit: 'setBackground', colour: '#fbf7ec', pattern: 'squares' },
      { edit: 'addKanban', id: 'b_k', x: 0, y: 200, title: 'Launch', columns: ['To do', 'Done'] },
    ]),
  )
  const { sheets } = value(await sheetsOf(reader(), { ids: ['b_k'] }, 'frames')),
    file = value(await pptx(sheets, 'Plan', fonts)),
    xml = textOfBytes(value(await new Zip(file.bytes).read('ppt/slides/slide1.xml')))
  // PowerPoint takes only whole numbers here.
  expect(xml.match(/fmla="[^"]*"/g)?.filter((one) => one.includes('.'))).toEqual([])
  const { frames } = value(await read(file.bytes)),
    look = (label: string) => value(frames.find((frame) => frame.label === label)).style
  expect(look('Slide 1')?.fill).toBe('#fbf7ec')
  const board = frames.filter(({ style }) => style?.outline !== undefined)
  expect(board.length).toBeGreaterThanOrEqual(3)
})

const c = (at: string, type: string, inside: string, look = 0) => `<c r="${at}" t="${type}" s="${look}">${inside}</c>`
const v = (said: string | number) => `<v>${said}</v>`
const sales = `<row r="2">${c('B2', 's', v(0))}${c('C2', 's', v(1))}${c('D2', 'inlineStr', '<is><t>When</t></is>')}</row>
<row r="3">${c('B3', 's', v(2), 3)}${c('C3', 'n', v(0.30000000000000004), 2)}${c('D3', 'n', v(46082), 1)}</row>
<row r="4" hidden="1">${c('B4', 's', v(0))}</row>
<row r="5">${c('B5', 'b', v(1))}${c('C5', 'n', `<f>SUM(C3:C4)</f>${v(12)}`)}${c('D5', 'n', '<f>NOW()</f>')}</row>`

test('a sheet becomes a table with its headings, numbers, days and results of formulas', async () => {
  const file = await workbook(
    { Notes: '', Sales: sales },
    {
      strings: ['<t>City</t>', '<t>Sum</t>', '<r><t>Os</t></r><r><t>lo</t></r><rPh sb="0" eb="1"><t>no</t></rPh>'],
      hidden: 'Notes',
    },
  )
  expect(await officeContents(file)).toEqual({
    kind: 'xlsx',
    sheets: [
      { name: 'Notes', isHidden: true },
      { name: 'Sales', isHidden: false },
    ],
  })
  const { frames, leftOut } = value(await read(file))
  expect(frames).toMatchObject([
    {
      label: 'Sales',
      matrix: {
        columns: [{ label: 'City' }, { label: 'Sum' }, { label: 'When' }],
        rows: [
          { cells: ['Oslo', 0.3, '2026-03-01'], looks: [{ fill: '#ffee00', bold: true }] },
          { cells: ['TRUE', 12, null] },
        ],
      },
    },
  ])
  expect(leftOut).toEqual([
    'A hidden row',
    'A number has no currency, percent or other sign of its own',
    'A formula became its last result',
    'A formula that was never worked out is an empty cell. Open the file in its own program and save it',
  ])
  // A range takes only these cells, and here numbers are in the first row, so that it is no heading.
  expect(value(await read(file, { sheet: 'Sales', range: 'c3:c5' })).frames[0]?.matrix).toMatchObject({
    heading: false,
    rows: [{ cells: [0.3] }, { cells: [12] }],
  })
  expect(why(await read(file, { sheet: 'Costs' }))).toBe('There is no sheet Costs. This file has Notes, Sales')
  expect(why(await read(file, { range: 'first' }))).toBe('Write the cells as A1:D20')
  expect(why(await read(file, { sheet: 'Notes' }))).toBe('There is nothing in these cells')
})

test('of a sheet with 100,000 rows a table takes what it can hold and says so', async () => {
  const rows = Array.from({ length: 100_000 }, (_, i) => `<row r="${i + 1}">${c(`A${i + 1}`, 'n', v(i))}</row>`).join(
    '',
  )
  const { frames, leftOut } = value(await read(await workbook({ Long: rows })))
  expect(frames[0]?.matrix?.rows).toHaveLength(256)
  expect(leftOut).toEqual(['Only the first 256 of 100000 rows are here, because a table holds no more'])
})

test('a document becomes texts, lists, pictures and tables in columns', async () => {
  const picture = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr id="1" name="P" descr="Dots"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="pic"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
    td = (text: string, about = '') => `<w:tc><w:tcPr>${about}</w:tcPr>${paragraph(text)}</w:tc>`,
    list = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
    title = '<w:pStyle w:val="Heading1"/>'
  const file = await wordDocument(
    `${paragraph('Why', title)}${paragraph('First.')}<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink r:id="web"><w:r><w:rPr><w:b/></w:rPr><w:t>this</w:t></w:r></w:hyperlink><w:del><w:r><w:delText>old</w:delText></w:r></w:del></w:p>${paragraph('one', list)}${paragraph('two', list)}${picture}
${paragraph('How', title)}<w:tbl><w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr>${td('Who', '<w:shd w:fill="FFF2CC"/>')}${td('Age')}</w:tr><w:tr>${td('Ann')}${td('41')}</w:tr></w:tbl>`,
    { 'word/media/a.png': png },
    [
      ['word/document.xml', 'pic', 'image', 'word/media/a.png'],
      ['word/document.xml', 'web', 'hyperlink', 'https://example.com', true],
    ],
  )
  const { session, reader } = open(),
    before = [...reader().frames.values()],
    made = value(await read(file))
  value(session.edit(inserting(made, 0, 0)))
  expect(made.frames).toMatchObject([
    { label: 'Why', x: 0, y: 0, width: 640, style: { preset: 'text', size: 24, bold: true } },
    {
      label: 'First.\nSee this',
      x: 0,
      style: { size: 16, bold: false },
      runs: [{ text: 'First.\nSee ' }, { text: 'this', bold: true, link: 'https://example.com' }],
    },
    { label: 'one\ntwo', x: 0, style: { list: 'bullets' } },
    { x: 0, width: 200, height: 100, artwork: { kind: 'picture', alt: 'Dots' } },
    { label: 'How', x: 720, y: 0 },
    {
      x: 720,
      matrix: {
        columns: [{ width: 100 }, { width: 200 }],
        rows: [{ cells: ['Who', 'Age'], looks: [{ fill: '#fff2cc' }] }, { cells: ['Ann', 41] }],
      },
    },
  ])
  // Nothing lies on anything else.
  for (const [i, one] of made.frames.entries())
    for (const other of made.frames.slice(i + 1))
      expect(one.x !== other.x || one.y + one.height <= other.y || other.y + other.height <= one.y).toBe(true)
  expect(made.leftOut).toContain('Words that a tracked change took away')
  value(session.undo())
  expect([...reader().frames.values()]).toEqual(before)
})

test('files that are broken, locked, old or made to do harm get a clear answer', async () => {
  const good = await workbook({ A: `<row>${c('A1', 'n', v(1))}</row>` })
  expect(why(await read(bytesOfText('Hello')))).toBe(
    'This is not a Word, Excel or PowerPoint file. The text of a table goes in as CSV',
  )
  expect(why(await read(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0, 0)))).toMatch(/password.*before 2007/)
  expect(why(await read(good.subarray(0, good.length - 40)))).toMatch(/damaged/)
  expect(why(await read(await zip([{ name: 'a.txt', bytes: bytesOfText('x') }])))).toMatch(/not a Word/)

  const locked = good.slice()
  for (let i = 0; i < locked.length - 4; i++)
    if (locked[i] === 0x50 && locked[i + 1] === 0x4b && locked[i + 2] === 1 && locked[i + 3] === 2)
      locked[i + 8] = (locked[i + 8] ?? 0) | 1
  expect(why(await read(locked))).toBe('This file has a password. Save it without one first')

  // One part that says it is small and is not, and one that says the truth and is too large.
  const heavy = new Uint8Array(70 * 1024 * 1024),
    bomb = await packed('word', 'word/document.xml', { 'word/document.xml': heavy }, [])
  expect(bomb.length).toBeLessThan(200_000)
  expect(why(await read(bomb))).toMatch(/too large/)
  const view = new DataView(bomb.buffer)
  for (let i = 0; i < bomb.length - 28; i++)
    if (view.getUint32(i, true) === 0x02014b50 && view.getUint32(i + 24, true) === heavy.length)
      view.setUint32(i + 24, 1_000, true)
  expect(why(await read(bomb))).toMatch(/damaged/)

  const deep = `${'<w:sdt><w:sdtContent>'.repeat(5_000)}${'</w:sdtContent></w:sdt>'.repeat(5_000)}`
  expect(why(await read(await wordDocument(deep)))).toMatch(/damaged/)
  const defined = await packed(
    'word',
    'word/document.xml',
    { 'word/document.xml': '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><w:document>&a;</w:document>' },
    [],
  )
  expect(why(await read(defined))).toMatch(/damaged/)
  // Rows that never end would take a slow reader hours.
  const open = await workbook({ A: '<row '.repeat(200_000) })
  expect(why(await read(open))).toBe('There is nothing in these cells')
})

test('reading stops after 15 seconds, wherever it is, and says so', async () => {
  const file = await presentation([{ shapes: box(2, 'A', 0, 0, 90, 60) }, { shapes: box(2, 'B', 0, 0, 90, 60) }])
  const readFor = async (seconds: number, looks: number) => {
    let count = 0
    return readOfficeUntil(
      file,
      {},
      { fonts, next, picture: async (picture) => picture, now: () => (++count > looks ? seconds * 1_000 : 0) },
    )
  }
  expect(await readFor(15, 1)).toMatchObject({ kind: 'pptx' })
  const said = await Promise.all(Array.from({ length: 12 }, (_, looks) => readFor(16, looks + 1)))
  for (const one of said) expect(why(one)).toBe('This file takes longer than 15 seconds to read. Choose less of it')
})
test('a part cannot be reached outside of the file, and one that points to itself does not go on for ever', async () => {
  const outside = await packed('word', 'word/document.xml', { 'word/document.xml': '<w:document/>' }, [
    ['word/document.xml', 'sty', 'styles', '../../../../etc/passwd'],
  ])
  expect(why(await read(outside))).toBe('There is no text in this file')
  const round = await wordDocument(paragraph('Round', '<w:pStyle w:val="Loop"/>'), {
    'word/styles.xml':
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:styleId="Loop"><w:basedOn w:val="Loop"/></w:style></w:styles>',
  })
  expect(value(await read(round)).frames).toMatchObject([{ label: 'Round' }])
})
