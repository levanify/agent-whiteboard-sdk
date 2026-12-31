import { besideAll, inserting, nextSlide } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Fails, orRefuse, refused } from '../data/refusals.ts'
import { boardFrom, officeBytes, readSource, type Source, saysFor } from '../rules/imports.ts'
import type { FileAsked, FileMade } from '../rules/looks.ts'
import { madeBy } from '../rules/made.ts'
import { type Actor, mayOnlyRead } from '../rules/people.ts'
import { atItsTurn } from './at-its-turn.ts'
import { Boards, type Place } from './boards.ts'
import { Changes, mostFrames } from './changes.ts'
import { NewId } from './ids.ts'
import { Looks } from './looks.ts'
import { Meetings } from './meetings.ts'

/** What an import put on the board. */
export interface BroughtIn {
  readonly revision: number
  readonly change: string
  readonly made: readonly string[]
  readonly leftOut: readonly string[]
}
/** What goes from a file to a board and back. */
export class BoardFiles extends Context.Service<
  BoardFiles,
  {
    /** A file of a board for somebody who may see it. People see their own private notes, so it says that it has none. */
    readonly take: (actor: Actor, board: string, asked: FileAsked) => Effect.Effect<FileMade, Fails>
    /** Makes a new board from the text of a board file. Nobody but this person can open it. */
    readonly open: (
      actor: Actor,
      text: string,
      place?: Place & { readonly title?: string | undefined },
    ) => Effect.Effect<string, Fails>
    /** Puts a drawing, a table or an Office file on a board as one change. */
    readonly into: (actor: Actor, board: string, asked: Source) => Effect.Effect<BroughtIn, Fails>
  }
>()('whiteboard/BoardFiles') {
  static readonly layer = Layer.effect(
    BoardFiles,
    Effect.gen(function* () {
      const boards = yield* Boards,
        changes = yield* Changes,
        looks = yield* Looks,
        meetings = yield* Meetings,
        newId = yield* NewId,
        next = () => newId('')

      const officeIn = Effect.fnUntraced(function* (actor: Actor, board: string, asked: Source) {
        const office = yield* orRefuse(officeBytes(asked.source)),
          { slides, sheet, range } = asked,
          { reader } = yield* boards.read(board)
        // Not in this process, because a file can be made to take long.
        return yield* looks.office(actor.person.id, { office, wish: { slides, sheet, range, from: nextSlide(reader) } })
      })
      return BoardFiles.of({
        take: Effect.fn('BoardFiles.take')(function* (actor, board, asked) {
          const about = yield* boards.about(board)
          yield* orRefuse(boards.roleIn(about, actor, board))
          const isAll = asked.ids === undefined && asked.format !== 'csv',
            hasPrivate = isAll && ((yield* meetings.readForAll(board))().round?.notes.length ?? 0) > 0,
            people = asked.format === 'texts' ? yield* boards.members(board) : undefined,
            turn = yield* Effect.provideService(atItsTurn(actor, board), Boards, boards)
          const file = yield* looks.file(actor.person.id, {
            ...asked,
            board: turn.board,
            title: about?.title ?? '',
            ...(people && { people: people.map(({ id, name }) => ({ id, name })) }),
          })
          return hasPrivate
            ? { ...file, leftOut: ['Private notes. They are in a file once they are revealed', ...file.leftOut] }
            : file
        }),
        open: Effect.fn('BoardFiles.open')(function* (actor, text, { title, ...place } = {}) {
          if (!actor.mayEdit) return yield* refused('not_allowed', mayOnlyRead)
          const { name, snapshot } = yield* orRefuse(boardFrom(text, title, mostFrames, next))
          return yield* boards.create(actor, name, { ...place, snapshot })
        }),
        into: Effect.fn('BoardFiles.into')(function* (actor, board, asked) {
          yield* boards.access(actor, board, 'editor')
          const office = asked.kind === 'office' ? yield* officeIn(actor, board, asked) : undefined,
            read = yield* orRefuse(readSource(asked, office, next)),
            { reader, revision } = yield* boards.read(board),
            beside = besideAll(reader)
          const change = yield* changes.edit(actor, board, {
            changeId: asked.changeId ?? next(),
            says: saysFor(asked.kind, office),
            edits: inserting(read, asked.x ?? beside.x, asked.y ?? beside.y),
            baseRevision: revision,
            asked,
          })
          return { revision: change.revision, change: change.id, made: madeBy(change, reader), leftOut: read.leftOut }
        }),
      })
    }),
  )
}
