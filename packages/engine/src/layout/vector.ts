import { Result } from 'effect'
import type { FontBook } from '../drawing/fonts/font-book.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { altOf } from '../model/about.ts'
import { type BoardReader, scene } from '../model/frame.ts'
import { type Element, element } from '../xml/element.ts'
import { bytesOfText } from '../xml/encoding.ts'
import { writeXml } from '../xml/write.ts'
import { type ConnectorMark, connectorMarks } from './connector-marks.ts'
import { contentMarks, type Mark } from './content.ts'
import { groundPaint } from './ground.ts'
import { crop, frameExtras, labelMarks } from './label.ts'
import { artworkPaint } from './media.ts'
import { mapDiagram } from './mind-map.ts'
import { routes } from './routes.ts'
import { shapeMarks } from './shape-marks.ts'

const elementOfMark = ({ tag, at, text, inside = [] }: ConnectorMark): Element =>
  element(tag, at, text === undefined ? inside.map(elementOfMark) : [text])
const translated = (x: number, y: number) => 'translate(' + x + ' ' + y + ')'

export function vectorOn(
  state: BoardReader | undefined,
  bounds: typeof crop.Encoded,
  fonts: FontBook,
  today: string,
  /** Leaves out what lies under everything, so that what is behind the picture shows. */
  isClear = false,
) {
  if (state === undefined) return refuse('deleted', 'Open the board before exporting')
  const region = readAs(crop, bounds)
  if (Result.isFailure(region)) return refuse('invalid', 'Choose positive export dimensions')
  const { x, y, width, height } = region.success
  const right = x + width,
    bottom = y + height
  if (!Number.isFinite(right) || !Number.isFinite(bottom) || right <= x || bottom <= y)
    return refuse('invalid', 'Choose representable bounds')
  const definitions: Element[] = [],
    contents: Element[] =
      state.background === undefined || isClear ? [] : [...groundPaint(state.background, { x, y, width, height })],
    /** These lie above all frames and below the lines, as on the screen. */
    branches: Element[] = []
  const warnings = new Set<string>()
  for (const item of scene(state)) {
    if (item.branches !== undefined) {
      for (const { node, preview, visible, path, look, badge } of mapDiagram(item, {
        left: x,
        top: y,
        right,
        bottom,
      })) {
        const parts: Element[] = [],
          { stroke, fill, ink, family, onStroke } = look
        const write = (says: string, more: Parameters<typeof element>[1]) =>
          element('text', { 'font-family': family, 'font-size': 13, 'text-anchor': 'middle', x: 0, y: 4, ...more }, [
            says,
          ])
        if (path !== undefined) parts.push(element('path', { d: path, stroke, 'stroke-width': 2, fill: 'none' }))
        if (visible) {
          if (preview !== node.label) warnings.add('A mind map label was shortened to fit its branch')
          parts.push(
            element('rect', { x: -84, y: -26, width: 168, height: 52, rx: 10, fill, stroke }),
            write(preview, { fill: ink, ...(node.bold === true ? { 'font-weight': 'bold' } : {}) }),
          )
          if (badge !== undefined)
            parts.push(
              element('rect', { ...badge.box, fill: stroke }),
              write(badge.says, { x: badge.x, y: badge.y + 4, 'font-size': 12, fill: onStroke }),
            )
        }
        branches.push(element('g', { transform: translated(node.x - x, node.y - y) }, parts))
      }
    }
    const paint = item.paint
    if (paint === null || paint.right <= x || paint.left >= right || paint.bottom <= y || paint.top >= bottom) continue
    const clip = element('rect', {
      x: paint.left - item.x,
      y: paint.top - item.y,
      width: paint.right - paint.left,
      height: paint.bottom - paint.top,
    })
    definitions.push(element('clipPath', { id: item.id }, [clip]))
    const angle = item.style?.degrees ?? 0,
      alt = altOf(item)
    const put = (content: readonly Element[]) => {
      const drawn = element(
        'g',
        {
          transform: translated(item.x - x, item.y - y),
          'clip-path': 'url(#' + item.id + ')',
          opacity: item.style?.opacity,
        },
        [
          ...(alt === undefined ? [] : [element('title', {}, [alt])]),
          ...(angle === 0
            ? content
            : [
                element(
                  'g',
                  { transform: 'rotate(' + angle + ' ' + item.width / 2 + ' ' + item.height / 2 + ')' },
                  content,
                ),
              ]),
        ],
      )
      const to = item.artwork?.kind === 'link' ? item.artwork.address : item.link
      contents.push(to === undefined ? drawn : element('a', { href: to, target: '_blank' }, [drawn]))
    }
    const drawn = (marks: readonly Mark[]) =>
      marks.map(({ tag, at, text, link }) => {
        const shown = element(tag, at, text === undefined ? [] : [text])
        // A link cannot hold another one, and the one of the whole frame is around all of this.
        return link === undefined || item.link !== undefined
          ? shown
          : element('a', { href: link, target: '_blank' }, [shown])
      })
    const extras = drawn(frameExtras(item, fonts))
    if (item.artwork !== undefined) {
      put([...artworkPaint(item), ...extras])
      continue
    }
    const face = shapeMarks(item),
      inside = contentMarks(item, today)
    if (inside !== undefined) {
      put([...drawn([...face.marks, ...inside, ...face.edge]), ...extras])
      continue
    }
    const label = labelMarks(item, fonts)
    if (face.clip === undefined) {
      put([...drawn(face.marks), ...drawn(label.marks), ...extras])
      continue
    }
    definitions.push(element('clipPath', { id: item.id + '-shape' }, [element('path', { d: face.clip })]))
    put([
      ...drawn(face.marks),
      element('g', { 'clip-path': 'url(#' + item.id + '-shape)' }, drawn(label.marks)),
      ...extras,
    ])
  }
  contents.push(...branches)
  const edges = routes(state)
  if (isRefusal(edges)) return edges
  for (const edge of edges) {
    if (
      edge.points.every((p) => p.x < x) ||
      edge.points.every((p) => p.x > right) ||
      edge.points.every((p) => p.y < y) ||
      edge.points.every((p) => p.y > bottom)
    )
      continue
    contents.push(
      element(
        'g',
        { transform: translated(edge.origin.x - x, edge.origin.y - y) },
        connectorMarks(edge).map(elementOfMark),
      ),
    )
  }
  const svg = element(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: '0 0 ' + width + ' ' + height, overflow: 'hidden' },
    [element('defs', {}, definitions), ...contents],
  )
  return {
    bytes: bytesOfText(writeXml(svg)),
    fontPolicy: 'live text',
    rasterized: [],
    warnings: [...warnings],
  }
}
