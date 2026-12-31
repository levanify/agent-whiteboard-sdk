/** The files that a browser takes from here and brings back, and the letters that boards are written in. */
import { boardFileLimit } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { formats, pages } from '../../rules/looks.ts'
import type { Actor } from '../../rules/people.ts'
import { BoardFiles } from '../../services/board-files.ts'
import { Boards } from '../../services/boards.ts'
import { Fonts } from '../../services/fonts.ts'

/** The most bytes of a board file. */
export const mostInFile = boardFileLimit

export const wanted = Schema.Struct({
  format: Schema.Literals(formats),
  pages: Schema.optional(Schema.Literals(pages)),
  clear: Schema.optional(Schema.Boolean),
  ids: Schema.optional(Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(5_000))),
})
export const take = (actor: Actor, board: string, asked: typeof wanted.Type) =>
  Effect.flatMap(BoardFiles, (files) => files.take(actor, board, asked))

interface Place {
  readonly beside?: string | undefined
  readonly organization?: string | undefined
}
/** Makes a board of a file. A drawing or a table is an edit like any other. */
export const open = Effect.fnUntraced(function* (actor: Actor, text: string, { beside, organization }: Place) {
  if (beside !== undefined) yield* (yield* Boards).access(actor, beside)
  return { id: yield* (yield* BoardFiles).open(actor, text, { organization, beside }) }
})

/** A font by the name of its file, if it is one of ours. */
export const font = (file: string) => Effect.flatMap(Fonts, (fonts) => fonts.read(file))
