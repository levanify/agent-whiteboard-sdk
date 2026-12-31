/** Only until the edges have moved. They use `BoardFiles` then. */
import { besideAll, inserting, isRefusal, nextSlide, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Looks } from './looks.ts'
import type { OldBoards } from './old-core.ts'
import { boardFrom, officeBytes, readSource, type Source, saysFor } from './rules/imports.ts'
import { madeBy } from './rules/made.ts'
import { type Actor, mayOnlyRead } from './rules/people.ts'
import { newId } from './rules/tokens.ts'
import type { Place } from './services/boards.ts'
import { mostFrames } from './services/changes.ts'

export { importKinds } from './rules/imports.ts'

export async function openBoardFile(
  boards: OldBoards,
  actor: Actor,
  text: string,
  { title, ...place }: Place & { readonly title?: string | undefined } = {},
) {
  if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
  const made = boardFrom(text, title, mostFrames, () => newId(''))
  return isRefusal(made) ? made : boards.create(actor, made.name, { ...place, snapshot: made.snapshot })
}

export async function importInto(
  { boards, looks }: { readonly boards: OldBoards; readonly looks: Looks },
  actor: Actor,
  board: string,
  asked: Source,
): Promise<object | Refusal> {
  const may = await boards.access(actor, board, 'editor')
  if (isRefusal(may)) return may
  const { slides, sheet, range } = asked,
    next = () => newId(''),
    bytes = asked.kind === 'office' ? officeBytes(asked.source) : undefined
  if (isRefusal(bytes)) return bytes
  const office =
    bytes === undefined
      ? undefined
      : await looks.office(actor.person.id, {
          office: bytes,
          wish: { slides, sheet, range, from: nextSlide((await boards.read(board)).reader) },
        })
  if (isRefusal(office)) return office
  const read = readSource(asked, office, next)
  if (isRefusal(read)) return read
  const { reader, revision } = await boards.read(board),
    beside = besideAll(reader)
  const change = await boards.edit(actor, board, {
    changeId: asked.changeId ?? next(),
    says: saysFor(asked.kind, office),
    edits: inserting(read, asked.x ?? beside.x, asked.y ?? beside.y),
    baseRevision: revision,
    asked,
  })
  if (isRefusal(change)) return change
  return { revision: change.revision, change: change.id, made: madeBy(change, reader), leftOut: read.leftOut }
}
