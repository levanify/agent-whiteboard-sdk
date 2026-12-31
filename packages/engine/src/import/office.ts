import { Result } from 'effect'
import type { FontBook } from '../drawing/fonts/font-book.ts'
import { freshIds } from '../edits/frames/insert-frames.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import type { Connector } from '../model/connector.ts'
import { type BoardReader, type Frame, frame } from '../model/frame.ts'
import type { Imported } from './insert.ts'
import { Notes } from './notes.ts'
import { readDocument } from './office/document.ts'
import { type OfficeKind, OfficePackage } from './office/package.ts'
import { type Draft, type MakePicture, type WithPicture, withPictures } from './office/pictures.ts'
import { readSheet, type SheetName, sheetNames } from './office/sheets.ts'
import { readSlides, type SlideName, slideNames } from './office/slides.ts'
import { tallWith } from './office/tall.ts'
import { readingFile, Unreadable } from './office/unreadable.ts'

export type { MakePicture } from './office/pictures.ts'
export type OfficeContents =
  | { readonly kind: 'pptx'; readonly slides: readonly SlideName[] }
  | { readonly kind: 'xlsx'; readonly sheets: readonly SheetName[] }
  | { readonly kind: 'docx' }

/** What there is to choose from in a Word, Excel or PowerPoint file. */
export const officeContents = (bytes: Uint8Array, now: () => number): Promise<OfficeContents | Refusal> =>
  readingFile(async () => {
    const file = await OfficePackage.open(bytes, now)
    if (file.kind === 'pptx') return { kind: file.kind, slides: await slideNames(file) }
    if (file.kind === 'xlsx') return { kind: file.kind, sheets: await sheetNames(file) }
    return { kind: file.kind }
  })

export interface OfficeWish {
  /** The slides by their number, from 1. Without it: all that are not hidden. */
  readonly slides?: readonly number[] | undefined
  /** The number of the first slide among those of the board. */
  readonly from?: number | undefined
  /** Without it: the first sheet that is not hidden. */
  readonly sheet?: string | undefined
  /** Cells such as A1:D20. Without it: all that have something in them. */
  readonly range?: string | undefined
}
/** The next free number among the slides of a board. */
export const nextSlide = (state: BoardReader): number =>
  [...state.frames.values()].reduce((most, { slide = 0 }) => Math.max(most, slide), 0) + 1

/** What reading needs from where it runs. */
export interface OfficeHelp {
  readonly fonts: FontBook
  readonly picture: MakePicture
  readonly next: () => string
}
export type OfficeImport = Imported & { readonly kind: OfficeKind }
const mostWeight = 11 * 1024 * 1024
/**
 * Slides, a sheet or a document as things of a board. What it cannot carry over it says. It never asks another
 * computer for anything that the file points to, and it runs nothing that is in the file.
 */
export const readOfficeBy = (
  bytes: Uint8Array,
  wish: OfficeWish,
  { fonts, picture, next, now }: OfficeHelp & { readonly now: () => number },
): Promise<OfficeImport | Refusal> =>
  readingFile(async () => {
    const file = await OfficePackage.open(bytes, now),
      notes = new Notes(),
      tall = tallWith(fonts)
    let count = 0
    const number = () => ++count
    let drafts: readonly WithPicture[],
      connectors: readonly Connector[] = []
    if (file.kind === 'pptx')
      ({ drafts, connectors } = await readSlides(file, wish.slides, wish.from ?? 1, notes, number, tall))
    else if (file.kind === 'xlsx') drafts = [await readSheet(file, wish, notes)]
    else drafts = await readDocument(file, notes, number, tall)
    if (file.hasMacros) notes.add('Macros')
    const frames = checked(await withPictures(drafts, file, picture, notes), notes),
      ids = new Set<string>(frames.map(({ id }) => id))
    const held = connectors.filter(({ from, to }) => [from, to].every((end) => !('id' in end) || ids.has(end.id)))
    if (JSON.stringify([frames, held]).length > mostWeight)
      throw new Unreadable('too_large', 'This is too much for one step. Choose fewer slides, or a smaller file')
    const fresh = freshIds({ frames, connectors: held }, next)
    if (isRefusal(fresh)) throw new Error(fresh.message)
    return { ...fresh, kind: file.kind, leftOut: notes.all }
  })
/** Only what a board can hold, whatever sizes and letters a file has. */
function checked(drafts: readonly Draft[], notes: Notes): readonly Frame[] {
  const kept = new Set<string>()
  return drafts.flatMap((draft) => {
    if (draft.parent !== null && !kept.has(draft.parent)) return []
    const made = readAs(frame, draft)
    if (Result.isFailure(made)) {
      notes.add('Something in the file could not be read')
      return []
    }
    kept.add(made.success.id)
    return [made.success]
  })
}
