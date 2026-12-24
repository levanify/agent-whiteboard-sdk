import { type FontBook, labelLayout, plain, shapePath } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import type { WorldFrame } from './frame-properties.tsx'

interface Label {
  readonly item: WorldFrame
  readonly fonts: FontBook
  readonly left: number
  readonly top: number
  readonly zoom: number
}

export function FrameLabel({ item, fonts, left, top, zoom }: Label): ReactNode {
  const { label, width, height } = item
  if (label === '' && item.entity !== 'sequence') return null
  const { preset, colour, size, bold, italic } = item.style ?? plain
  const shape = shapePath(
    preset === 'diamond' ? 'diamond' : 'rect',
    width,
    item.entity === 'sequence' ? Math.min(height, 40) : height,
  )
  if (shape === undefined) return null
  const font = { family: 'Arial', bold, italic }
  const box = shape.textFrame
  const layout = labelLayout(label, font, colour, size, box, fonts)
  return (
    <svg
      aria-hidden="true"
      viewBox={'0 0 ' + String(width) + ' ' + String(height)}
      style={{ position: 'absolute', pointerEvents: 'none', left, top, width: width * zoom, height: height * zoom }}
    >
      {item.entity === 'sequence' && height > 40 ? (
        <line x1={width / 2} x2={width / 2} y1={40} y2={height} strokeDasharray="5 3" stroke={colour} />
      ) : null}
      {layout.lines.map(({ line, laid, top, paragraph }) => (
        <text
          key={String(paragraph) + '/' + String(line.from)}
          x={box.x + box.width / 2}
          y={top + line.baseline}
          textAnchor="middle"
          fontFamily={font.family}
          fontSize={size}
          fontWeight={bold ? 'bold' : 'normal'}
          fontStyle={italic ? 'italic' : 'normal'}
          fill={colour}
        >
          {laid.shaped.text.slice(line.from, line.to)}
        </text>
      ))}
    </svg>
  )
}
