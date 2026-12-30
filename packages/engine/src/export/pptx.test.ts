import { expect, test } from 'vitest'
import { shapePath } from '../drawing/layout/shape-path.ts'
import { type BoardEdit, boards, isRefusal, loadFormulas, pptx, routes, sheetsOf } from '../index.ts'
import { labelMarks } from '../layout/label.ts'
import { attribute, childrenOf, type Element, elementsOf, textOf } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'
import {
  boardOf,
  every,
  fonts,
  frame,
  only,
  orders,
  png,
  sample,
  slideOf,
  unzip,
  value,
  written,
} from './export.testing.ts'

test('slides have shapes with text, tables, pictures and connectors that hold on to their shapes', async () => {
  const drawn = value(await sheetsOf(sample(), {}, 'frames')),
    files = unzip(value(await pptx(drawn.sheets, 'Plan & more', fonts)).bytes)
  const read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
  for (const name of files.keys()) if (/\.(?:xml|rels)$/.test(name)) read(name)
  expect([...files.keys()].filter((name) => name.startsWith('ppt/slides/slide'))).toHaveLength(3)
  const room = read('ppt/slides/slide1.xml'),
    shapes = every(room, 'p:sp')
  expect(shapes.map(textOf).filter((one) => one !== '')).toEqual(['Room', 'Ask <who> & why', 'Décide', 'then'])
  const idOf = (name: string) =>
    attribute(
      every(room, 'p:cNvPr').find((one) => attribute(one, 'name') === name),
      'id',
    )
  const first = every(room, 'p:cxnSp')[0]
  if (first === undefined) throw new Error('No connector')
  expect(every(first, 'a:stCxn')[0]?.attributes).toEqual({ id: idOf('Ask <who> & why'), idx: '3' })
  expect(every(first, 'a:endCxn')[0]?.attributes).toEqual({ id: idOf('Décide'), idx: '1' })
  expect(every(read('ppt/slides/slide2.xml'), 'a:tc').map(textOf)).toEqual(['City', 'East'])
  expect(every(read('ppt/slides/slide3.xml'), 'p:pic')).toHaveLength(1)
  expect(files.get('ppt/media/image1.png')?.equals(png(20, 10, false))).toBe(true)
})

test.each([
  ['a flow', 3, () => sample()],
  [
    'a line around a box between two others of the same height',
    2,
    () =>
      boardOf([
        ...[0, 200, 400].map((x) => frame(`b_${x}`, x, 'Box')),
        { edit: 'connectFrames', from: { id: 'b_0', side: 'right' }, to: { id: 'b_400', side: 'left' } },
        { edit: 'connectFrames', from: { id: 'b_0', side: 'bottom' }, to: { id: 'b_200', side: 'bottom' } },
        { ...frame('b_below', 0, 'Below'), y: 200 },
        { edit: 'connectFrames', from: { id: 'b_0', side: 'left' }, to: { id: 'b_below', side: 'left' } },
      ]),
  ],
])('a connector on a slide turns where it turns on the board: %s', async (_, sorts, made) => {
  const state = made(),
    area = { x: 0, y: 0, width: 1280, height: 720 }
  const files = unzip(value(await pptx([{ state, area, name: 'All', isHidden: false }], 'Plan', fonts)).bytes)
  const slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8')),
    lines = routes(state)
  if (isRefusal(lines)) throw new Error(lines.message)
  const kinds = new Set<string | undefined>()
  for (const [index, connector] of every(slide, 'p:cxnSp').entries()) {
    const n = (name: string, key: string) => Number(attribute(every(connector, name)[0], key) ?? 0) / 9525
    const place = every(connector, 'a:xfrm')[0],
      kind = attribute(every(connector, 'a:prstGeom')[0], 'prst')
    kinds.add(kind)
    const width = n('a:ext', 'cx'),
      height = n('a:ext', 'cy')
    const adjust = Object.fromEntries(
      childrenOf(every(connector, 'a:avLst')[0], 'a:gd').map((one) => [
        attribute(one, 'name') ?? '',
        Number(attribute(one, 'fmla')?.slice(4)),
      ]),
    )
    // The path that the standard gives for this shape, flipped and then turned around its middle.
    const path = value(shapePath(kind ?? '', width, height, adjust)).paths[0]?.path ?? ''
    const turned = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => {
      const u = (Number(x) - width / 2) * (attribute(place, 'flipH') === '1' ? -1 : 1),
        v = (Number(y) - height / 2) * (attribute(place, 'flipV') === '1' ? -1 : 1),
        isTurned = attribute(place, 'rot') === '5400000'
      return {
        x: Math.round(n('a:off', 'x') + width / 2 + (isTurned ? -v : u)),
        y: Math.round(n('a:off', 'y') + height / 2 + (isTurned ? u : v)),
      }
    })
    const corners = lines[index]?.points.filter((point, i, all) => {
      const a = all[i - 1],
        b = all[i + 1]
      return (
        a === undefined ||
        b === undefined ||
        (a.x === b.x) !== (a.x === point.x && b.x === point.x) ||
        (a.x !== b.x && a.y !== b.y)
      )
    })
    expect(turned).toEqual(corners?.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })))
  }
  expect(kinds.size).toBe(sorts)
})

test('a line to a branch of a mind map holds on to both, so that it follows when somebody moves one', async () => {
  const { slide } = await slideOf(
    boardOf([
      { ...frame('b_a', 0, 'Mind'), width: 200 },
      { edit: 'addBranch', id: 'b_a', parent: null, position: 0, label: 'One' },
      { edit: 'addBranch', id: 'b_a', parent: null, position: 1, label: 'Two' },
    ]),
  )
  const lines = every(slide, 'p:cxnSp')
  expect(lines.map((one) => only(one, 'a:prstGeom').prst)).toEqual(['straightConnector1', 'bentConnector3'])
  for (const line of lines) expect([every(line, 'a:stCxn').length, every(line, 'a:endCxn').length]).toEqual([1, 1])
})
test('the heads of a line are about as large on a slide as on the board', async () => {
  const headOn = async (far: number) => {
    const { slide } = await slideOf(
      boardOf([
        frame('b_a', 0, 'A'),
        frame('b_b', far, 'B'),
        { edit: 'connectFrames', from: { id: 'b_a' }, to: { id: 'b_b' } },
      ]),
    )
    return only(slide, 'a:tailEnd')
  }
  expect(await headOn(300)).toEqual({ type: 'triangle', w: 'lg', len: 'lg' })
  expect(await headOn(30_000)).toEqual({ type: 'triangle', w: 'sm', len: 'sm' })
})
test('a large board has a large slide, so that its words can be read and its heads are not too large', async () => {
  const deck = async (far: number) => {
    const drawn = value(await sheetsOf(boardOf([frame('b_a', 0, 'A'), frame('b_b', far, 'B')]), {}, 'one')),
      files = unzip(value(await pptx(drawn.sheets, 'Plan', fonts)).bytes),
      read = (name: string) => readXml(value(files.get(name)).toString('utf8'))
    const { cx, cy } = only(read('ppt/presentation.xml'), 'p:sldSz')
    return {
      cx: Number(cx),
      cy: Number(cy),
      letters: Number(every(read('ppt/slides/slide1.xml'), 'a:rPr')[0]?.attributes['sz']),
    }
  }
  expect(await deck(300)).toMatchObject({ cx: 12_192_000, cy: 6_858_000 })
  const large = await deck(4_000)
  expect(large.cx).toBeGreaterThan(24_000_000)
  expect(large.cx / large.cy).toBeCloseTo(16 / 9, 3)
  expect(large.letters).toBeGreaterThan(700)
  // PowerPoint opens no slide wider than 56 inches.
  expect((await deck(90_000)).cx).toBeLessThanOrEqual(51_206_400)
})
test('a message below its boxes does not hold on to them, or it would jump up when a box moves', async () => {
  let id = 0
  const session = boards.create('Talk', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      {
        edit: 'insertDiagram',
        kind: 'sequence',
        x: 0,
        y: 0,
        participants: [
          { key: 'A', label: 'Ann' },
          { key: 'B', label: 'Bob' },
        ],
        relations: [{ kind: 'message', from: 'A', to: 'B', label: 'Hello' }],
      },
    ]),
  )
  const { sheets } = value(await sheetsOf(value(session.reader), {}, 'one')),
    files = unzip(value(await pptx(sheets, 'Talk', fonts)).bytes)
  const slide = readXml(value(files.get('ppt/slides/slide1.xml')).toString('utf8')),
    message = value(
      every(slide, 'p:cxnSp').find((one) => attribute(value(every(one, 'p:cNvPr')[0]), 'name') === 'Hello'),
    )
  expect(every(message, 'a:stCxn')).toEqual([])
  expect(every(message, 'a:endCxn')).toEqual([])
})

test('a slide keeps how shapes, words, links and lines look', async () => {
  const state = boardOf([
    frame('b_a', 0, 'One\nTwo'),
    frame('b_b', 300, 'Cloud'),
    { ...frame('b_c', 600, 'Plan'), y: 200 },
    {
      edit: 'restyleFrames',
      ids: ['b_a'],
      set: {
        ...{ preset: 'cylinder', fill: '#ffc9c9', borderColour: '#e03131', borderWidth: 4, dash: 'dashed' },
        ...{ font: 'Cambria', align: 'right', verticalAlign: 'top', underline: true, strike: true, opacity: 0.5 },
      },
    },
    { edit: 'restyleFrames', ids: ['b_b'], set: { preset: 'callout', fill: 'none', dash: 'none', list: 'numbers' } },
    { edit: 'restyleFrames', ids: ['b_c'], set: { preset: 'section' } },
    { edit: 'linkFrame', id: 'b_b', link: 'https://example.com/?a=1&b=2' },
    {
      edit: 'connectFrames',
      from: { id: 'b_a', side: 'right' },
      to: { x: 200, y: 300 },
      ...{ label: 'maybe', colour: '#1971c2', width: 6, dash: 'dotted', fromHead: 'circle', toHead: 'diamondOpen' },
    },
    {
      edit: 'connectFrames',
      ...{ from: { x: 0, y: 400 }, to: { x: 200, y: 400 }, bends: [{ x: 100, y: 500 }], line: 'curved' },
    },
  ])
  const { slide, links, leftOut } = await slideOf(state),
    [cylinder, callout, section, title] = every(slide, 'p:sp').map((one) => value(one))
  if (cylinder === undefined || callout === undefined || section === undefined || title === undefined)
    throw new Error('Shapes are missing')

  expect(only(cylinder, 'a:prstGeom')).toEqual({ prst: 'can' })
  expect(every(cylinder, 'a:srgbClr').map((one) => attribute(one, 'val'))).toEqual([
    'FFC9C9',
    'E03131',
    '192738',
    '192738',
  ])
  expect(every(cylinder, 'a:alpha').map((one) => attribute(one, 'val'))).toEqual(Array(4).fill('50000'))
  expect(only(cylinder, 'a:prstDash')).toEqual({ val: 'dash' })
  expect(only(cylinder, 'a:bodyPr')).toMatchObject({ anchor: 't' })
  expect(only(cylinder, 'a:pPr')).toEqual({ algn: 'r' })
  expect(only(cylinder, 'a:rPr')).toMatchObject({ u: 'sng', strike: 'sngStrike' })
  expect(only(cylinder, 'a:latin')).toEqual({ typeface: 'Cambria' })

  expect(only(callout, 'a:gd')).toEqual({ name: 'adj2', fmla: 'val 75000' })
  expect(every(callout, 'a:srgbClr')).toHaveLength(1)
  expect(only(callout, 'a:buAutoNum')).toEqual({ type: 'arabicPeriod' })
  const link = only(callout, 'a:hlinkClick')['r:id']
  expect(every(links, 'Relationship').find((one) => attribute(one, 'Id') === link)?.attributes).toMatchObject({
    Target: 'https://example.com/?a=1&b=2',
    TargetMode: 'External',
  })

  expect(textOf(section)).toBe('')
  expect(textOf(title)).toBe('Plan')
  expect(Number(only(title, 'a:off').y)).toBeLessThan(Number(only(section, 'a:off').y))

  const line = value(every(slide, 'p:cxnSp')[0])
  expect(only(line, 'a:srgbClr')).toEqual({ val: '1971C2' })
  expect(only(line, 'a:headEnd')).toMatchObject({ type: 'oval' })
  expect(only(line, 'a:tailEnd')).toMatchObject({ type: 'diamond' })
  expect(only(line, 'a:prstDash')).toEqual({ val: 'sysDot' })
  expect([every(line, 'a:stCxn').length, every(line, 'a:endCxn').length]).toEqual([1, 0])
  expect(every(slide, 'a:cubicBezTo')).toHaveLength(2)
  expect(leftOut).toEqual(['The hollow head of a line is filled in PowerPoint'])
})

test('a slide keeps words that look different, links in a text and the colours of code', async () => {
  const { slide, links, leftOut } = await slideOf(boardOf(written)),
    [text, code] = every(slide, 'p:sp').map((one) => value(one))
  const runs = (shape: Element | undefined) =>
    every(value(shape), 'a:r').map((one) => {
      const { b, i, u, strike } = only(one, 'a:rPr')
      return [
        textOf(one),
        only(one, 'a:srgbClr').val,
        [b === '1' && 'b', i === '1' && 'i', u && 'u', strike && 's'].filter(Boolean).join(''),
      ]
    })
  expect(runs(text)).toEqual([
    ['Ship ', '192738', ''],
    ['now', 'C22F2F', 'b'],
    ['as in ', '192738', ''],
    ['the plan', '1F5EFF', 'u'],
    [' or ', '192738', 'iu'],
    ['not', '192738', 's'],
  ])
  // The empty line between them is as high as the others.
  expect(only(value(text), 'a:endParaRPr').sz).toBe(only(value(text), 'a:rPr').sz)
  const link = only(value(text), 'a:hlinkClick')['r:id']
  expect(every(links, 'Relationship').find((one) => attribute(one, 'Id') === link)?.attributes).toMatchObject({
    Target: 'https://example.com/plan',
    TargetMode: 'External',
  })

  expect(runs(code).map(([says, colour]) => [says, colour])).toEqual([
    ['if', '7A3FF2'],
    [' (a) {', '192738'],
    ['    ', '192738'],
    ['return', '7A3FF2'],
    [' ', '192738'],
    ['1', 'B25E09'],
    ['}', '192738'],
  ])
  expect(only(value(code), 'a:latin')).toEqual({ typeface: 'Courier New' })
  expect(only(value(code), 'a:bodyPr').anchor).toBe('t')
  expect(only(value(code), 'a:pPr')).toEqual({ algn: 'l' })
  expect(every(slide, 'a:t').map(textOf)).toContain('JavaScript')
  expect(leftOut).toEqual([])
})

test('tags and reactions are on a slide as shapes over their frame, and turn with it', async () => {
  const { slide, leftOut } = await slideOf(
      boardOf([
        { ...frame('b_a', 0, 'Idea'), width: 200, height: 160 },
        { edit: 'restyleFrames', ids: ['b_a'], set: { degrees: 30 } },
        { edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'Risk', colour: '#c22f2f' }] },
        { edit: 'reactToFrame', id: 'b_a', emoji: '👍', on: true },
      ]),
    ),
    group = value(every(slide, 'p:grpSp')[0])
  expect(every(group, 'a:t').map(textOf)).toEqual(['Risk', '👍', '1'])
  expect(every(group, 'a:srgbClr').map((one) => attribute(one, 'val'))).toContain('C22F2F')
  expect(only(group, 'a:xfrm').rot).toBe(only(slide, 'a:xfrm').rot)
  // The label makes room for the tags, as it does on the board.
  const { tIns, bIns } = only(slide, 'a:bodyPr')
  expect(Number(bIns)).toBeGreaterThan(2 * Number(tIns))
  expect(leftOut).toEqual(['Tags and reactions are shapes of their own in PowerPoint'])
})

test('a turned chart is turned on a slide too, and nothing says otherwise', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([
      ...orders,
      { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'bar', labels: 'c_0', values: 'c_1' },
      { edit: 'restyleFrames', ids: ['b_chart'], set: { degrees: 20 } },
    ]),
  )
  expect(
    every(slide, 'p:grpSpPr')
      .flatMap((one) => every(one, 'a:xfrm'))
      .map((one) => attribute(one, 'rot')),
  ).toContain('1200000')
  expect(leftOut.join()).not.toContain('stands straight')
})

test('a slide breaks the lines of letters that our fonts do not have, and keeps the bold words in them', async () => {
  const state = boardOf([
    { ...frame('b_a', 0, ''), width: 160, height: 200 },
    {
      edit: 'writeFrame',
      id: 'b_a',
      runs: [{ text: '我们需要在下个季度' }, { text: '之前完成新产品的设计', bold: true }, { text: '\n好' }],
    },
  ])
  const shown = labelMarks(value([...state.frames.values()][0]), fonts).marks
  const { slide } = await slideOf(state),
    parts = every(slide, 'a:p').flatMap(elementsOf)
  expect(every(slide, 'a:p')).toHaveLength(2)
  expect(parts.filter(({ name }) => name === 'a:br')).toHaveLength(new Set(shown.map(({ at }) => at.y)).size - 2)
  const bold = every(slide, 'a:r').filter((one) => only(one, 'a:rPr').b === '1')
  expect(bold.map(textOf).join('')).toBe('之前完成新产品的设计')
})

test('an address that is not written as addresses are does not spoil a PowerPoint file', async () => {
  const state = boardOf([
    frame('b_a', 0, 'Broken'),
    { edit: 'linkFrame', id: 'b_a', link: 'https://example.com:99999/' },
    frame('b_b', 300, 'Odd'),
    { edit: 'linkFrame', id: 'b_b', link: 'https://example.com/a">b' },
  ])
  const { links, leftOut } = await slideOf(state),
    targets = every(links, 'Relationship').flatMap((one) => attribute(one, 'Target') ?? [])
  expect(targets).toContain('https://example.com/a%22%3Eb')
  expect(targets.join()).not.toContain('99999')
  expect(leftOut).toContain('A link does not work in PowerPoint')
})

test('a flipped shape is flipped on a slide too, its words stay upright, and lines hold on to it', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([
      { ...frame('b_a', 0, 'Go'), width: 100, height: 60 },
      { edit: 'restyleFrames', ids: ['b_a'], set: { preset: 'arrowRight' } },
      { ...frame('b_b', 300, 'Down'), width: 100, height: 100 },
      { edit: 'restyleFrames', ids: ['b_b'], set: { preset: 'triangle' } },
      { edit: 'connectFrames', from: { id: 'b_a', side: 'left' }, to: { id: 'b_b', side: 'bottom' } },
      { edit: 'flipFrames', ids: ['b_a'], axis: 'x' },
      { edit: 'flipFrames', ids: ['b_b'], axis: 'y' },
    ]),
  )
  const shapes = every(slide, 'p:sp').map((one) => ({
    flips: every(one, 'a:xfrm').map((at) => [attribute(at, 'flipH'), attribute(at, 'flipV')]),
    says: every(one, 'a:t').map(textOf).join(''),
  }))
  expect(shapes).toEqual([
    { flips: [['1', undefined]], says: 'Go' },
    { flips: [[undefined, '1']], says: '' },
    { flips: [[undefined, undefined]], says: 'Down' },
  ])
  expect(['a:stCxn', 'a:endCxn'].map((name) => every(slide, name).length)).toEqual([1, 1])
  expect(leftOut).toEqual([])
})

test('a formula is one shape of curves on a slide, and its LaTeX is what a screen reader says', async () => {
  await loadFormulas()
  const { slide, leftOut } = await slideOf(boardOf([{ edit: 'addFormula', source: '\\frac{a}{b}', x: 0, y: 0 }]))
  const [shape] = every(slide, 'p:sp').filter((one) => every(one, 'a:custGeom').length > 0)
  expect(attribute(value(every(value(shape), 'p:cNvPr')[0]), 'descr')).toBe('\\frac{a}{b}')
  // Two letters and the bar between them.
  expect(every(value(shape), 'a:path')).toHaveLength(3)
  expect(leftOut).toEqual([])
})

test('lines that share a side of a frame stay fastened to it in PowerPoint', async () => {
  const state = boardOf([
    frame('b_1', 0, 'Draft'),
    { ...frame('b_2', 300, 'Review'), y: 300 } as BoardEdit,
    { ...frame('b_3', 600, 'Ship') } as BoardEdit,
    { edit: 'connectFrames', from: { id: 'b_1' }, to: { id: 'b_3' }, label: '' },
    { edit: 'connectFrames', from: { id: 'b_1' }, to: { id: 'b_3' }, label: 'yes' },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'a:stCxn')).toHaveLength(2)
  expect(every(slide, 'a:endCxn')).toHaveLength(2)
})

test('the lines of a mind map hold on to its branches in PowerPoint, so that they move along', async () => {
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'One', branch: 'n_1' },
    { edit: 'addBranch', id: 'b_1', parent: 'n_1', position: 0, label: 'Two', branch: 'n_2' },
  ])
  const { slide } = await slideOf(state),
    idOf = (name: string) =>
      attribute(value(every(slide, 'p:cNvPr').find((one) => attribute(one, 'name') === name)), 'id')
  expect(every(slide, 'a:stCxn').map(({ attributes }) => attributes)).toEqual([
    { id: idOf('Map'), idx: '3' },
    { id: idOf('One'), idx: '3' },
  ])
  expect(every(slide, 'a:endCxn').map(({ attributes }) => attributes)).toEqual([
    { id: idOf('One'), idx: '1' },
    { id: idOf('Two'), idx: '1' },
  ])
})

test('a folded mind map with curves that grows to the left is that in PowerPoint too', async () => {
  const add = (branch: string, parent: string | null, label: string) =>
    ({ edit: 'addBranch', id: 'b_1', parent, position: 0, label, branch }) as const
  const state = boardOf([
    { ...frame('b_1', 0, 'Map') },
    ...[add('n_1', null, 'One'), add('n_2', 'n_1', 'Two'), add('n_3', 'n_2', 'Three')],
    { edit: 'setMindMap', id: 'b_1', layout: 'left', line: 'curved' },
    { edit: 'styleBranch', id: 'b_1', branch: 'n_2', collapsed: true, colour: '#c22f2f', bold: true },
  ])
  const { slide } = await slideOf(state)
  expect(every(slide, 'p:sp').map((one) => every(one, 'a:t').map(textOf).join(''))).toEqual(['Map', 'One', 'Two', '1'])
  expect(every(slide, 'p:cxnSp').map((one) => only(one, 'a:prstGeom')['prst'])).toEqual([
    'curvedConnector3',
    'curvedConnector3',
  ])
  expect(every(slide, 'a:stCxn').map(({ attributes }) => attributes['idx'])).toEqual(['1', '1'])
  expect(every(slide, 'a:endCxn').map(({ attributes }) => attributes['idx'])).toEqual(['3', '3'])
  expect(
    every(slide, 'p:sp').filter((one) => every(one, 'a:rPr').some(({ attributes }) => attributes['b'] === '1')),
  ).toHaveLength(1)
})
