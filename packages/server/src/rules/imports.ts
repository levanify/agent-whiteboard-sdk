import {
  copyBoard,
  type Imported,
  isRefusal,
  type OfficeWish,
  type Refusal,
  readBoardFile,
  readExcalidraw,
  readTable,
  refuse,
} from '@agent-whiteboard/engine'
import type { OfficeRead } from '../data/looks.ts'

export const importKinds = ['excalidraw', 'table', 'office'] as const
/** What somebody wants to bring in, and where it goes. */
export interface Source extends Omit<OfficeWish, 'from'> {
  readonly kind: (typeof importKinds)[number]
  readonly source: string
  readonly label?: string | undefined
  readonly formulas?: boolean | undefined
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly changeId?: string | undefined
}
type NewId = () => string
const saysOf = {
  excalidraw: 'Import a drawing',
  table: 'Import a table',
  pptx: 'Import slides',
  xlsx: 'Import a table',
  docx: 'Import a document',
} as const
/** What the change is called. */
export const saysFor = (kind: Source['kind'], office: OfficeRead | undefined): string =>
  saysOf[office?.kind ?? (kind === 'excalidraw' ? kind : 'table')]

const isPdf = (bytes: Uint8Array): boolean => Buffer.from(bytes.subarray(0, 1_024)).includes('%PDF-')
/** The bytes of an Office file that came as base64. */
export function officeBytes(source: string): Uint8Array | Refusal {
  const office = new Uint8Array(Buffer.from(source.replace(/^data:[^,]{0,200};base64,/, ''), 'base64'))
  return isPdf(office)
    ? refuse(
        'unsupported',
        'Only a person can bring in a PDF, because its pages are drawn in their browser. Draw the pages as PNG or JPEG, send each with upload_picture and place them with insertPicture edits',
      )
    : office
}

/** What is brought in, as frames and connectors. An Office file has been read already, in another process. */
export function readSource(asked: Source, office: OfficeRead | undefined, next: NewId): Imported | Refusal {
  const { kind, source, label = 'Table', formulas = false, slides, sheet, range } = asked
  // Leaving the wish out of account would bring in far more than was wanted.
  if (office !== undefined && office.kind !== 'pptx' && slides !== undefined)
    return refuse('invalid', 'Only a presentation has slides. Leave slides out')
  if (office !== undefined && office.kind !== 'xlsx' && (sheet !== undefined || range !== undefined))
    return refuse('invalid', 'Only a workbook has a sheet and a range. Leave them out')
  if (kind === 'table' && source.startsWith('UEsDB'))
    return refuse('invalid', 'This is an Office file and not the text of a table. Send it with the kind office')
  if (kind !== 'table' && formulas)
    return refuse('invalid', 'Only a table takes formulas. Those of a workbook come in by themselves. Leave it out')
  return office ?? (kind === 'excalidraw' ? readExcalidraw(source, next) : readTable(source, label, next, { formulas }))
}

/** A board of its own from the text of a board file, with new IDs, and with a name if it has no other. */
export function boardFrom(
  text: string,
  title: string | undefined,
  mostFrames: number,
  next: NewId,
): { readonly name: string; readonly snapshot: Uint8Array } | Refusal {
  const read = readBoardFile(text)
  if (isRefusal(read)) return read
  if (read.frameCount > mostFrames) return refuse('too_large', `A board holds at most ${mostFrames} frames`)
  const name = title ?? read.title,
    snapshot = copyBoard(read.bytes, name, next)
  return isRefusal(snapshot) ? snapshot : { name, snapshot }
}
