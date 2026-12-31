import { expect, test } from 'vitest'
import { mustBe } from '../../kernel/define/must-be.ts'
import { matrix } from '../../model/matrix.ts'
import { readXml } from '../../xml/read.ts'
import { Notes } from '../notes.ts'
import { chartTable } from './chart-numbers.ts'

const points = (all: readonly (string | number)[]) =>
  all.map((one, at) => `<c:pt idx="${at}"><c:v>${one}</c:v></c:pt>`).join('')
const names = `<c:cat>${points(['Jan', 'Feb', 'Mar'])}</c:cat>`
const series = (name: string, all: readonly number[]) =>
  `<c:ser><c:tx><c:v>${name}</c:v></c:tx>${names}<c:val>${points(all)}</c:val></c:ser>`
const title = (text: string) =>
  `<c:title><c:tx><c:rich><a:p><a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx></c:title>`
const axis = (id: number, text = '') => `<c:valAx><c:axId val="${id}"/>${text === '' ? '' : title(text)}</c:valAx>`
const on = (id: number) => `<c:axId val="1"/><c:axId val="${id}"/>`
/** The table of a chart in a file, which has to be one that a board takes, and what is said about it. */
function read(plot: string) {
  const notes = new Notes(),
    space = `<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:plotArea>${plot}</c:plotArea></c:chart></c:chartSpace>`,
    made = chartTable(readXml(space), notes)
  return { made: made && mustBe(matrix, made), says: notes.all }
}
const grouping = (kind: string) => `<c:grouping val="${kind}"/>`
const [sold, back] = [series('Sold', [120, 90, 160]), series('Sent back', [30, 45, 20])]

test('a stacked chart of an Office file stays stacked', () => {
  for (const [grouped, stack] of [
    ['stacked', 'normal'],
    ['percentStacked', 'percent'],
  ] as const) {
    const bar = read(`<c:barChart><c:barDir val="bar"/>${grouping(grouped)}${sold}${back}</c:barChart>`)
    expect(bar).toMatchObject({ made: { plot: { kind: 'bar', values: ['c_2', 'c_3'], stack } }, says: [] })
    expect(read(`<c:areaChart>${grouping(grouped)}${sold}${back}</c:areaChart>`).made?.plot?.stack).toBe(stack)
  }
  const side = read(`<c:barChart>${grouping('clustered')}${sold}${back}</c:barChart>`)
  expect(side.made?.plot).not.toHaveProperty('stack')
  const line = read(`<c:lineChart>${grouping('stacked')}${sold}${back}</c:lineChart>`)
  expect(line.made?.plot).not.toHaveProperty('stack')
  expect(line.says).toEqual(['The lines of a stacked line chart are not stacked'])
})

test('columns with a line keep both, with the axis at the right, whichever comes first in the file', () => {
  const columns = `<c:barChart>${grouping('stacked')}${sold}${back}${on(2)}</c:barChart>`,
    line = (id: number) =>
      `<c:lineChart>${grouping('standard')}${series('Rate', [0.25, 0.5, 0.1])}${on(id)}</c:lineChart>`,
    axes = `${axis(2, 'Orders')}${axis(3, 'Share')}`
  for (const both of [columns + line(3), line(3) + columns]) {
    const { made, says } = read(both + axes)
    expect(made?.columns.map(({ label }) => label)).toEqual(['Name', 'Sold', 'Sent back', 'Rate'])
    expect(made?.rows[1]?.cells).toEqual(['Feb', 90, 45, 0.5])
    expect(made?.plot).toMatchObject({
      ...{ kind: 'column', stack: 'normal', values: ['c_2', 'c_3', 'c_4'], lines: ['c_4'] },
      ...{ yTitle: 'Orders', rightTitle: 'Share' },
    })
    expect(says).toEqual([])
  }
  const shared = read(columns + line(2) + axis(2, 'Orders'))
  expect(shared.made?.plot).toMatchObject({ lines: ['c_4'], yTitle: 'Orders' })
  expect(shared.made?.plot).not.toHaveProperty('rightTitle')
  expect(shared.says).toEqual(['A line over columns has an axis of its own at the right'])
})

test('kinds that a board cannot put together show the first, and say so', () => {
  const { made, says } = read(`<c:areaChart>${sold}</c:areaChart><c:lineChart>${back}</c:lineChart>`)
  expect(made?.plot).toMatchObject({ kind: 'area', values: ['c_2'] })
  expect(says).toEqual(['A chart with two kinds of drawing in one shows only the first'])
})

test('a radar chart stays one', () => {
  expect(read(`<c:radarChart><c:radarStyle val="marker"/>${sold}${back}</c:radarChart>`)).toMatchObject({
    made: { plot: { kind: 'radar', labels: 'c_1', values: ['c_2', 'c_3'] } },
    says: [],
  })
})

test('a bubble chart keeps its sizes, and one without any shows points', () => {
  const bubble = (sizes: string) =>
    read(
      `<c:bubbleChart><c:ser><c:tx><c:v>Shops</c:v></c:tx><c:xVal>${points([1, 2, 3])}</c:xVal><c:yVal>${points([10, 20, 30])}</c:yVal>${sizes}</c:ser></c:bubbleChart>`,
    )
  const { made, says } = bubble(`<c:bubbleSize>${points([5, 8, 13])}</c:bubbleSize>`)
  expect(made?.columns.map(({ label }) => label)).toEqual(['x', 'Shops', 'Size'])
  expect(made?.rows[2]?.cells).toEqual([3, 30, 13])
  expect(made?.plot).toMatchObject({ kind: 'bubble', labels: 'c_1', values: ['c_2'], sizes: 'c_3' })
  expect(says).toEqual([])
  expect(bubble('').made?.plot).toMatchObject({ kind: 'scatter', values: ['c_2'] })
})
