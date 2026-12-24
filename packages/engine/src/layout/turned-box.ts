import { cosine, sine } from '../drawing/layout/turning.ts'
import type { Box } from '../model/connector.ts'

interface Turned extends Box {
  readonly style?: { readonly degrees?: number | undefined; readonly preset?: string | undefined } | undefined
}
/** How far the outline is from the middle, on a way that goes this much along the width and along the height. */
function outTo(preset: string | undefined, across: number, down: number): number {
  if (preset === 'ellipse') return 1 / Math.hypot(across, down)
  return preset === 'diamond' ? 1 / (across + down) : 1 / Math.max(across, down)
}
/**
 * The box whose sides have their middles on the outline of the frame as it is turned. Lines begin and end there,
 * and at 90 degrees it is the very place that the frame takes.
 */
export function boxAsTurned<Frame extends Turned>(
  frame: Frame,
): Frame & { readonly flat?: Pick<Box, 'width' | 'height'> } {
  const { style, x, y, width, height } = frame,
    degrees = style?.degrees ?? 0
  if (degrees === 0 || width === 0 || height === 0) return frame
  const c = Math.abs(cosine(degrees)),
    s = Math.abs(sine(degrees)),
    wide = outTo(style?.preset, c / width, s / height),
    high = outTo(style?.preset, s / width, c / height)
  return {
    ...frame,
    x: x + (width - wide) / 2,
    y: y + (height - high) / 2,
    width: wide,
    height: high,
    flat: { width, height },
  }
}
