import {
  type Area,
  type BoardReader,
  boardFileEnd,
  type Frame,
  isRefusal,
  lackingSays,
  onlyFrames,
  outlined,
  pdf,
  pptx,
  type Refusal,
  refuse,
  saveBoardFile,
  sheetsOf,
  tableCsv,
  textsCsv,
  vector,
} from '@agent-whiteboard/engine'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { allFonts } from './picture.ts'
import { withFonts } from './svg-fonts.ts'

export const formats = ['svg', 'jpeg', 'pdf', 'pptx', 'csv', 'texts', 'board'] as const
export const pages = ['one', 'frames'] as const
export interface Asked {
  readonly format: (typeof formats)[number]
  readonly ids?: readonly string[] | undefined
  readonly region?: Area | undefined
  readonly pages?: (typeof pages)[number] | undefined
  /** Whose names stand beside the notes that they wrote. */
  readonly people?: readonly { readonly id: string; readonly name: string }[] | undefined
  /** An SVG without the background of the board. */
  readonly clear?: boolean | undefined
}

export interface FileMade {
  readonly name: string
  readonly type: string
  readonly bytes: Uint8Array
  /** What is not in the file or looks different in it, for a person to read. */
  readonly leftOut: readonly string[]
}
const kinds = {
  svg: { end: '.svg', type: 'image/svg+xml' },
  jpeg: { end: '.jpg', type: 'image/jpeg' },
  pdf: { end: '.pdf', type: 'application/pdf' },
  pptx: { end: '.pptx', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  csv: { end: '.csv', type: 'text/csv; charset=utf-8' },
  texts: { end: '.csv', type: 'text/csv; charset=utf-8' },
  board: { end: boardFileEnd, type: 'application/json' },
} as const

const csvLeftOut = ({ matrix }: Frame): readonly string[] => [
  ...(matrix?.rows.some(({ cells }) => cells.some((cell) => typeof cell === 'object' && cell !== null)) === true
    ? ['Formulas. The file has their results']
    : []),
  ...(matrix?.merges === undefined ? [] : ['Merged cells. The file has their words in the first cell']),
]
/** The one table that is there. A hidden one only counts when it is asked for by itself. */
function csvOf({ frames }: BoardReader, name: string, ids: readonly string[] = []): FileMade | Refusal {
  const tables = [...frames.values()].filter(
      ({ id, matrix, hidden }) => matrix !== undefined && (hidden !== true || ids.includes(id)),
    ),
    [table] = tables
  if (table?.matrix !== undefined && tables.length === 1)
    return {
      name,
      type: kinds.csv.type,
      bytes: new TextEncoder().encode(`\ufeff${tableCsv(table.matrix)}`),
      leftOut: csvLeftOut(table),
    }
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
const longestSide = 8_000
/** A picture twice as large as on the board, on white where the board has no colour of its own. */
async function jpegOf(
  svg: Uint8Array,
  area: Area,
): Promise<{ readonly bytes: Uint8Array; readonly smaller: readonly string[] }> {
  const scale = Math.min(2, longestSide / Math.max(area.width, area.height)),
    [width, height] = [area.width, area.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number]
  const { svg: drawn, missing } = await outlined(svg, await allFonts(), { width, height }),
    canvas = createCanvas(width, height),
    pen = canvas.getContext('2d')
  pen.fillStyle = '#ffffff'
  pen.fillRect(0, 0, width, height)
  pen.drawImage(await loadImage(Buffer.from(drawn)), 0, 0, width, height)
  return {
    bytes: new Uint8Array(await canvas.encode('jpeg', 92)),
    smaller: [
      ...(missing.length === 0 ? [] : [lackingSays(missing)]),
      ...(scale < 1 ? [`The picture is ${width} by ${height} dots, because a larger one is not possible`] : []),
    ],
  }
}
/** Callers have checked access. */
export async function fileOf(
  reader: BoardReader,
  title: string,
  { format, ids, region, pages = 'one', people = [], clear }: Asked,
): Promise<FileMade | Refusal> {
  const { end, type } = kinds[format],
    name = `${title.replaceAll(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'Board'}${end}`
  if (format === 'board' && region !== undefined)
    return refuse('invalid', 'A board file has whole frames. Choose some by ID instead of a region')
  if (format === 'texts' && region !== undefined)
    return refuse('invalid', 'Texts come from whole frames. Choose some by ID instead of a region')
  if (format === 'board' || format === 'csv' || format === 'texts') {
    const part = ids === undefined ? reader : onlyFrames(reader, ids)
    if (isRefusal(part)) return part
    if (format === 'csv') return csvOf(part, name, ids)
    if (format === 'texts')
      return {
        ...{ name, type, bytes: new TextEncoder().encode(`\ufeff${textsCsv(part, people)}`) },
        leftOut: part.margin.comments.length === 0 ? [] : ['Comments'],
      }
    const bytes = saveBoardFile(part, title)
    return isRefusal(bytes)
      ? bytes
      : { name, type, bytes, leftOut: ['Comments, reactions and the history of the board'] }
  }
  const drawn = await sheetsOf(reader, { ids, region }, format === 'svg' || format === 'jpeg' ? 'one' : pages),
    first = isRefusal(drawn) ? undefined : drawn.sheets[0]
  if (isRefusal(drawn)) return drawn
  if (first === undefined) return refuse('invalid', 'Choose something to export')
  if (format === 'svg' || format === 'jpeg') {
    const picture = vector(first.state, first.area, await allFonts(), clear === true && format === 'svg')
    if (isRefusal(picture)) return picture
    if (format === 'jpeg') {
      const { bytes, smaller } = await jpegOf(picture.bytes, first.area)
      return { name, type, bytes, leftOut: [...drawn.leftOut, ...picture.warnings, ...smaller] }
    }
    return { name, type, bytes: await withFonts(picture.bytes), leftOut: [...drawn.leftOut, ...picture.warnings] }
  }
  const made = await (format === 'pdf' ? pdf : pptx)(drawn.sheets, title, await allFonts())
  return isRefusal(made) ? made : { name, type, bytes: made.bytes, leftOut: [...drawn.leftOut, ...made.leftOut] }
}
