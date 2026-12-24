import { isRefusal, type Refusal } from '@agent-whiteboard/engine'
import type { Asked, FileMade } from './exports.ts'
import type { Parts } from './http.ts'
import type { Actor } from './people.ts'

/** A file of a board for somebody who may see it. People see their own private notes, so it says that it has none. */
export async function takeFile(
  { boards, looks, meetings }: Parts,
  actor: Actor,
  board: string,
  asked: Asked,
): Promise<FileMade | Refusal> {
  const role = boards.access(actor, board)
  if (isRefusal(role)) return role
  const isAll = asked.ids === undefined && asked.format !== 'csv',
    hasPrivate = isAll && (meetings.notes.read(board)?.notes.length ?? 0) > 0
  const file = await looks.file(actor.person.id, {
    ...asked,
    board: boards.atItsTurn(actor, board).board,
    title: boards.about(board).title,
    ...(asked.format === 'texts' && { people: boards.members(board).map(({ id, name }) => ({ id, name })) }),
  })
  return isRefusal(file) || !hasPrivate
    ? file
    : { ...file, leftOut: ['Private notes. They are in a file once they are revealed', ...file.leftOut] }
}
