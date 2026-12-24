import type { PlacedBoard } from '../layout/placed-board.ts'
import { altOf } from '../model/about.ts'
import type { Finding } from './finding.ts'

/** What people miss who listen to the board. Nothing looks wrong, so these are hints. */
export const descriptions = (view: PlacedBoard): Finding[] =>
  view.frames.flatMap((frame): Finding[] => {
    const hint = (says: string): Finding[] => [
      { fault: 'description', isHint: true, ids: [frame.id], says: `${view.name(frame)} is a ${says}` },
    ]
    if (frame.style?.preset === 'section' && frame.label.trim() === '')
      return hint('section without a title. Name it with renameFrame, so that people find it in the outline')
    const kind =
      frame.artwork?.kind === 'picture'
        ? 'picture'
        : frame.chart !== undefined || frame.matrix?.plot !== undefined
          ? 'chart'
          : undefined
    return kind === undefined || altOf(frame) !== undefined
      ? []
      : hint(
          `${kind} without a description, so people who listen to the board do not learn what it shows. Look at it and say it with describeFrame`,
        )
  })
