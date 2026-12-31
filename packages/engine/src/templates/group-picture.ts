import type { FontBook } from '../drawing/fonts/font-book.ts'
import { type FrameGroup, placed } from '../edits/frames/insert-frames.ts'
import { isRefusal } from '../kernel/define/refusal.ts'
import { type Box, drawnExtent } from '../layout/presentation.ts'
import { routes } from '../layout/routes.ts'
import { vectorOn } from '../layout/vector.ts'
import { Board, scene } from '../model/frame.ts'

/** The group alone on a board, with the point that insertFrames places at 0, 0. */
function alone(group: FrameGroup) {
  const change = placed(group, 0, 0)
  if (isRefusal(change)) return change
  const board = new Board('', change.frames)
  for (const edge of change.edges) board.connect(edge)
  const lines = routes(board)
  return isRefusal(lines)
    ? lines
    : { board, box: drawnExtent(scene(board), lines) ?? { x: 0, y: 0, width: 1, height: 1 } }
}
/** What a group covers, counted from the point that insertFrames takes. Titles, branches and lines may reach past it. */
export function groupExtent(group: FrameGroup): Box | undefined {
  const all = alone(group)
  return isRefusal(all) ? undefined : all.box
}
/** All of some frames and lines as one SVG picture, drawn like the board itself. */
export function groupPicture(group: FrameGroup, fonts: FontBook, today: string) {
  const all = alone(group)
  if (isRefusal(all)) return all
  const { board, box } = all,
    gap = Math.max(box.width, box.height) / 40
  return vectorOn(
    board,
    { x: box.x - gap, y: box.y - gap, width: box.width + 2 * gap, height: box.height + 2 * gap },
    fonts,
    today,
  )
}
