import {
  besideAll,
  copyBoard,
  inserting,
  isRefusal,
  nextSlide,
  type OfficeWish,
  type Refusal,
  readBoardFile,
  readExcalidraw,
  readTable,
  refuse,
} from '@agent-whiteboard/engine'
import type { Looks } from './looks.ts'
import { madeBy } from './made.ts'
import type { OldBoards } from './old-core.ts'
import { type Actor, mayOnlyRead } from './rules/people.ts'
import { newId } from './rules/tokens.ts'
import type { Place } from './services/boards.ts'
import { mostFrames } from './services/changes.ts'

/** Makes a new board from the text of a board file. Nobody but this person can open it. */
export async function openBoardFile(
  boards: OldBoards,
  actor: Actor,
  text: string,
  { title, ...place }: Place & { readonly title?: string | undefined } = {},
) {
  if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
  const read = readBoardFile(text)
  if (isRefusal(read)) return read
  if (read.frameCount > mostFrames) return refuse('too_large', `A board holds at most ${mostFrames} frames`)
  const name = title ?? read.title,
    copy = copyBoard(read.bytes, name, () => newId(''))
  return isRefusal(copy) ? copy : boards.create(actor, name, { ...place, snapshot: copy })
}

export const importKinds = ['excalidraw', 'table', 'office'] as const
interface Source extends Omit<OfficeWish, 'from'> {
  readonly kind: (typeof importKinds)[number]
  readonly source: string
  readonly label?: string | undefined
  readonly formulas?: boolean | undefined
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly changeId?: string | undefined
}
const isPdf = (bytes: Uint8Array): boolean => Buffer.from(bytes.subarray(0, 1_024)).includes('%PDF-')
const saysOf = {
  excalidraw: 'Import a drawing',
  table: 'Import a table',
  pptx: 'Import slides',
  xlsx: 'Import a table',
  docx: 'Import a document',
} as const

/** Puts a drawing, a table or an Office file on a board as one change. */
export async function importInto(
  { boards, looks }: { readonly boards: OldBoards; readonly looks: Looks },
  actor: Actor,
  board: string,
  asked: Source,
): Promise<object | Refusal> {
  const may = await boards.access(actor, board, 'editor')
  if (isRefusal(may)) return may
  const { kind, source, label = 'Table', formulas = false, changeId, slides, sheet, range } = asked,
    next = () => newId('')
  const fromOffice = async () => {
    const office = new Uint8Array(Buffer.from(source.replace(/^data:[^,]{0,200};base64,/, ''), 'base64'))
    if (isPdf(office))
      return refuse(
        'unsupported',
        'Only a person can bring in a PDF, because its pages are drawn in their browser. Draw the pages as PNG or JPEG, send each with upload_picture and place them with insertPicture edits',
      )
    // Not in this process, because a file can be made to take long.
    return looks.office(actor.person.id, {
      office,
      wish: { slides, sheet, range, from: nextSlide((await boards.read(board)).reader) },
    })
  }
  const office = kind === 'office' ? await fromOffice() : undefined
  if (isRefusal(office)) return office
  // Leaving the wish out of account would bring in far more than was wanted.
  if (office !== undefined && office.kind !== 'pptx' && slides !== undefined)
    return refuse('invalid', 'Only a presentation has slides. Leave slides out')
  if (office !== undefined && office.kind !== 'xlsx' && (sheet !== undefined || range !== undefined))
    return refuse('invalid', 'Only a workbook has a sheet and a range. Leave them out')
  if (kind === 'table' && source.startsWith('UEsDB'))
    return refuse('invalid', 'This is an Office file and not the text of a table. Send it with the kind office')
  if (kind !== 'table' && formulas)
    return refuse('invalid', 'Only a table takes formulas. Those of a workbook come in by themselves. Leave it out')
  const read =
    office ?? (kind === 'excalidraw' ? readExcalidraw(source, next) : readTable(source, label, next, { formulas }))
  if (isRefusal(read)) return read
  const { reader, revision } = await boards.read(board),
    beside = besideAll(reader)
  const change = await boards.edit(actor, board, {
    changeId: changeId ?? newId(''),
    says: saysOf[office?.kind ?? (kind === 'excalidraw' ? kind : 'table')],
    edits: inserting(read, asked.x ?? beside.x, asked.y ?? beside.y),
    baseRevision: revision,
    asked,
  })
  if (isRefusal(change)) return change
  return { revision: change.revision, change: change.id, made: madeBy(change, reader), leftOut: read.leftOut }
}
