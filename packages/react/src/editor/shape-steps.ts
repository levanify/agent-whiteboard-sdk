import { firstStyle, type Recognised, type Theme } from '@agent-whiteboard/engine'
import type { Command } from './frame-properties.tsx'
import { endAt, type Grounds } from './line-ends.tsx'
import { finePen, type Pen } from './pens.ts'
import { newFrameId } from './steps.ts'

const tidy = (n: number): number => Math.round(n * 100) / 100
const presets = { rectangle: 'rect', diamond: 'diamond', triangle: 'triangle', ellipse: 'ellipse' } as const

/**
 * The edits that put a recognised shape on the board in the place of the stroke. It has the colour and the width of the
 * pen. As long as nobody chose any, it looks like other new things on this board.
 */
export function shapeSteps(
  found: Recognised,
  pen: Pen,
  grounds: Grounds,
  zoom: number,
  theme?: Theme,
): readonly Command[] {
  const colour = pen.colour === finePen.colour ? undefined : pen.colour,
    thick = pen.width === finePen.width ? undefined : pen.width
  if ('from' in found) {
    const from = endAt(grounds, found.from, zoom).end,
      to = endAt(grounds, found.to, zoom, 'id' in from ? from.id : undefined).end
    const toHead = found.kind === 'line' ? 'none' : null
    const look = colour === undefined && theme !== undefined ? {} : { colour: pen.colour }
    return [{ edit: 'connectFrames', from, to, line: 'straight', toHead, width: pen.width, ...look }]
  }
  const id = newFrameId(),
    { x, y, width, height } = found
  const size = { width: Math.max(0.01, tidy(width)), height: Math.max(0.01, tidy(height)) }
  return [
    { edit: 'addFrame', id, x: tidy(x), y: tidy(y), ...size, label: '', clip: true },
    {
      edit: 'styleFrame',
      id,
      ...firstStyle(presets[found.kind], theme),
      ...(colour && { borderColour: colour }),
      ...(thick && { borderWidth: thick }),
    },
  ]
}
