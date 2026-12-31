import { Result } from 'effect'
import { fromBase64 } from '../drawing/charts/base64.ts'
import type { Instruction } from '../drawing/model/drawing.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { ancestry, type BoardReader, type Frame, origin } from '../model/frame.ts'
import { liveEmbed, webAddress } from '../model/link.ts'
import { type Picture, type Sample, shownPart, simplify } from '../model/media.ts'
import { objectId } from '../model/spatial-index.ts'
import { type Element, element } from '../xml/element.ts'
import { fitted } from './measure.ts'

/** How much of a highlighter hides what is under it. */
export const highlighterOpacity = 0.4

type Segment = Extract<Instruction, { readonly kind: 'path' }> & {
  readonly stroke: { readonly width: number; readonly colour: string }
}
export function segments(samples: readonly Sample[], width: number, colour: string, smooth = false) {
  if (smooth) return curves(samples, width, colour)
  const paths: Segment[] = []
  let previous: Sample | undefined
  for (const point of simplify(samples)) {
    if (previous !== undefined) {
      const path = 'M' + previous.x + ' ' + previous.y + 'L' + point.x + ' ' + point.y
      paths.push({
        kind: 'path',
        path,
        stroke: { colour, width: width * ((previous.pressure + point.pressure) / 2), cap: 'round' },
      })
    }
    previous = point
  }
  return paths
}
/** Curves that turn at the samples, joined halfway between them. They stay inside the box of the samples. */
function curves(samples: readonly Sample[], width: number, colour: string): Segment[] {
  const paths: Segment[] = []
  let from = samples[0]
  for (const [index, at] of samples.entries()) {
    if (index === 0 || from === undefined) continue
    const next = samples[index + 1],
      to = next === undefined ? at : { ...at, x: (at.x + next.x) / 2, y: (at.y + next.y) / 2 }
    const step = next === undefined ? `L${at.x} ${at.y}` : `Q${at.x} ${at.y} ${to.x} ${to.y}`,
      thick = width * at.pressure,
      last = paths.at(-1)
    if (last?.stroke.width === thick) paths[paths.length - 1] = { ...last, path: last.path + step }
    else
      paths.push({
        kind: 'path',
        path: `M${from.x} ${from.y}${step}`,
        stroke: { colour, width: thick, cap: 'round', join: 'round' },
      })
    from = to
  }
  return paths
}
function picturePaint(id: string, picture: Picture, width: number, height: number): readonly Element[] {
  const { type, data, across, down, crop, corner = 0, border, alt } = picture,
    part = shownPart(picture),
    round = Math.min(corner, width / 2, height / 2),
    name = `art_${id}`
  const image = element(
    'image',
    {
      href: `data:${type};base64,${data}`,
      ...(crop === undefined ? { width, height } : { width: across, height: down }),
      ...(alt === undefined ? {} : { role: 'img', 'aria-label': alt }),
    },
    alt === undefined ? [] : [element('title', {}, [alt])],
  )
  const shown =
    crop === undefined
      ? image
      : element(
          'svg',
          { width, height, viewBox: `${part.x} ${part.y} ${part.width} ${part.height}`, overflow: 'hidden' },
          [image],
        )
  const parts =
    round === 0
      ? [shown]
      : [
          element('clipPath', { id: name }, [element('rect', { width, height, rx: round })]),
          element('g', { 'clip-path': `url(#${name})` }, [shown]),
        ]
  if (border !== undefined) {
    const thick = Math.min(border.width, width / 2, height / 2)
    parts.push(
      element('rect', {
        x: thick / 2,
        y: thick / 2,
        width: width - thick,
        height: height - thick,
        rx: Math.max(0, round - thick / 2),
        fill: 'none',
        stroke: border.colour,
        'stroke-width': thick,
      }),
    )
  }
  return parts
}
/** The host as the browser sees it, so that a look-alike name in other letters shows as xn--. */
export function linkWords(address: string) {
  const url = webAddress(address)
  return {
    host: url?.host ?? address,
    whole: url === undefined ? address : url.host + (url.pathname + url.search + url.hash).replace(/^\/$/, ''),
  }
}
export const linkHead = 52
function linkPaint(title: string, address: string, width: number, height: number): readonly Element[] {
  const { host, whole } = linkWords(address),
    service = liveEmbed(address)?.service,
    says = (x: number, y: number, size: number, fill: string, text: string, more = {}) =>
      element('text', { x, y, 'font-family': 'Arial', 'font-size': size, fill, ...more }, [text])
  const middle = { 'text-anchor': 'middle' },
    bold = { 'font-weight': 'bold' },
    letter = (service ?? host.replace(/^www\./, '')).slice(0, 1).toUpperCase()
  return [
    element('rect', {
      x: 0.5,
      y: 0.5,
      width: width - 1,
      height: height - 1,
      rx: 8,
      fill: '#ffffff',
      stroke: '#cfd3db',
    }),
    element('rect', { x: 12, y: 12, width: 32, height: 32, rx: 6, fill: '#e3eef7' }),
    says(28, 33, 15, '#214263', letter, { ...middle, ...bold }),
    says(54, 26, 14, '#192738', fitted(title.trim() === '' ? host : title, (width - 112) * 0.85), bold),
    says(54, 43, 12, '#5b6b7d', fitted(whole, width - 112)),
    ...(service === undefined || height < linkHead + 60
      ? []
      : [
          element('rect', {
            x: 12,
            y: linkHead + 4,
            width: width - 24,
            height: height - linkHead - 16,
            rx: 6,
            fill: '#eef2f7',
          }),
          says(width / 2, linkHead + (height - linkHead) / 2 + 28, 13, '#5b6b7d', service, middle),
        ]),
  ]
}
/** A picture, stroke or link card as SVG, so the editor and the SVG export draw the same thing. */
export function artworkPaint(item: Painted): readonly Element[] {
  const paint = straightPaint(item),
    transform = mirror(item)
  return transform === undefined ? paint : [element('g', { transform }, paint)]
}
type Painted = Pick<Frame, 'id' | 'label' | 'width' | 'height' | 'artwork' | 'style'>
/** Turns a picture or a stroke the other way round in its frame. The words on a link card stay as they are. */
export function mirror({ artwork, style, width, height }: Pick<Painted, 'artwork' | 'style' | 'width' | 'height'>) {
  const { flipX, flipY } = style ?? {}
  if (artwork?.kind === 'link' || !(flipX || flipY)) return undefined
  return `matrix(${flipX ? -1 : 1} 0 0 ${flipY ? -1 : 1} ${flipX ? width : 0} ${flipY ? height : 0})`
}
function straightPaint({ id, label, width, height, artwork }: Painted): readonly Element[] {
  if (artwork === undefined) return []
  if (artwork.kind === 'picture') return picturePaint(id, artwork, width, height)
  if (artwork.kind === 'link') return linkPaint(label, artwork.address, width, height)
  const lines = segments(artwork.samples, artwork.width, artwork.colour, artwork.smooth).map(({ path, stroke }) =>
    element('path', {
      d: path,
      fill: 'none',
      stroke: stroke.colour,
      'stroke-width': stroke.width,
      'stroke-linecap': 'round',
      ...(artwork.smooth ? { 'stroke-linejoin': 'round' } : {}),
    }),
  )
  // As one group, so that a stroke that crosses itself is not darker there.
  return artwork.highlighter ? [element('g', { opacity: highlighterOpacity }, lines)] : lines
}
interface Media {
  readonly instructions: readonly Instruction[]
  readonly samples?: readonly Sample[]
  readonly bytes?: Uint8Array
}

export function media(state: BoardReader | undefined, id: string): Media | Refusal {
  const key = readAs(objectId, id)
  if (state === undefined || Result.isFailure(key)) return missing()
  const chain = ancestry(state, key.success)
  if (isRefusal(chain)) return missing()
  if (chain.some((item) => item.hidden)) return denied()
  const item = chain.at(-1)
  if (item?.artwork === undefined || item.artwork.kind === 'link') return missing()
  const { x, y } = origin(chain),
    art = item.artwork
  if (art.kind === 'picture') {
    const frame = { x, y, width: item.width, height: item.height }
    const part = shownPart(art)
    const crop = {
      left: part.x / art.across,
      top: part.y / art.down,
      right: 1 - (part.x + part.width) / art.across,
      bottom: 1 - (part.y + part.height) / art.down,
    }
    return {
      bytes: fromBase64(art.data),
      instructions: [{ kind: 'picture', media: id, frame, ...(art.crop === undefined ? {} : { crop }) }],
    }
  }
  const samples = art.samples.map((p) => ({ x: x + p.x, y: y + p.y, pressure: p.pressure }))
  const lines = segments(samples, art.width, art.colour, art.smooth)
  return {
    samples,
    instructions: art.highlighter
      ? [{ kind: 'group', matrix: [1, 0, 0, 1, 0, 0], opacity: highlighterOpacity, inside: lines }]
      : lines,
  }
}
const missing = () => refuse('deleted', 'Choose an existing media object')
const denied = () => refuse('not_allowed', 'Choose a visible media object')
