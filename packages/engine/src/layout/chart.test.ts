import { expect, test } from 'vitest'
import { type BoardEdit, boards, chartIn, describeBoard, isRefusal, type Refusal, scene } from '../index.ts'
import { numberText } from './number-text.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const rows = [
  ['Mon', 12, 4, 1],
  ['Tue', -6, 5, 2],
  ['Wed', null, 6, 3],
  ['Thu', 'closed', 7, 4],
  ['Fri', 9, 8, 5],
].map((cells, at) => ({ id: `r_${at + 1}`, height: 30, cells }))
const columns = ['Day', 'Orders', 'Returns', 'Week'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 90 }))
function sample(chart: Omit<Extract<BoardEdit, { edit: 'addChart' }>, 'edit' | 'table' | 'id'>) {
  let id = 0
  const session = boards.create('Data', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_t', label: 'Week', x: 10, y: 20, width: 360, height: 178, clip: true },
      { edit: 'setBoardTable', id: 'b_t', columns, rows },
    ]),
  )
  value(session.edit([{ edit: 'addChart', id: 'b_c', table: 'b_t', ...chart }]))
  const drawn = () => {
    const frame = scene(session.reader).find(({ id }) => String(id) === 'b_c'),
      chart = frame && chartIn(frame)
    if (chart === undefined) throw new Error('No chart')
    return { ...chart, says: chart.marks.flatMap((mark) => mark.text ?? []) }
  }
  return { session, drawn }
}

test('a chart follows its table, through undo as well', () => {
  const { session, drawn } = sample({ kind: 'column', values: ['c_2'] })
  const bars = () => drawn().spots.map((spot) => spot.says)
  expect(bars()).toEqual(['Mon, Orders 12', 'Tue, Orders -6', 'Fri, Orders 9'])
  value(session.edit([{ edit: 'setBoardCell', id: 'b_t', row: 'r_3', column: 'c_2', value: 20 }]))
  expect(bars()).toContain('Wed, Orders 20')
  value(session.undo())
  expect(bars()).not.toContain('Wed, Orders 20')
})

test('empty cells are gaps and not zeros, and text is said to be left out', () => {
  const { drawn } = sample({ kind: 'line', values: ['c_2'] })
  const { marks, says } = drawn()
  expect(marks.filter(({ tag }) => tag === 'circle')).toHaveLength(3)
  expect(marks.filter(({ tag }) => tag === 'polyline')).toHaveLength(1)
  expect(says).toContain('1 cell with text instead of a number is left out')
})

test('several series get their own colours, a legend and their names at the ends', () => {
  const { marks, says } = sample({ kind: 'line', values: ['c_3', 'c_4'] }).drawn()
  const strokes = marks.filter(({ tag }) => tag === 'polyline').map(({ at }) => at['stroke'])
  expect(new Set(strokes).size).toBe(2)
  expect(says.filter((text) => text === 'Returns')).toHaveLength(2)
  const quiet = sample({ kind: 'column', values: ['c_3', 'c_4'], legend: false }).drawn()
  expect(quiet.says).not.toContain('Returns')
})

test('a pie says what it cannot show', () => {
  const { marks, says, spots } = sample({ kind: 'pie', values: ['c_2'] }).drawn()
  expect(marks.filter(({ tag }) => tag === 'path')).toHaveLength(2)
  expect(spots.map((spot) => spot.says)).toEqual(['Mon 12, 57%', 'Fri 9, 43%'])
  expect(says.join()).toContain('1 negative number cannot be shown as a slice')
})

test('a doughnut folds many slices into the colours there are', () => {
  const { session, drawn } = sample({ kind: 'doughnut', values: ['c_3'] })
  const values = Array.from({ length: 12 }, (_, at) => [`D${at}`, null, at + 1])
  value(session.edit([{ edit: 'fillBoardCells', id: 'b_t', values }]))
  const { spots, says } = drawn()
  expect(spots).toHaveLength(8)
  expect(spots.at(-1)?.says).toBe('5 others 15, 19%')
  expect(says).toContain('78')
})

test('a slice gets a colour of its own on the board and in the legend, by its row, and undo takes it away', () => {
  const { session, drawn } = sample({ kind: 'pie', values: ['c_2'] })
  const row = 'r_1'
  const fills = () =>
    drawn()
      .marks.filter(({ tag, at }) => tag === 'path' || (tag === 'rect' && at['width'] === 10))
      .map(({ at }) => at['fill'])
  const usual = fills(),
    before = session.save()
  value(session.edit([{ edit: 'setChart', id: 'b_c', slices: [{ row, colour: '#7a1fa2' }] }]))
  expect(fills()).toEqual(['#7a1fa2', usual[1], '#7a1fa2', usual[3]])
  const again = value(boards.open(value(session.save()), { context: neverUsed }))
  expect(scene(value(again.reader as never)).find((frame) => frame.chart !== undefined)?.chart?.plot.slices).toEqual([
    { row, colour: '#7a1fa2' },
  ])
  // Another kind of chart in between does not lose it, and a row that is not there has no colour.
  value(session.edit([{ edit: 'setChart', id: 'b_c', kind: 'column' }]))
  value(session.edit([{ edit: 'setChart', id: 'b_c', kind: 'doughnut' }]))
  expect(fills()[0]).toBe('#7a1fa2')
  value(session.undo())
  value(session.undo())
  value(session.undo())
  expect(session.save()).toEqual(before)
  expect(session.edit([{ edit: 'setChart', id: 'b_c', slices: [{ row, colour: 'red' }] }])).toMatchObject({
    refused: 'invalid',
  })
  value(session.edit([{ edit: 'setChart', id: 'b_c', slices: [{ row: 'r_gone', colour: '#7a1fa2' }] }]))
  expect(fills()).toEqual(usual)
})

test('a scatter chart measures both ways and names its axes', () => {
  const { drawn, session } = sample({ kind: 'scatter', labels: 'c_4', values: ['c_2'] })
  const { spots, says } = drawn()
  expect(spots.map((spot) => spot.says)).toEqual(['Week 1, Orders 12', 'Week 2, Orders -6', 'Week 5, Orders 9'])
  expect(says).toEqual(expect.arrayContaining(['Week', 'Orders']))
  expect(session.edit([{ edit: 'setChart', id: 'b_c', labels: 'c_1' }])).toMatchObject({ refused: 'invalid' })
})

test('one part of a chart changes without the others, and undo puts it back', () => {
  const { session, drawn } = sample({ kind: 'area', values: ['c_3'], title: 'Per day', prefix: '$' })
  const before = session.save()
  value(session.edit([{ edit: 'setChart', id: 'b_c', kind: 'bar', title: null, xTitle: 'Weekday' }]))
  expect(drawn().says).toEqual(expect.arrayContaining(['Returns by Day', 'Weekday', '$4', 'Returns']))
  expect(
    describeBoard(value(boards.open(value(session.save()), { context: neverUsed })).reader as never).frames[1],
  ).toMatchObject({
    chart: { table: 'b_t', kind: 'bar', labels: 'c_1', values: ['c_3'], prefix: '$' },
  })
  value(session.undo())
  expect(session.save()).toEqual(before)
})
const neverUsed = () => {
  throw new Error('Nothing is edited here')
}

test('a chart without its table or column says so', () => {
  const { session, drawn } = sample({ kind: 'column', values: ['c_2', 'c_3'] })
  value(session.edit([{ edit: 'deleteBoardColumn', id: 'b_t', column: 'c_2' }]))
  expect(drawn().says).toContain('A column of this chart is gone')
  expect(drawn().spots).toHaveLength(5)
  value(session.edit([{ edit: 'deleteFrame', id: 'b_t' }]))
  expect(drawn().says).toContain('The table of this chart is gone')
})

test('a copy of a board has charts that follow the copied table', () => {
  const { session } = sample({ kind: 'column', values: ['c_3'] })
  let id = 100
  const copy = value(
    boards.duplicate(value(session.save()), 'Copy', {
      context: () => ({ ids: { next: () => String(++id) }, author: 'u_1', now: '', upload: () => undefined }),
    }),
  )
  const frame = scene(copy.reader).find((one) => one.chart !== undefined)
  expect(frame && chartIn(frame)?.spots).toHaveLength(5)
})

test('asks for numbers before it draws', () => {
  const { session } = sample({ kind: 'column' })
  const add = (chart: object) => session.edit([{ edit: 'addChart', table: 'b_t', kind: 'column', ...chart }])
  expect(add({ values: ['c_1'] })).toMatchObject({ refused: 'invalid' })
  expect(add({ values: ['c_9'] })).toMatchObject({ refused: 'deleted' })
  expect(add({ table: 'b_c' })).toMatchObject({ refused: 'invalid' })
})

test('numbers are short only where they are large', () => {
  expect([1234567, -1234.5, 0.1 + 0.2].map((n) => numberText(n))).toEqual(['1,234,567', '-1,234.5', '0.3'])
  expect([12500, 1284000, -2e9, 950].map((n) => numberText(n, {}, true))).toEqual(['12.5K', '1.28M', '-2B', '950'])
  expect(numberText(0.256, { format: 'percent' })).toBe('25.6%')
  expect(numberText(-5, { prefix: '$' as never })).toBe('-$5')
})

test('numbers below a bar chart or a scatter chart do not run into each other or out of the chart', () => {
  for (const kind of ['bar', 'scatter'] as const) {
    const { session, drawn } = sample({ kind, labels: 'c_2', values: ['c_3'], width: 220, height: 220, prefix: '$' })
    value(session.edit([{ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_3', value: 3950 }]))
    value(session.edit([{ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_2', value: 3950 }]))
    const words = drawn().marks.filter(({ tag, text }) => tag === 'text' && /^\$?[\d,-]+$/.test(text ?? '')),
      low = Math.max(...words.map(({ at }) => Number(at['y']))),
      ends = words
        .filter(({ at }) => Number(at['y']) === low)
        .map(({ at, text = '' }) => ({
          from: Number(at['x']) - text.length * 3,
          to: Number(at['x']) + text.length * 3,
        }))
    expect(ends.length).toBeGreaterThan(1)
    for (const [at, { from, to }] of ends.entries()) {
      expect(from).toBeGreaterThan(ends[at - 1]?.to ?? 0)
      expect(to).toBeLessThan(220)
    }
  }
})

test('stacked columns stand on each other, and those below zero hang under it', () => {
  const { session, drawn } = sample({ kind: 'column', values: ['c_2', 'c_3'], stack: 'normal' })
  const bars = () =>
    drawn().marks.flatMap(({ tag, at }) =>
      tag === 'rect' && at['rx'] === undefined
        ? [{ x: Number(at['x']), y: Number(at['y']), high: Number(at['height']) }]
        : [],
    )
  // Mon has 12 and 4, Tue -6 and 5.
  const [mon, tue, , mon2, tue2] = bars()
  if (!mon || !tue || !mon2 || !tue2) throw new Error('No bars')
  expect([mon.x, tue.x]).toEqual([mon2.x, tue2.x])
  expect(mon2.y + mon2.high).toBeCloseTo(mon.y)
  expect(mon2.high / mon.high).toBeCloseTo(4 / 12)
  expect(tue2.y + tue2.high).toBeCloseTo(tue.y)
  value(session.edit([{ edit: 'setChart', id: 'b_c', stack: null }]))
  expect(new Set(bars().map(({ x }) => x)).size).toBeGreaterThan(5)
  value(session.undo())
  expect(bars()[3]?.x).toBe(mon.x)
})

test('a stack to 100% has shares on its axis and says them with the numbers', () => {
  for (const kind of ['column', 'bar', 'area'] as const) {
    const { says, spots } = sample({ kind, values: ['c_3', 'c_4'], stack: 'percent' }).drawn()
    expect(says).toEqual(expect.arrayContaining(['0%', '25%', '50%', '75%', '100%']))
    expect(spots.map((spot) => spot.says)).toContain('Mon, Returns 4 (80%)')
  }
})

test('layers of an area lie on each other, also over an empty cell', () => {
  const { marks } = sample({ kind: 'area', values: ['c_3', 'c_2'], stack: 'normal' }).drawn()
  const lines = marks.filter(({ tag }) => tag === 'polyline').map(({ at }) => String(at['points']).split(' '))
  expect(lines.map((points) => points.length)).toEqual([5, 5])
  // Wednesday has no orders, so both lines meet there.
  expect(lines[1]?.[2]).toBe(lines[0]?.[2])
})

test('only some kinds are stacked, and another kind lets go of the stack', () => {
  const { session } = sample({ kind: 'column', values: ['c_3', 'c_4'], stack: 'percent' })
  const no = session.edit([{ edit: 'setChart', id: 'b_c', kind: 'line', stack: 'normal' }])
  expect(isRefusal(no) && no.message).toContain('Only column, bar and area charts')
  value(session.edit([{ edit: 'setChart', id: 'b_c', kind: 'line' }]))
  const { reader } = session
  if (reader === undefined) throw new Error('No board')
  expect(describeBoard(reader).frames.find(({ id }) => id.endsWith('_c'))?.chart).not.toHaveProperty('stack')
})

const more = [
  ['Jan', 120, 0.25, 40],
  ['Feb', 90, 0.5, -15],
  ['Mar', 160, 0.1, 60],
]
/** Orders, Rate and Change, in a table of three rows. */
function figures(chart: Parameters<typeof sample>[0]) {
  const made = sample({ kind: 'column', values: ['c_2'] })
  value(
    made.session.edit([
      {
        ...{ edit: 'setBoardTable', id: 'b_t' },
        columns: ['Month', 'Orders', 'Rate', 'Change'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 90 })),
        rows: more.map((cells, at) => ({ id: `r_${at + 1}`, height: 30, cells })),
      },
      { edit: 'deleteFrame', id: 'b_c' },
      { edit: 'addChart', id: 'b_c', table: 'b_t', ...chart },
    ]),
  )
  const saved = () => {
    const { reader } = made.session
    if (reader === undefined) throw new Error('No board')
    return describeBoard(reader).frames.find(({ id }) => id.endsWith('_c'))?.chart
  }
  return { ...made, saved }
}

test('columns with a line have an axis at the right for the line, with its own numbers and title', () => {
  const { drawn, session, saved } = figures({
    ...{ kind: 'column', values: ['c_2', 'c_3'], lines: ['c_3'], prefix: '$', rightTitle: 'Share sent back' },
  })
  const { marks, says, spots } = drawn()
  expect(marks.filter(({ tag }) => tag === 'polyline')).toHaveLength(1)
  expect(marks.filter(({ tag, at }) => tag === 'rect' && at['rx'] === undefined)).toHaveLength(3)
  expect(says).toEqual(expect.arrayContaining(['$200', '0.4', 'Share sent back', 'Orders']))
  expect(spots.map((spot) => spot.says)).toEqual(expect.arrayContaining(['Feb, Orders $90', 'Feb, Rate 0.5']))
  value(session.edit([{ edit: 'setChart', id: 'b_c', kind: 'line' }]))
  expect(saved()).not.toHaveProperty('lines')
  expect(saved()).not.toHaveProperty('rightTitle')
  value(session.undo())
  expect(saved()).toMatchObject({ lines: ['c_3'], rightTitle: 'Share sent back' })
})

test('a chart loses its line or its sizes with their column', () => {
  const own = (chart: object) => {
    const made = figures({ kind: 'column', values: ['c_2'] })
    value(made.session.edit([{ edit: 'plotBoardTable', id: 'b_t', ...chart } as BoardEdit]))
    value(made.session.edit([{ edit: 'deleteBoardColumn', id: 'b_t', column: 'c_3' }]))
    return scene(made.session.reader).find(({ id }) => id.endsWith('_t'))?.matrix?.plot
  }
  expect(own({ kind: 'column', values: ['c_2', 'c_3'], lines: ['c_3'], rightTitle: 'Rate' })).toEqual({
    ...{ kind: 'column', labels: 'c_1', values: ['c_2'] },
  })
  expect(own({ kind: 'bubble', labels: 'c_2', values: ['c_4'], sizes: 'c_3' })).toEqual({
    ...{ kind: 'scatter', labels: 'c_2', values: ['c_4'] },
  })
})

test('a radar has a spoke for each name, and a series with a gap is not closed', () => {
  const { drawn, session } = figures({ kind: 'radar', values: ['c_2', 'c_3'] })
  const closed = () => drawn().marks.filter(({ at }) => at['fill-opacity'] === 0.12).length
  expect(drawn().says).toEqual(expect.arrayContaining(['Jan', 'Feb', 'Mar']))
  expect(drawn().spots.map((spot) => spot.says)).toContain('Mar, Orders 160')
  expect(closed()).toBe(2)
  value(session.edit([{ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_2', value: null }]))
  expect(closed()).toBe(1)
  value(session.edit([{ edit: 'deleteBoardRow', id: 'b_t', row: 'r_1' }]))
  expect(drawn().says).toContain('A radar chart needs at least three rows')
})

test('a funnel has a bar for each row and how much is left of the first', () => {
  const { drawn } = figures({ kind: 'funnel', values: ['c_2'] })
  const { marks, says, spots } = drawn()
  const wide = marks.filter(({ tag }) => tag === 'rect').map(({ at }) => Number(at['width']))
  expect((wide[0] ?? 0) / (wide[2] ?? 1)).toBeCloseTo(120 / 160)
  expect(says).toEqual(expect.arrayContaining(['120', '100%', '75%']))
  expect(spots.map((spot) => spot.says)).toContain('Feb, Orders 90 (75% of the first)')
  expect(figures({ kind: 'funnel', values: ['c_4'] }).drawn().says).toContain(
    '1 negative number cannot be shown in a funnel',
  )
})

test('a waterfall adds up to a total, or takes the last row for it if that is one', () => {
  const { drawn, session } = figures({ kind: 'waterfall', values: ['c_4'] })
  expect(drawn().spots.map((spot) => spot.says)).toEqual([
    'Jan, Change +40, 40 so far',
    'Feb, Change -15, 25 so far',
    'Mar, Change +60, 85 so far',
    'Total 85',
  ])
  value(
    session.edit([
      { edit: 'insertBoardRow', id: 'b_t', cells: ['All', null, null, '=SUM(D1:D3)'] },
      { edit: 'setBoardTable', id: 'b_t', footer: true },
    ]),
  )
  expect(drawn().spots.map((spot) => spot.says)).toHaveLength(4)
  expect(drawn().spots.at(-1)?.says).toBe('All 85')
})

test('the area of a bubble stands for its size, and one without a size is said to be left out', () => {
  const { drawn, saved } = figures({ kind: 'bubble', labels: 'c_2', values: ['c_3'], sizes: 'c_4' })
  expect(saved()).toMatchObject({ sizes: 'c_4' })
  const { marks, says, spots } = drawn()
  const [large, small] = marks.filter(({ tag }) => tag === 'circle').map(({ at }) => Number(at['r']))
  expect((small ?? 0) ** 2 / (large ?? 1) ** 2).toBeCloseTo(40 / 60)
  expect(spots.map((spot) => spot.says)).toContain('Orders 120, Rate 0.25, Change 40')
  expect(says).toContain('1 bubble without a size above 0 is left out')
})

test('numbers stand on all marks with room, or on none', () => {
  const said = (chart: Parameters<typeof sample>[0]) => figures(chart).drawn().says
  expect(said({ kind: 'line', values: ['c_2'] })).not.toContain('120')
  for (const kind of ['line', 'area', 'column', 'bar', 'radar', 'pie'] as const)
    expect(said({ kind, values: ['c_2'], numbers: true })).toContain('120')
  expect(said({ kind: 'column', values: ['c_2', 'c_4'], stack: 'normal', numbers: true })).toContain('160')
  for (const kind of ['column', 'pie', 'funnel', 'waterfall'] as const)
    expect(said({ kind, values: ['c_2'], legend: false, numbers: false })).not.toContain('120')
})

test('says which fields go with which kind of chart', () => {
  const { session } = figures({ kind: 'column', values: ['c_2', 'c_3'] })
  const no = (part: object) => {
    const answer = session.edit([{ edit: 'setChart', id: 'b_c', ...part } as BoardEdit])
    return isRefusal(answer) ? answer.message : undefined
  }
  expect(no({ kind: 'bar', lines: ['c_3'] })).toContain('go with a column chart')
  expect(no({ lines: ['c_2', 'c_3'] })).toContain('at least one of them stays a column')
  expect(no({ lines: ['c_4'] })).toContain('lines names some of the values')
  expect(no({ rightTitle: 'Rate' })).toContain('goes with lines')
  expect(no({ sizes: 'c_4' })).toContain('Only a bubble chart has sizes')
  expect(no({ kind: 'bubble' })).toBeUndefined()
  expect(
    sample({ kind: 'line', values: ['c_3'] }).session.edit([{ edit: 'setChart', id: 'b_c', kind: 'bubble' }]),
  ).not.toHaveProperty('refused')
})
