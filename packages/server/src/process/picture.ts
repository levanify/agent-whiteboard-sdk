import { type BoardReader, lackingSays, outlined, vectorOn } from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { orRefuse } from '../data/refusals.ts'
import type { Jobs } from '../rules/looks.ts'
import { areaOf, near } from './area.ts'
import { drawnAt, encoded, imageOf } from './canvas.ts'
import { made } from './fault.ts'
import { Fonts } from './fonts.ts'
import { withSmallerPictures } from './smaller-pictures.ts'
import { today } from './today.ts'

/** Models look at pictures of up to about this many bytes. */
const mostBytes = 3_500_000

/** What only this picture lacks must not look like something that is wrong on the board. */
function lacking(missing: readonly string[], empty: number): { readonly warning?: string } {
  const says = [
    ...(missing.length === 0 ? [] : [lackingSays(missing)]),
    ...(empty === 0
      ? []
      : [`${empty} ${empty === 1 ? 'picture is' : 'pictures are'} too large to draw here and left empty`]),
  ]
  return says.length === 0 ? {} : { warning: `${says.join('. ')}. The board itself is right, and people see it whole` }
}

export const pictureOf = Effect.fnUntraced(
  function* (reader: BoardReader, { region, ids, size }: Jobs['picture']) {
    const fonts = yield* (yield* Fonts).all,
      area = region ?? (yield* orRefuse(areaOf(reader, ids))),
      { x, y, width, height } = area
    // A small part is not blown up to more than twice its size.
    let scale = Math.min(2, size / Math.max(width, height))
    const small = yield* withSmallerPictures(
        near(reader, area),
        (paint) => paint.right > x && paint.left < x + width && paint.bottom > y && paint.top < y + height,
        scale,
      ),
      drawn = yield* orRefuse(vectorOn(small.reader, area, fonts, yield* today))
    for (;;) {
      const dots = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) },
        { svg, missing } = yield* made(() => outlined(drawn.bytes, fonts, dots)),
        png = yield* encoded(yield* drawnAt(yield* imageOf(svg), dots, '#ffffff'))
      if (png.length <= mostBytes || Math.max(dots.width, dots.height) < 400)
        return { png: new Uint8Array(png), about: { region: area, ...dots, scale, ...lacking(missing, small.empty) } }
      scale *= 0.7
    }
  },
  Effect.catchTag('CannotDraw', Effect.die),
)
