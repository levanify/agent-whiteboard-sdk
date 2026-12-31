import {
  type Area,
  type BoardReader,
  type Frame,
  lackingSays,
  onlyFrames,
  outlined,
  pdfOn,
  pptxOn,
  type Refusal,
  refuse,
  saveBoardFile,
  sheetsOf,
  tableCsv,
  textsCsv,
  vectorOn,
} from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { orRefuse, refused } from '../data/refusals.ts'
import type { Contents, Jobs } from '../rules/looks.ts'
import { drawnAt, encoded, imageOf } from './canvas.ts'
import { made } from './fault.ts'
import { Fonts } from './fonts.ts'
import { withFonts } from './svg-fonts.ts'
import { today } from './today.ts'

const longestSide = 8_000
/** A program that opens tables takes it for UTF-8 only with this mark at its start. */
const csv = (text: string): Uint8Array => new TextEncoder().encode(`\ufeff${text}`)

const csvLeftOut = ({ matrix }: Frame): readonly string[] => [
  ...(matrix?.rows.some(({ cells }) => cells.some((cell) => typeof cell === 'object' && cell !== null)) === true
    ? ['Formulas. The file has their results']
    : []),
  ...(matrix?.merges === undefined ? [] : ['Merged cells. The file has their words in the first cell']),
]
/** The one table that is there. A hidden one only counts when it is asked for by itself. */
function csvOf({ frames }: BoardReader, ids: readonly string[] = []): Contents | Refusal {
  const tables = [...frames.values()].filter(
      ({ id, matrix, hidden }) => matrix !== undefined && (hidden !== true || ids.includes(id)),
    ),
    [table] = tables
  if (table?.matrix !== undefined && tables.length === 1)
    return { bytes: csv(tableCsv(table.matrix)), leftOut: csvLeftOut(table) }
  return refuse(
    'invalid',
    tables.length === 0
      ? 'Choose a table. Only a table can be a CSV file'
      : `Choose one table. A CSV file holds no more: ${tables
          .slice(0, 10)
          .map(({ id, label }) => `${id} (${label.slice(0, 40)})`)
          .join(', ')}`,
  )
}
/** A picture twice as large as on the board, on white where the board has no colour of its own. */
const jpegOf = Effect.fnUntraced(
  function* (svg: Uint8Array, area: Area) {
    const fonts = yield* (yield* Fonts).all,
      scale = Math.min(2, longestSide / Math.max(area.width, area.height)),
      [width, height] = [area.width, area.height].map((side) => Math.max(1, Math.round(side * scale))) as [
        number,
        number,
      ]
    const { svg: drawn, missing } = yield* made(() => outlined(svg, fonts, { width, height })),
      canvas = yield* drawnAt(yield* imageOf(drawn), { width, height }, '#ffffff')
    return {
      bytes: new Uint8Array(yield* encoded(canvas, 92)),
      smaller: [
        ...(missing.length === 0 ? [] : [lackingSays(missing)]),
        ...(scale < 1 ? [`The picture is ${width} by ${height} dots, because a larger one is not possible`] : []),
      ],
    }
  },
  Effect.catchTag('CannotDraw', Effect.die),
)

export const fileOf = Effect.fnUntraced(function* (reader: BoardReader, job: Jobs['file']) {
  const { title, format, ids, region, pages = 'one', people = [], clear } = job
  if (format === 'board' && region !== undefined)
    return yield* refused('invalid', 'A board file has whole frames. Choose some by ID instead of a region')
  if (format === 'texts' && region !== undefined)
    return yield* refused('invalid', 'Texts come from whole frames. Choose some by ID instead of a region')
  if (format === 'board' || format === 'csv' || format === 'texts') {
    const part = ids === undefined ? reader : yield* orRefuse(onlyFrames(reader, ids))
    if (format === 'csv') return yield* orRefuse(csvOf(part, ids))
    if (format === 'texts')
      return { bytes: csv(textsCsv(part, people)), leftOut: part.margin.comments.length === 0 ? [] : ['Comments'] }
    const bytes = yield* orRefuse(saveBoardFile(part, title))
    return { bytes, leftOut: ['Comments, reactions and the history of the board'] }
  }
  const isOne = format === 'svg' || format === 'jpeg',
    wanted = yield* made(() => sheetsOf(reader, { ids, region }, isOne ? 'one' : pages)),
    { sheets, leftOut } = yield* orRefuse(wanted),
    [first] = sheets
  if (first === undefined) return yield* refused('invalid', 'Choose something to export')
  const pen = { fonts: yield* (yield* Fonts).all, today: yield* today }
  if (!isOne) {
    const file = yield* orRefuse(yield* made(() => (format === 'pdf' ? pdfOn : pptxOn)(sheets, title, pen)))
    return { bytes: file.bytes, leftOut: [...leftOut, ...file.leftOut] }
  }
  const picture = yield* orRefuse(
    vectorOn(first.state, first.area, pen.fonts, pen.today, clear === true && format === 'svg'),
  )
  if (format === 'svg') return { bytes: yield* withFonts(picture.bytes), leftOut: [...leftOut, ...picture.warnings] }
  const { bytes, smaller } = yield* jpegOf(picture.bytes, first.area)
  return { bytes, leftOut: [...leftOut, ...picture.warnings, ...smaller] }
})
