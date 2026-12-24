import { isRefusal } from '../kernel/define/refusal.ts'
import type { Connector } from '../model/connector.ts'
import { type BoardReader, scene } from '../model/frame.ts'
import { titleHeight } from '../model/shape.ts'
import { type Element, element } from '../xml/element.ts'
import { writeXml } from '../xml/write.ts'
import { type ConnectorMark, strokeMarks } from './connector-marks.ts'
import { contentMarks, type Mark } from './content.ts'
import { plain } from './label.ts'
import { artworkPaint, highlighterOpacity } from './media.ts'
import { mapDiagram } from './mind-map.ts'
import { paletteOf } from './palette.ts'
import { reachOf, routeEach } from './routes.ts'
import { shapeMarks } from './shape-marks.ts'

/** A preview stays small for any board. Of a full one it shows the largest frame of each cell of a grid. */
const mostFrames = 350
const [columns, rows] = [25, 14]
const mostEdges = 200
/** Pictures cannot be made smaller here, so only small ones are shown. This is for all of them together. */
const pictureLetters = 200_000
/** Lines, bars and words of tables, charts and the like. This is for all of them together. */
const mostMarks = 1_500
const tidy = (n: number): number => Math.round(n * 10) / 10
const drawn = ({ tag, at, text }: Mark | ConnectorMark): Element => element(tag, at, text === undefined ? [] : [text])

/** What lies on the page itself is lighter in the dark, as it is in the editor. Its colour is that of the letters. */
const onPage = 'light-dark(currentColor,oklch(from currentColor max(l,calc(.92 - .6*l)) c h))'
const schemes = `svg{color-scheme:light dark}.line path{stroke:${onPage}}.line .full{stroke:none;fill:${onPage}}text.bare{fill:${onPage}}`

type Placed = ReturnType<typeof scene>[number]
/** The lines somebody drew, with far fewer points. */
function inkPaint({ artwork }: Placed): readonly Element[] {
  if (artwork?.kind !== 'ink') return []
  const { samples, colour, width, highlighter } = artwork,
    every = Math.ceil(samples.length / 40)
  const points = samples.filter((_, at) => at % every === 0 || at === samples.length - 1)
  return [
    element('polyline', {
      points: points.map(({ x, y }) => `${tidy(x)},${tidy(y)}`).join(' '),
      fill: 'none',
      stroke: colour,
      'stroke-width': width,
      'stroke-linecap': 'round',
      opacity: highlighter ? highlighterOpacity : undefined,
    }),
  ]
}
function picturePaint({ width, height }: Placed): readonly Element[] {
  return [
    element('rect', { width, height, fill: '#dbe3ec' }),
    element('path', {
      d: `M0 ${height}L${width * 0.35} ${height * 0.45}L${width * 0.55} ${height * 0.7}L${width * 0.7} ${height * 0.55}L${width} ${height}Z`,
      fill: '#b4c2d2',
    }),
  ]
}
/** The branches of a mind map as boxes, with what is written on them left out. */
function branchPaint(item: Placed): readonly Element[] {
  if (item.branches === undefined || item.paint === null) return []
  return mapDiagram(item, item.paint)
    .slice(0, 100)
    .map(({ node, path, look, badge }) => {
      const isPlain = item.style?.accent === undefined && look.stroke === paletteOf(item.style).branch.stroke,
        { fill, stroke } = isPlain ? { fill: '#ffffff', stroke: '#8794a5' } : look
      return element('g', { transform: `translate(${tidy(node.x - item.x)} ${tidy(node.y - item.y)})` }, [
        ...(path === undefined ? [] : [element('path', { d: path, fill: 'none', stroke })]),
        element('rect', { x: -84, y: -26, width: 168, height: 52, rx: 8, fill, stroke }),
        ...(badge === undefined ? [] : [element('rect', { ...badge.box, fill: stroke })]),
      ])
    })
}
/** One line of the label, about as long as fits. */
function labelPaint(item: Placed, isParent: boolean, scale: number): readonly Element[] {
  const { colour, size, align = 'center' } = item.style ?? plain,
    text = item.label.trim().split('\n')[0] ?? '',
    isTitle = titleHeight(item) > 0,
    fits = Math.floor(item.width / (size * 0.55))
  if (size * scale < 4 || fits < 3 || text === '' || item.height < size) return []
  const share = isTitle || align === 'left' ? 0 : align === 'right' ? 1 : 0.5,
    pad = isTitle ? 0 : 8
  return [
    element(
      'text',
      {
        x: pad + (item.width - 2 * pad) * share,
        y: isTitle ? -6 : isParent ? size * 1.3 : item.height / 2 + size * 0.35,
        'text-anchor': share === 0 ? 'start' : share === 1 ? 'end' : 'middle',
        'font-size': size,
        'font-family': 'Arial, sans-serif',
        fill: colour,
        ...(isTitle || item.style?.fill === 'none' ? { class: 'bare', color: colour } : {}),
      },
      [text.length > fits ? `${text.slice(0, fits - 1)}…` : text],
    ),
  ]
}

type Seen = { readonly item: Placed; readonly paint: NonNullable<Placed['paint']> }
function largestByCell(seen: readonly Seen[]): Iterable<Seen> {
  const area = ({ paint }: Seen) => (paint.right - paint.left) * (paint.bottom - paint.top)
  const { left, top, right, bottom } = around(seen.map(({ paint }) => paint)),
    cells = new Map<number, Seen>()
  for (const one of seen) {
    const { paint } = one,
      column = Math.floor((((paint.left + paint.right) / 2 - left) / (right - left)) * columns),
      row = Math.floor((((paint.top + paint.bottom) / 2 - top) / (bottom - top)) * rows),
      cell = row * columns + column,
      before = cells.get(cell)
    if (before === undefined || area(one) > area(before)) cells.set(cell, one)
  }
  return cells.values()
}
function around(boxes: readonly Seen['paint'][]): Seen['paint'] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const box of boxes) {
    left = Math.min(left, box.left)
    top = Math.min(top, box.top)
    right = Math.max(right, box.right)
    bottom = Math.max(bottom, box.bottom)
  }
  return { left, top, right, bottom }
}

/** A small picture of the whole board, made without fonts so that a list of boards can show many. */
export function preview(state: BoardReader, width = 320, height = 180): string {
  const all = scene(state),
    seen = all.flatMap((item) => (item.paint === null ? [] : [{ item, paint: item.paint }]))
  const chosen = new Set(seen.length <= mostFrames ? seen : largestByCell(seen)),
    shown = new Set<string>([...chosen].map((one) => one.item.id))
  const isShown = (end: Connector['from']) => !('id' in end) || shown.has(end.id)
  const edges = [...state.edges.values()].filter(({ from, to }) => isShown(from) || isShown(to)),
    every = Math.ceil(edges.length / mostEdges)
  const picked = edges.filter((_, at) => at % every === 0),
    lines = (picked.length === 0 ? [] : routeEach(picked, all, state.edges.values())).flatMap(({ path }) =>
      isRefusal(path) ? [] : [path],
    )

  const boxes = [
    ...seen.map(({ paint }) => paint),
    ...lines
      .map(reachOf)
      .map((box) => ({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height })),
  ]
  const { left, top, right, bottom } = around(boxes),
    across = right - left,
    down = bottom - top
  const scale = boxes.length === 0 ? 1 : Math.min((width - 24) / across, (height - 24) / down, 0.5)
  /** Nothing gets so thin or small that it cannot be seen. */
  const least = 0.8 / scale

  let letters = pictureLetters,
    marks = mostMarks
  /** Tables, charts, schedules and cards as they are, while there is room. Words that nobody could read are left out. */
  const inside = (item: Placed): readonly Element[] => {
    const content = scale < 0.1 ? undefined : contentMarks(item, '')
    if (content === undefined) return [...branchPaint(item), ...labelPaint(item, state.children.has(item.id), scale)]
    const shown = content
      .filter(({ tag, at }) => tag !== 'text' || Number(at['font-size']) * scale >= 4)
      .slice(0, Math.max(0, marks))
    marks -= shown.length
    // An svg inside another cuts off what is outside it, such as columns that do not fit.
    return [element('svg', { width: item.width, height: item.height }, shown.map(drawn))]
  }
  const parts: Element[] = []
  for (const one of seen) {
    if (!chosen.has(one)) continue
    const { item, paint } = one,
      { artwork, style } = item
    if (artwork?.kind === 'picture') letters -= artwork.data.length
    const isTiny = Math.max(paint.right - paint.left, paint.bottom - paint.top) * scale < 3
    const face = isTiny
      ? [element('rect', { width: Math.max(item.width, least), height: Math.max(item.height, least), fill: '#8794a5' })]
      : artwork?.kind === 'ink'
        ? inkPaint(item)
        : artwork?.kind === 'link' || (artwork?.kind === 'picture' && letters >= 0)
          ? artworkPaint(item)
          : artwork !== undefined
            ? picturePaint(item)
            : [...shapeMarks(item).marks.map(drawn), ...inside(item)]
    const turn = style?.degrees ? ` rotate(${style.degrees} ${item.width / 2} ${item.height / 2})` : ''
    parts.push(
      element('g', { transform: `translate(${tidy(item.x)} ${tidy(item.y)})${turn}`, opacity: style?.opacity }, face),
    )
  }
  for (const path of lines) {
    const [line, ...heads] = strokeMarks(path)
    if (line === undefined) continue
    parts.push(
      element(
        'g',
        {
          transform: `translate(${tidy(path.origin.x)} ${tidy(path.origin.y)})`,
          class: 'line',
          color: path.look.colour,
          ...(path.look.opacity === 1 ? {} : { opacity: path.look.opacity }),
        },
        [
          element('path', { ...line.at, 'stroke-width': Math.max(path.look.width, least) }),
          ...(scale < 0.1
            ? []
            : heads.map((head) =>
                drawn(head.at['stroke'] === undefined ? { ...head, at: { ...head.at, class: 'full' } } : head),
              )),
        ],
      ),
    )
  }
  const ground = state.background?.colour
  const moved = `translate(${tidy(width / 2)} ${tidy(height / 2)}) scale(${Number(scale.toPrecision(4))}) translate(${tidy(-left - across / 2)} ${tidy(-top - down / 2)})`
  const svg = element(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `0 0 ${width} ${height}` },
    [
      ...(ground === undefined ? [] : [element('rect', { width, height, fill: ground })]),
      ...(parts.length === 0 ? [] : [element('style', {}, [schemes]), element('g', { transform: moved }, parts)]),
    ],
  )
  return writeXml(svg, false)
}
