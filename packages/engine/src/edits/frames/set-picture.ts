import { z } from 'zod'
import { cosine, sine } from '../../drawing/layout/turning.ts'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called, type Frame } from '../../model/frame.ts'
import { pictureFaceOf, revisePicture } from '../../model/frame-change.ts'
import { type Picture, pictureHeight, shownPart } from '../../model/media.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const even = (n: number): number => Math.round(n * 10_000) / 10_000
type Part = ReturnType<typeof shownPart>
/** The box of another part of the picture, so that what shows in both stays where it is. */
function boxOf(item: Frame, { across, down, crop: old }: Picture, crop: Part | undefined) {
  const from = shownPart({ across, down, crop: old }),
    to = shownPart({ across, down, crop }),
    scale = item.width / from.width,
    width = to.width * scale,
    height = pictureHeight({ across, down, crop }, width)
  const { flipX, flipY, degrees: turn = 0 } = item.style ?? {},
    right = (to.x + to.width / 2 - from.x - from.width / 2) * scale * (flipX === true ? -1 : 1),
    below = (to.y + to.height / 2 - from.y - from.height / 2) * scale * (flipY === true ? -1 : 1)
  return {
    x: even(item.x + item.width / 2 + right * cosine(turn) - below * sine(turn) - width / 2),
    y: even(item.y + item.height / 2 + right * sine(turn) + below * cosine(turn) - height / 2),
    width,
    height,
  }
}

export const setPicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setPicture',
  role: 'editor',
  says: 'Crop a picture, round its corners, give it a border or say what it shows. Leave out what should stay, and send null to clear it. The whole picture is kept, so a crop can be changed or cleared later, and everyone who opens the board can get the part that it hides. remove_hidden_part takes that part off the board',
  stored: revisePicture,
  input: record({
    id: z.string(),
    crop: record({
      x: z.int().nonnegative(),
      y: z.int().nonnegative(),
      width: z.int().positive(),
      height: z.int().positive(),
    })
      .nullable()
      .optional()
      .describe('The part to show, in dots of the original picture. read_board gives its size as across and down'),
    corner: z.number().nonnegative().max(100_000).nullable().optional().describe('Corner radius in board units'),
    border: record({ colour: z.string().regex(/^#[0-9a-fA-F]{6}$/), width: z.number().positive().max(1000) })
      .nullable()
      .optional(),
    alt: z.string().max(2000).nullable().optional().describe('What it shows, for people who cannot see it'),
  }),
  example: { id: 'b_1', corner: 12, border: { colour: '#102040', width: 2 }, alt: 'The harbour at dusk' },
  resolve: (state, { id, crop, corner, border, alt }) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined,
      art = item?.artwork
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (art?.kind !== 'picture') return refuse('invalid', `${called(item)} is not a picture`)
    if (crop && (crop.x + crop.width > art.across || crop.y + crop.height > art.down))
      return refuse('invalid', `Crop inside the picture, which is ${art.across} by ${art.down} dots`)
    const before = pictureFaceOf(item)
    const result = revisePicture.safeParse({
      kind: 'picture',
      id,
      before,
      after: {
        ...before,
        ...(crop === undefined ? {} : { ...boxOf(item, art, crop ?? undefined), crop: crop ?? undefined }),
        ...(corner === undefined ? {} : { corner: corner || undefined }),
        ...(border === undefined ? {} : { border: border ?? undefined }),
        ...(alt === undefined ? {} : { alt: alt?.trim() || undefined }),
      },
    })
    return result.success ? result.data : refuse('invalid', 'Choose a larger part of the picture')
  },
})
