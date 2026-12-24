import { segments } from './media.ts'
import { contentMarks } from './content.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { shapePath } from '../drawing/layout/shape-path.ts'
import { type FontBook } from '../drawing/fonts/font-book.ts'
import { bytesOfText } from '../xml/encoding.ts'
import { element, type Element } from '../xml/element.ts'
import { writeXml } from '../xml/write.ts'
import { crop, plain, labelLayout } from './label.ts'
import type { z } from 'zod'
import { scene, type BoardReader } from '../model/frame.ts'
import { mapDiagram } from './mind-map.ts'
import { routes, semanticLabels } from './routes.ts'

const translated = (x: number, y: number) => 'translate(' + x + ' ' + y + ')'

export function vector(state: BoardReader | undefined, bounds: z.input<typeof crop>, fonts: FontBook) {
  if (state === undefined) return refuse('deleted', 'Open the board before exporting')
  const region = crop.safeParse(bounds)
  if (!region.success) return refuse('invalid', 'Choose positive export dimensions')
  const { x, y, width, height } = region.data
  const right = x + width,
    bottom = y + height
  if (!Number.isFinite(right) || !Number.isFinite(bottom) || right <= x || bottom <= y)
    return refuse('invalid', 'Choose representable bounds')
  const definitions: Element[] = [],
    contents: Element[] = []
  const warnings = new Set<string>()
  for (const item of scene(state)) {
    if (item.branches !== undefined) {
      for (const { node, preview, visible, path } of mapDiagram(item, { left: x, top: y, right, bottom })) {
        const parts: Element[] = []
        if (path !== undefined)
          parts.push(element('path', { d: path, stroke: '#496581', 'stroke-width': 2, fill: 'none' }))
        if (visible) {
          if (preview !== node.label) warnings.add('A mind map label was shortened to fit its branch')
          parts.push(
            element('rect', { x: -84, y: -26, width: 168, height: 52, rx: 10, fill: '#e3eef7', stroke: '#496581' }),
            element(
              'text',
              { 'font-family': 'Arial', 'font-size': 13, 'text-anchor': 'middle', x: 0, y: 4, fill: '#192738' },
              [preview],
            ),
          )
        }
        contents.push(element('g', { transform: translated(node.x - x, node.y - y) }, parts))
      }
    }
    const paint = item.paint
    if (paint === null || paint.right <= x || paint.left >= right || paint.bottom <= y || paint.top >= bottom) continue
    const { fill, colour, preset, bold, italic, size } = item.style ?? plain
    const shape = shapePath(
      preset === 'diamond' ? 'diamond' : 'rect',
      item.width,
      item.entity === 'sequence' ? Math.min(40, item.height) : item.height,
    )
    if (shape === undefined) return refuse('unsupported', 'Choose a shape supported by the drawing provider')
    const clip = element('rect', {
      x: paint.left - item.x,
      y: paint.top - item.y,
      width: paint.right - paint.left,
      height: paint.bottom - paint.top,
    })
    definitions.push(element('clipPath', { id: item.id }, [clip]))
    const angle = item.style?.degrees ?? 0
    const rotate = (content: readonly Element[]) =>
      angle === 0
        ? content
        : [
            element(
              'g',
              {
                transform: 'rotate(' + angle + ' ' + item.width / 2 + ' ' + item.height / 2 + ')',
              },
              content,
            ),
          ]
    const art = item.artwork
    if (art !== undefined) {
      const rendered =
        art.kind === 'picture'
          ? [
              element('image', {
                href: 'data:' + art.type + ';base64,' + art.data,
                width: item.width,
                height: item.height,
              }),
            ]
          : segments(art.samples, art.width, art.colour).map((part) =>
              element('path', {
                d: part.path,
                fill: 'none',
                stroke: part.stroke.colour,
                'stroke-width': part.stroke.width,
                'stroke-linecap': 'round',
              }),
            )
      contents.push(
        element(
          'g',
          { transform: translated(item.x - x, item.y - y), 'clip-path': 'url(#' + item.id + ')' },
          rotate(rendered),
        ),
      )
      continue
    }
    const paths = shape.paths.map((outline) => element('path', { d: outline.path, fill, stroke: '#44566c' }))
    if (item.entity === 'sequence' && item.height > 40)
      paths.push(
        element('line', {
          x1: item.width / 2,
          y1: 40,
          x2: item.width / 2,
          y2: item.height,
          'stroke-dasharray': '5 3',
          stroke: colour,
        }),
      )
    const inside = contentMarks(item)
    if (inside !== undefined) {
      const drawn = inside.map((mark) => element(mark.tag, mark.at, mark.text === undefined ? [] : [mark.text]))
      contents.push(
        element(
          'g',
          { transform: translated(item.x - x, item.y - y), 'clip-path': 'url(#' + item.id + ')' },
          rotate([...paths, ...drawn]),
        ),
      )
      continue
    }
    const font = { family: 'Arial', bold, italic }
    const layout = labelLayout(item.label, font, colour, size, shape.textFrame, fonts)
    for (const problem of layout.notExact) warnings.add(problem)
    const labels = layout.lines.map(({ line, top, laid }) =>
      element(
        'text',
        {
          x: shape.textFrame.x + shape.textFrame.width / 2,
          y: top + line.baseline,
          'text-anchor': 'middle',
          'font-size': size,
          'font-family': font.family,
          'font-weight': bold ? 'bold' : 'normal',
          'font-style': italic ? 'italic' : 'normal',
          fill: colour,
        },
        [laid.shaped.text.slice(line.from, line.to)],
      ),
    )
    contents.push(
      element(
        'g',
        { transform: translated(item.x - x, item.y - y), 'clip-path': 'url(#' + item.id + ')' },
        rotate([...paths, ...labels]),
      ),
    )
  }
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
      element('g', { transform: translated(edge.origin.x - x, edge.origin.y - y) }, [
        element('path', { d: edge.arrow.path, stroke: '#192738', 'stroke-width': 2, fill: 'none' }),
        ...semanticLabels(edge).map(({ x, y, text }) =>
          element('text', { x, y, 'text-anchor': 'middle', 'font-size': 12, 'font-family': 'Arial', fill: '#192738' }, [
            text,
          ]),
        ),
        ...edge.arrow.heads.map((head) =>
          element('path', {
            d: head.path,
            ...(edge.semantic?.kind === 'inheritance' ? { fill: '#ffffff', stroke: '#192738' } : { fill: '#192738' }),
          }),
        ),
        element(
          'text',
          {
            x: edge.label.x - edge.origin.x,
            y: edge.label.y - edge.origin.y - 4,
            'text-anchor': 'middle',
            'font-family': 'Arial',
          },
          [edge.label.text],
        ),
      ]),
    )
  }
  const svg = element(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: '0 0 ' + width + ' ' + height, overflow: 'hidden' },
    [element('defs', {}, definitions), ...contents],
  )
  return { bytes: bytesOfText(writeXml(svg)), fontPolicy: 'live text', rasterized: [], warnings: Array.from(warnings) }
}
