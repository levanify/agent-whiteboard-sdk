/** What an agent can do among the people who have a board open. None of it changes the board. */
import { isUpTo, reactions, scene } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { refused } from '../data/refusals.ts'
import { Boards } from '../services/boards.ts'
import { Meetings } from '../services/meetings.ts'
import { Rooms } from '../services/rooms.ts'
import { act } from './action.ts'
import { after, board, page, region } from './inputs.ts'
import { type area, more, nothing, role, texts } from './shapes.ts'

type Area = typeof area.Type
const around = 60
/** The box round all of these, with some room. */
function boxOf(frames: readonly Area[]): Area | undefined {
  if (frames.length === 0) return undefined
  const x = Math.min(...frames.map((one) => one.x)) - around,
    y = Math.min(...frames.map((one) => one.y)) - around,
    right = Math.max(...frames.map((one) => one.x + one.width)) + around,
    bottom = Math.max(...frames.map((one) => one.y + one.height)) + around
  return { x, y, width: right - x, height: bottom - y }
}
/** The names of those who saw it. */
const seenBy = Schema.Struct({ people: texts })

export const togetherActions = [
  act({
    name: 'list_people',
    description:
      'Who can open a board: their IDs, names and roles, and whether they have it open now. Use the names to mention people in comments and to put them on cards and tasks. Only people can share a board or change a role.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/people',
    input: { board, after },
    answer: Schema.Struct({
      people: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, role, isHere: Schema.Boolean })),
      ...more,
    }),
    run: Effect.fnUntraced(function* ({ board, after }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const here = yield* (yield* Rooms).peopleOn(board),
        { shown, more } = page(yield* boards.members(board), after)
      return { people: shown.map(({ id, name, role }) => ({ id, name, role, isHere: here.has(id) })), ...more }
    }),
  }),
  act({
    name: 'show_reaction',
    description:
      'Let an emoji float up at a place on the board, with your name beside it. Whoever has the board open sees it for a moment, and nothing is kept. For a reaction that stays on a frame use the edit reactToFrame.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/reaction',
    input: {
      board,
      emoji: Schema.Literals(reactions),
      at: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({
        description: 'A point on the board, in board units',
      }),
    },
    answer: seenBy,
    run: Effect.fnUntraced(function* ({ board, emoji, at }, actor) {
      return { people: yield* (yield* Rooms).agentReacts(actor, board, { emoji, at }) }
    }),
  }),
  act({
    name: 'show_place',
    description:
      'Ask everybody who has the board open to look at some frames or a region, such as what you have just made. Each of them decides whether to go there. The reply names who was asked. Do not do it often. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/gather',
    input: {
      board,
      ids: Schema.optional(
        Schema.Array(Schema.String)
          .check(Schema.isMinLength(1), Schema.isMaxLength(500))
          .annotate({ description: 'Show these frames. Give ids or region, not both' }),
      ),
      region: Schema.optional(region),
    },
    answer: seenBy,
    run: Effect.fnUntraced(function* ({ board, ids, region }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board, 'editor')
      if ((ids === undefined) === (region === undefined))
        return yield* refused('invalid', 'Give ids or a region, and not both')
      const wanted = new Set(ids),
        found = scene((yield* boards.read(board)).reader).filter(({ id }) => wanted.has(id)),
        place = region ?? boxOf(found)
      if (place === undefined || (ids !== undefined && found.length < wanted.size))
        return yield* refused('deleted', 'Not all of these frames are on the board. Read it again for the IDs')
      return { people: yield* (yield* Rooms).agentGathers(actor, board, place) }
    }),
  }),
  act({
    name: 'clear_vote',
    description:
      'Take a vote off the board with all its ballots and totals. They cannot be brought back, so ask your person first and tell them the totals of a closed one. Needs an editor.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/vote/:vote/clear',
    destructive: true,
    input: {
      board,
      vote: Schema.String.check(isUpTo(60)).annotate({ description: 'The ID of the vote, from read_meeting' }),
    },
    answer: nothing,
    run: Effect.fnUntraced(function* ({ board, vote }, actor) {
      yield* (yield* Meetings).clearVote(actor, board, vote)
      return {}
    }),
  }),
] as const
