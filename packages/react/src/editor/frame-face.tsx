import {
  contentMarks,
  type FontBook,
  frameExtras,
  labelMarks,
  type Mark,
  shapeMarks,
  titleHeight,
} from '@agent-whiteboard/engine'
import { memo, type ReactNode, useId } from 'react'
import { Icon } from '../controls/icon.tsx'
import { phrase } from '../language/phrase.ts'
import { Artwork } from './artwork.tsx'
import { Formula } from './formula.tsx'
import type { WorldFrame } from './frame-properties.tsx'
import { LinkCard } from './links.tsx'
import { Marks } from './marks.tsx'
import { schemeOn } from './on-canvas.ts'
import { OnFrame, type Reacting } from './on-frame.tsx'

interface Face {
  readonly item: WorldFrame
  /** What a screen reader calls it, and what it says of it after that. */
  readonly name: string
  readonly about: string
  /** The part of the board on which it shows. What its parent cuts off is outside. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly selected: boolean
  /** In front of the others while it is dragged. */
  readonly isLifted: boolean
  /** Its words are too small to be read, so they are left out. They are most of what a board is made of. */
  readonly isTiny: boolean
  /** On a filled frame, and not on the canvas itself. */
  readonly isOnPaper: boolean
  readonly fonts: FontBook
  readonly faces: number
  readonly reacting: Reacting
  /** The size of a pixel in units of the board. It is only looked at if `needsPixel` says so. */
  readonly pixel: number
}
/** Whether the words on it are less than two pixels high. */
export const isTooSmall = ({ style }: WorldFrame, zoom: number): boolean => (style?.size ?? 14) * zoom < 2
/** Whether something on it does not grow with the board. */
export const needsPixel = ({ link, artwork, style }: WorldFrame): boolean =>
  link !== undefined ||
  (style?.outline !== undefined && style.fill === 'none') ||
  artwork?.kind === 'link' ||
  artwork?.kind === 'ink'
/**
 * One frame, drawn from the same marks as the SVG export. A button in its shape lies on top of the drawing.
 * All of it is in units of the board, and presses are heard by the canvas. So nothing here changes when the board is
 * moved or zoomed or another frame is chosen, and thousands of them can stay as they are.
 */
export const FrameFace = memo(function FrameFace(props: Face): ReactNode {
  const { name, about, x, y, width, height, selected, isLifted, isTiny, isOnPaper } = props,
    { item, fonts, faces, reacting, pixel } = props,
    { style, artwork, link } = item,
    { marks, edge, clip, inside } = shapeMarks(item),
    above = titleHeight(item),
    isBare = style?.fill === 'none',
    at = { x: item.x - x, y: item.y - y }
  return (
    <div
      className="ao-board-spot"
      style={{ transform: `translate(${x}px, ${y}px)`, width, height, zIndex: isLifted ? 1 : undefined }}
    >
      <div
        className="ao-board-face"
        style={{
          width: item.width,
          height: item.height,
          transform: `translate(${at.x}px, ${at.y}px) rotate(${style?.degrees ?? 0}deg)`,
        }}
      >
        <svg aria-hidden="true" opacity={style?.opacity} style={schemeOn(isOnPaper)}>
          {artwork === undefined ? (
            <>
              <Marks marks={marks} onto={isBare} />
              {isBare && style.outline !== undefined ? (
                // A thin line is hard to hit, and there is nothing inside it.
                <path
                  className="ao-board-grab"
                  d={inside}
                  strokeWidth={Math.max(style.borderWidth ?? 1, 14 * pixel)}
                  data-grab={item.id}
                />
              ) : null}
              {isTiny ? (
                <Marks marks={[...(contentMarks(item) ?? []), ...edge].filter(({ tag }) => tag !== 'text')} />
              ) : (
                <Inside key={faces} item={item} fonts={fonts} edge={edge} clip={clip} onto={isBare || above > 0} />
              )}
            </>
          ) : (
            <Artwork item={item} pixel={pixel} />
          )}
          {isTiny ? null : <Extras key={`x${faces}`} item={item} fonts={fonts} />}
        </svg>
        <button
          type="button"
          data-frame={item.id}
          aria-label={name}
          aria-description={about === '' ? undefined : about}
          aria-pressed={selected}
          className="ao-board-frame"
          data-art={artwork?.kind}
          style={{
            top: -above,
            height: item.height + above,
            clipPath: artwork === undefined && inside !== undefined ? `path("${inside}")` : undefined,
          }}
        />
        <OnFrame key={`o${faces}`} item={item} fonts={fonts} {...reacting} />
        {artwork?.kind === 'link' ? <LinkCard item={item} address={artwork.address} pixel={pixel} /> : null}
      </div>
      {link === undefined ? null : (
        <a
          draggable={false}
          className="ao-board-link"
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          title={phrase('Open {link}', { link })}
          aria-label={phrase('Open {link}', { link })}
          style={{
            left: Math.min(at.x + item.width, width) - 26 * pixel,
            top: Math.max(at.y, 0) + 4 * pixel,
            transform: `scale(${pixel})`,
          }}
          // The canvas takes the pointer first, and then the click would go to the canvas.
          onPointerDown={(event) => {
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerUp={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Icon name="link" />
        </a>
      )}
    </div>
  )
})
const Extras = ({ item, fonts }: Pick<Face, 'item' | 'fonts'>): ReactNode => <Marks marks={frameExtras(item, fonts)} />
/** The label, or the table, chart or schedule in its place. */
function Inside({
  item,
  fonts,
  edge,
  clip,
  onto,
}: {
  readonly item: WorldFrame
  readonly fonts: FontBook
  readonly edge: readonly Mark[]
  readonly clip: string | undefined
  readonly onto: boolean
}): ReactNode {
  const id = useId(),
    content = contentMarks(item)
  if (item.formula !== undefined)
    return (
      <>
        <Formula item={item} onto={onto} />
        <Marks marks={edge} onto={onto} />
      </>
    )
  if (content !== undefined) return <Marks marks={[...content, ...edge]} />
  const { marks } = labelMarks(item, fonts)
  if (clip === undefined && onto) return <Marks marks={marks} onto />
  // These words reach past their shape, onto the canvas. In the dark they have an edge in the colour of the shape.
  if (clip === undefined)
    return (
      <g
        style={{
          paintOrder: 'stroke',
          stroke: `light-dark(transparent, ${item.style?.fill ?? '#ffffff'})`,
          strokeWidth: 3,
        }}
      >
        <Marks marks={marks} />
      </g>
    )
  return (
    <>
      <clipPath id={id}>
        <path d={clip} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <Marks marks={marks} onto={onto} />
      </g>
    </>
  )
}
