import { Result } from 'effect'
import { pictureSize } from '../drawing/pictures/picture-size.ts'
import { freshIds } from '../edits/frames/insert-frames.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { frame } from '../model/frame.ts'
import { pictureHeight } from '../model/media.ts'
import { base64 } from '../xml/base64.ts'
import type { Imported } from './insert.ts'

export interface PageShown {
  readonly label: string
  /** The page as a PNG or JPEG. */
  readonly picture: Uint8Array
  /** How wide it is on the board. */
  readonly width: number
  /** The words on it, for people and agents who cannot see the picture. */
  readonly words: string
}
const inRow = 5,
  gap = 40,
  mostWords = 2_000

/** Pages of a document as pictures in rows. */
export function pagesOf(pages: readonly PageShown[], next: () => string): Imported | Refusal {
  const frames = []
  let y = 0,
    x = 0,
    tallest = 0
  for (const [index, { label, picture, width, words }] of pages.entries()) {
    const size = pictureSize(picture),
      alt = words.replaceAll(/\s+/g, ' ').trim().slice(0, mostWords).toWellFormed()
    if (size === undefined) return refuse('invalid', 'A page is not a picture that a board can show')
    if (index % inRow === 0) {
      y += tallest === 0 ? 0 : tallest + gap
      x = 0
      tallest = 0
    }
    const height = pictureHeight(size, width),
      made = readAs(frame, {
        ...{ id: `b_${index + 1}`, parent: null, x, y, width, height, clip: true, locked: false },
        label: label.slice(0, 200).toWellFormed(),
        artwork: {
          ...{ kind: 'picture', type: size.type, across: size.across, down: size.down, data: base64(picture) },
          ...(alt === '' ? {} : { alt }),
        },
      })
    if (Result.isFailure(made)) return refuse('invalid', 'A page is not a picture that a board can show')
    frames.push(made.success)
    x += width + gap
    tallest = Math.max(tallest, height)
  }
  const fresh = freshIds({ frames, connectors: [] }, next)
  return isRefusal(fresh) ? fresh : { ...fresh, leftOut: [] }
}
