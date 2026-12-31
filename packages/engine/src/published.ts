import { DateTime } from 'effect'
import type { FontBook } from './drawing/fonts/font-book.ts'
import type { FrameGroup } from './edits/frames/insert-frames.ts'
import type { Sheet } from './export/part.ts'
import { type Exported, pdfOn } from './export/pdf.ts'
import { pptxOn } from './export/pptx.ts'
import {
  officeContents as contentsBy,
  type OfficeContents,
  type OfficeHelp,
  type OfficeImport,
  type OfficeWish,
  readOfficeBy,
} from './import/office.ts'
import type { Refusal } from './kernel/define/refusal.ts'
import { type Content, contentMarks as marksOn } from './layout/content.ts'
import type { Mark } from './layout/mark.ts'
import { vectorOn } from './layout/vector.ts'
import { dayAt } from './model/calendar.ts'
import { groupPicture as groupPictureOn } from './templates/group-picture.ts'

/** The day it is where this runs. */
const now = () => DateTime.nowUnsafe().epochMilliseconds,
  todayHere = (): string => dayAt(now())

/** What a frame shows in place of its label, or nothing for an ordinary frame. */
export const contentMarks = (frame: Content, today = todayHere()): readonly Mark[] | undefined => marksOn(frame, today)

type Drawing = Parameters<typeof vectorOn>
export const vector = (state: Drawing[0], bounds: Drawing[1], fonts: FontBook, isClear?: boolean) =>
  vectorOn(state, bounds, fonts, todayHere(), isClear)

/** All of some frames and lines as one SVG picture, drawn like the board itself. */
export const groupPicture = (group: FrameGroup, fonts: FontBook) => groupPictureOn(group, fonts, todayHere())

/** Draws each page as the SVG export does, with lines and text that stay sharp and can be searched. */
export const pdf = (pages: readonly Sheet[], title: string, fonts: FontBook): Promise<Exported | Refusal> =>
  pdfOn(pages, title, { fonts, today: todayHere() })

/** Slides with shapes, text, tables, pictures and connectors that people can go on editing in PowerPoint. */
export const pptx = (slides: readonly Sheet[], title: string, fonts: FontBook): Promise<Exported | Refusal> =>
  pptxOn(slides, title, { fonts, today: todayHere() })

/** What there is to choose from in a Word, Excel or PowerPoint file. */
export const officeContents = (bytes: Uint8Array): Promise<OfficeContents | Refusal> => contentsBy(bytes, now)

/**
 * Slides, a sheet or a document as things of a board. What it cannot carry over it says. It never asks another
 * computer for anything that the file points to, and it runs nothing that is in the file.
 */
export const readOffice = (
  bytes: Uint8Array,
  wish: OfficeWish,
  { fonts, picture, next }: OfficeHelp,
): Promise<OfficeImport | Refusal> => readOfficeBy(bytes, wish, { fonts, picture, next, now })
