import { isRefusal, isUpTo, reactions, refuse, scene } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { action, after, board, page, region } from './action.ts'
import type { Area } from './looks.ts'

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

/** What an agent can do among the people who have a board open. None of it changes the board. */
export const togetherActions = [
  action(
    {
      name: 'list_people',
      says: 'Who can open a board: their IDs, names and roles, and whether they have it open now. Use the names to mention people in comments and to put them on cards and tasks. Only people can share a board or change a role.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/people',
    },
    { board, after },
    async ({ boards, rooms }, actor, { board, after }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const here = rooms.peopleOn(board),
        { shown, more } = page(await boards.members(board), after)
      return { people: shown.map(({ id, name, role }) => ({ id, name, role, isHere: here.has(id) })), ...more }
    },
  ),
  action(
    {
      name: 'show_reaction',
      says: 'Let an emoji float up at a place on the board, with your name beside it. Whoever has the board open sees it for a moment, and nothing is kept. For a reaction that stays on a frame use the edit reactToFrame.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/reaction',
    },
    {
      board,
      emoji: Schema.Literals(reactions),
      at: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }).annotate({
        description: 'A point on the board, in board units',
      }),
    },
    async ({ rooms }, actor, { board, emoji, at }) => {
      const seen = await rooms.agentReacts(actor, board, { emoji, at })
      return isRefusal(seen) ? seen : { people: seen }
    },
  ),
  action(
    {
      name: 'show_place',
      says: 'Ask everybody who has the board open to look at some frames or a region, such as what you have just made. Each of them decides whether to go there. The reply names who was asked. Do not do it often. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/gather',
    },
    {
      board,
      ids: Schema.optional(
        Schema.Array(Schema.String)
          .check(Schema.isMinLength(1), Schema.isMaxLength(500))
          .annotate({ description: 'Show these frames. Give ids or region, not both' }),
      ),
      region: Schema.optional(region),
    },
    async ({ boards, rooms }, actor, { board, ids, region }) => {
      const may = await boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      if ((ids === undefined) === (region === undefined)) return refuse('invalid', 'Give ids or a region, and not both')
      const wanted = new Set(ids),
        found = scene((await boards.read(board)).reader).filter(({ id }) => wanted.has(id)),
        place = region ?? boxOf(found)
      if (place === undefined || (ids !== undefined && found.length < wanted.size))
        return refuse('deleted', 'Not all of these frames are on the board. Read it again for the IDs')
      const asked = await rooms.agentGathers(actor, board, place)
      return isRefusal(asked) ? asked : { people: asked }
    },
  ),
  action(
    {
      name: 'clear_vote',
      says: 'Take a vote off the board with all its ballots and totals. They cannot be brought back, so ask your person first and tell them the totals of a closed one. Needs an editor.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/vote/:vote/clear',
      loses: true,
    },
    { board, vote: Schema.String.check(isUpTo(60)).annotate({ description: 'The ID of the vote, from read_meeting' }) },
    async ({ meetings }, actor, { board, vote }) => (await meetings.clearVote(actor, board, vote)) ?? {},
  ),
] as const
