import { cellLooks } from '../layout/cell-look.ts'
import type { Placed, PlacedBoard } from '../layout/placed-board.ts'
import { wordsOnLine } from '../model/connector.ts'
import { contrastOf, mixed } from '../model/contrast.ts'
import { shownTable } from '../model/formula/results.ts'
import { contentName } from '../model/restyle.ts'
import type { Finding } from './finding.ts'

const dark = '#192738',
  light = '#ffffff',
  paper = '#ffffff'

/** What is seen behind a point of a frame: the fill of the frames under it, or nothing if that is a picture. */
function behind(view: PlacedBoard, frame: Placed, x: number, y: number): string | undefined {
  let seen: string | undefined = view.state.background?.colour ?? paper
  for (const other of view.at({ left: x, right: x, top: y, bottom: y })) {
    if (other.order >= frame.order) break
    if (view.isInk(other) || other.style?.fill === 'none') continue
    // The title of a section is above its fill.
    if (other.style?.preset === 'section' && y < other.y) continue
    const isPlain = [other.artwork, other.matrix, other.calendar, other.chart].every(
        (content) => content === undefined,
      ),
      { fill, opacity = 1 } = other.style ?? { fill: paper }
    if (!isPlain) seen = undefined
    else if (opacity === 1) seen = fill
    else if (seen !== undefined) seen = mixed(fill, opacity, seen)
  }
  return seen
}

/** Cells of tables with a fill that no letters show well on. */
const cells = (view: PlacedBoard): Finding[] =>
  view.frames.flatMap(({ id, label, matrix, style }): Finding[] => {
    if (matrix === undefined || matrix.plot !== undefined) return []
    const { columns, rows } = shownTable(matrix),
      looks = cellLooks(matrix, style)
    const dim = rows.flatMap(({ id: row, cells, looks: own = [] }, down) =>
      cells.flatMap((value, at) => {
        const column = columns[at]?.id
        // What the table draws by itself can be read.
        if (value === null || value === '' || !own.some((one) => one.column === column)) return []
        const { colour, fill = looks.palette.base } = looks.at(down, at)
        return contrastOf(colour, fill) >= 4.5 ? [] : [`${row}/${column}`]
      }),
    )
    if (dim.length === 0) return []
    const some = `${dim.slice(0, 5).join(', ')}${dim.length > 5 ? ` and ${dim.length - 5} more` : ''}`
    return [
      {
        fault: 'contrast',
        ids: [id],
        says: `The letters in the table ${view.name({ id, label })} are hard to read on the fill of ${some}. Give these cells another fill or colour with styleBoardCells`,
      },
    ]
  })

/** Labels in a colour that is hard to tell from what is behind them. */
export function contrast(view: PlacedBoard): Finding[] {
  const frames = view.frames.flatMap((frame): Finding[] => {
    const { style, label } = frame,
      content = contentName(frame)
    if (style === undefined || frame.artwork !== undefined) return []
    if (label.trim() === '' && (content === undefined || frame.kanban !== undefined)) return []
    // Tables, charts, schedules, cards and kanbans have letters of a size of their own.
    const isSized = content === undefined || content === 'formula'
    const { fill, opacity = 1, size, bold, colour } = style,
      isTitle = style.preset === 'section',
      isBare = isTitle || fill === 'none'
    const under =
      !isBare && opacity === 1
        ? fill
        : behind(view, frame, frame.x + frame.width / 2, isTitle ? frame.y - size * 0.7 : frame.y + frame.height / 2)
    if (under === undefined) return []
    const ground = isBare ? under : mixed(fill, opacity, under),
      seen = (one: string) => contrastOf(mixed(one, opacity, under), ground)
    const has = seen(colour),
      needs = isSized && (size >= 24 || (bold && size >= 18.66)) ? 3 : 4.5
    if (has >= needs) return []
    const better = seen(dark) >= seen(light) ? dark : light
    return [
      {
        fault: 'contrast',
        ids: [frame.id],
        says: `The ${content ?? 'label'} of ${view.name(frame)} is hard to read: ${colour} on ${ground} has a contrast of ${has.toFixed(1)} and needs ${needs}`,
        ...(view.mayChange(frame) && seen(better) >= needs
          ? { fix: [{ edit: 'restyleFrames', ids: [frame.id], set: { colour: better } }] }
          : {}),
      },
    ]
  })
  // The letters on a connector have a white rim, or a fill of their own behind them.
  const lines = [...view.state.edges.values()].flatMap((edge): Finding[] => {
    const { id, labelColour, labelFill } = edge,
      ground = labelFill === undefined || labelFill === 'none' ? paper : labelFill,
      [label] = wordsOnLine(edge)
    if (label === undefined || labelColour === undefined) return []
    const has = contrastOf(labelColour, ground)
    return has >= 4.5
      ? []
      : [
          {
            fault: 'contrast',
            ids: [id],
            says: `The label "${label}" of the connector ${id} is hard to read: ${labelColour} on ${ground === paper ? 'white' : ground} has a contrast of ${has.toFixed(1)} and needs 4.5`,
            fix: [
              {
                edit: 'styleConnectors',
                ids: [id],
                labelColour: contrastOf(dark, ground) >= contrastOf(light, ground) ? dark : light,
              },
            ],
          },
        ]
  })
  return [...frames, ...cells(view), ...lines]
}
