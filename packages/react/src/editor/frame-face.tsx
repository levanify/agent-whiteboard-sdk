import { contentMarks, type FontBook, type Artwork as Media, segments } from '@agent-whiteboard/engine'
import { createElement, type PointerEvent, type ReactNode } from 'react'
import { FrameLabel } from './frame-label.tsx'
import type { WorldFrame } from './frame-properties.tsx'

interface Box {
  readonly width: number
  readonly height: number
  readonly left: number
  readonly top: number
  readonly zoom: number
}
interface Face extends Box {
  readonly item: WorldFrame
  readonly x: number
  readonly y: number
  readonly selected: boolean
  readonly fonts: FontBook
  readonly faces: number
  readonly begin: (event: PointerEvent, item: WorldFrame) => void
  readonly select: (item: WorldFrame, recenter: boolean) => void
}
export function FrameFace({
  item,
  x,
  y,
  left,
  top,
  width,
  height,
  zoom,
  selected,
  fonts,
  faces,
  begin,
  select,
}: Face): ReactNode {
  const { style, id, artwork } = item,
    marks = contentMarks(item)
  const box = { left, top, width: width * zoom, height: height * zoom }
  const button = (
    <button
      key={id}
      type="button"
      aria-label={item.label === '' ? id : item.label}
      aria-pressed={selected}
      className="ao-board-frame"
      data-art={artwork?.kind}
      style={
        style === undefined
          ? box
          : {
              left: (item.x - x) * zoom,
              top: (item.y - y) * zoom,
              width: item.width * zoom,
              height: item.height * zoom,
              backgroundColor: style.fill,
              color: style.colour,
              transform: 'rotate(' + String(style.degrees ?? 0) + 'deg)',
              pointerEvents: 'auto',
              clipPath:
                artwork === undefined && style.preset === 'diamond'
                  ? 'polygon(50% 0,100% 50%,50% 100%,0 50%)'
                  : undefined,
            }
      }
      onPointerDown={(event) => begin(event, item)}
      onClick={(event) => {
        if (event.detail === 0) select(item, false)
      }}
    >
      {artwork !== undefined ? (
        <Artwork
          artwork={artwork}
          width={item.width}
          height={item.height}
          zoom={zoom}
          left={style === undefined ? (item.x - x) * zoom : 0}
          top={style === undefined ? (item.y - y) * zoom : 0}
        />
      ) : marks !== undefined ? (
        <Content
          marks={marks}
          width={item.width}
          height={item.height}
          zoom={zoom}
          left={style === undefined ? (item.x - x) * zoom : 0}
          top={style === undefined ? (item.y - y) * zoom : 0}
        />
      ) : (
        <FrameLabel
          key={faces}
          item={item}
          fonts={fonts}
          left={style === undefined ? (item.x - x) * zoom : 0}
          top={style === undefined ? (item.y - y) * zoom : 0}
          zoom={zoom}
        />
      )}
    </button>
  )
  return style === undefined ? (
    button
  ) : (
    <div key={id} style={{ ...box, position: 'absolute', overflow: 'hidden', pointerEvents: 'none' }}>
      {button}
    </div>
  )
}
const inReact = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
/** Tables, charts and schedules, drawn from the same marks as the SVG export. */
function Content({
  marks,
  width,
  height,
  left,
  top,
  zoom,
}: Box & { readonly marks: NonNullable<ReturnType<typeof contentMarks>> }): ReactNode {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', pointerEvents: 'none', left, top, width: width * zoom, height: height * zoom }}
    >
      {marks.map(({ tag, at, text }, key) =>
        createElement(
          tag,
          { key, ...Object.fromEntries(Object.entries(at).map(([name, value]) => [inReact(name), value])) },
          text,
        ),
      )}
    </svg>
  )
}
function Artwork({ artwork, width, height, left, top, zoom }: Box & { readonly artwork: Media }): ReactNode {
  const style = {
    position: 'absolute',
    pointerEvents: 'none',
    left,
    top,
    width: width * zoom,
    height: height * zoom,
  } as const
  if (artwork.kind === 'picture')
    return <img alt="" draggable={false} style={style} src={'data:' + artwork.type + ';base64,' + artwork.data} />
  return (
    <svg aria-hidden="true" style={style} viewBox={'0 0 ' + width + ' ' + height}>
      {segments(artwork.samples, artwork.width, artwork.colour).map(({ path, stroke }, i) => (
        <path key={i} d={path} stroke={stroke.colour} strokeWidth={stroke.width} strokeLinecap="round" fill="none" />
      ))}
    </svg>
  )
}
