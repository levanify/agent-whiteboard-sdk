import { type Box, placeIndex, type Region } from '@agent-whiteboard/engine'
import type { CSSProperties } from 'react'
import type { WorldFrame } from './frame-properties.tsx'

/**
 * A colour for what is drawn on the canvas itself. In the dark it is lighter, or it could not be told from the canvas.
 * The board keeps the colour that was chosen.
 */
export const onCanvas = (colour: string): string =>
  `light-dark(${colour}, oklch(from ${colour} max(l, calc(0.92 - 0.6 * l)) c h))`

/** The colour of the words in a frame, for what is written there by the page and not by the board. */
export const inkOn = ({ style }: Partial<Pick<WorldFrame, 'style'>>): string =>
  style?.fill === 'none' ? onCanvas(style.colour) : (style?.colour ?? '#192738')

type Held = Box & Partial<Pick<WorldFrame, 'id' | 'style' | 'artwork'>>
type Under = (region: Region) => readonly WorldFrame[]
const isPaper = ({ style, artwork, hidden }: WorldFrame): boolean =>
  artwork === undefined && hidden !== true && style?.fill !== 'none'
/** For each state of a board, since the frames and the lines both ask. */
const answers = new WeakMap<readonly WorldFrame[], (item: Held) => boolean>(),
  sorted = new WeakMap<readonly WorldFrame[], { readonly all: ReadonlySet<WorldFrame>; readonly under: Under }>()
function papersIn(frames: readonly WorldFrame[]) {
  const known = sorted.get(frames)
  if (known !== undefined) return known
  const made = { all: new Set(frames), under: placeIndex(frames.filter(isPaper)).within }
  sorted.set(frames, made)
  return made
}
/** Sorting thousands of frames at each step of a drag takes long, so only the few that moved are looked at one by one. */
function papersWithMoved(frames: readonly WorldFrame[], saved: readonly WorldFrame[]): Under {
  const { all, under } = papersIn(saved),
    moved = frames.filter((frame) => !all.has(frame))
  if (moved.length > 200) return papersIn(frames).under
  const ids = new Set<string>(moved.map((frame) => frame.id)),
    papers = moved.filter(isPaper)
  return (region) => [...under(region).filter((frame) => !ids.has(frame.id)), ...papers]
}
/**
 * Whether something lies on a filled frame. Frames are light in the dark as well, so what lies on one keeps the colours
 * that it has in the light. A filled frame looks the same everywhere, so it is not compared with thousands of others.
 * `saved` are the same frames where they were before some of them were dragged.
 */
export function paperUnder(frames: readonly WorldFrame[], saved = frames): (item: Held) => boolean {
  const known = answers.get(frames)
  if (known !== undefined) return known
  let under: Under | undefined
  const answer = ({ id, x, y, width, height, style, artwork }: Held): boolean => {
    if (id !== undefined && artwork === undefined && style?.fill !== 'none' && style?.preset !== 'section') return false
    under ??= frames === saved ? papersIn(frames).under : papersWithMoved(frames, saved)
    return under({ left: x, top: y, right: x + width, bottom: y + height }).some(
      (paper) =>
        paper.id !== id &&
        paper.x <= x &&
        paper.y <= y &&
        paper.x + paper.width >= x + width &&
        paper.y + paper.height >= y + height,
    )
  }
  answers.set(frames, answer)
  return answer
}
/** Goes on what is drawn with `onCanvas`. */
export const schemeOn = (isOnPaper: boolean): CSSProperties => (isOnPaper ? { colorScheme: 'light' } : {})
