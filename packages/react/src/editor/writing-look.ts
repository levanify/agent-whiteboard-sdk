import { cssFont, type FontBook, labelPlace, plain } from '@agent-whiteboard/engine'
import type { CSSProperties } from 'react'
import type { WorldFrame } from './frame-properties.tsx'

/** The label field looks like the label it is for. */
export function writingLook(frame: WorldFrame): CSSProperties {
  const style = frame.style ?? plain,
    isCode = style.preset === 'code'
  return {
    textAlign: style.align ?? (isCode || frame.card !== undefined ? 'left' : 'center'),
    fontFamily: cssFont(isCode ? { font: style.font ?? 'Courier New' } : style),
    fontWeight: style.bold || frame.card !== undefined ? 700 : 400,
    fontStyle: style.italic ? 'italic' : 'normal',
  }
}

/** A box of words is all that these are, so the field takes their place. */
const boxes = new Set<string>(['rect', 'note', 'text', 'section', 'code'])
/** What stays of a shape or a lane while its words are in the field, or nothing if the field takes its place. */
export const wordless = (frame: WorldFrame): WorldFrame | undefined =>
  frame.lane === undefined && boxes.has(frame.style?.preset ?? 'rect')
    ? undefined
    : { ...frame, label: '' as typeof frame.label, runs: undefined }

const border = 2,
  least = { width: 120, height: 48 }
/** Where the field stands and how far inside it the text is, so that the words stay where the label shows them. */
export function writingPlace(
  frame: WorldFrame,
  fonts: FontBook,
  at: { readonly x: number; readonly y: number },
  zoom: number,
) {
  const { look, frame: box, align, vertical, isTitle } = labelPlace(frame, fonts),
    // The title of a section is above it, so the field is only around the title.
    outer = isTitle
      ? { x: box.x - 4 / zoom, y: box.y - 4 / zoom, width: box.width + 8 / zoom, height: box.height + 8 / zoom }
      : { x: 0, y: 0, width: frame.width, height: frame.height }
  const width = Math.max(least.width, outer.width * zoom),
    height = isTitle ? outer.height * zoom : Math.max(least.height, outer.height * zoom)
  // A field for a small frame is larger than it, by the same on all sides.
  const across = (width - outer.width * zoom) / 2,
    down = (height - outer.height * zoom) / 2,
    left = (box.x - outer.x) * zoom + across,
    top = (box.y - outer.y) * zoom + down
  const letters = look.size * zoom,
    fontSize = Math.max(11, letters),
    // Letters that are larger here than on the board need more room, or a word would break only while it is written.
    more = (box.width * zoom * (fontSize / letters - 1)) / 2
  const inside = [top, width - left - box.width * zoom - more, height - top - box.height * zoom, left - more]
  return {
    left: at.x + outer.x * zoom - across,
    top: at.y + outer.y * zoom - down,
    width,
    height,
    padding: inside.map((side) => `${Math.max(0, side - border)}px`).join(' '),
    fontSize,
    textAlign: align,
    alignContent: vertical === 'top' ? 'start' : vertical === 'bottom' ? 'safe end' : 'safe center',
  }
}
