import {
  Ballot,
  isRefusal,
  mustBe,
  type Refusal,
  refuse,
  SentGather,
  SentHere,
  SentPrivateNote,
  SentReaction,
  TimerStep,
  VoteAsked,
} from '@agent-whiteboard/engine'
import type { Schema } from 'effect'
import { type Context, Hono } from 'hono'
import type { Env, Parts } from './http.ts'
import { statusOf } from './refusals.ts'

const longest = 32 * 1024
const board = (c: Context) => c.req.param('id') ?? ''
const done = (c: Context, no: Refusal | undefined) =>
  isRefusal(no) ? c.json({ refused: no.refused, message: no.message }, statusOf(no)) : c.json({})

const postsOf =
  (app: Hono<Env>) =>
  <T extends Schema.Codec<unknown, unknown>>(
    path: string,
    shape: T,
    run: (
      actor: Env['Variables']['actor'],
      board: string,
      asked: T['Type'],
    ) => Refusal | undefined | Promise<Refusal | undefined>,
  ) =>
    app.post(path, async (c) => {
      const text = await c.req.text()
      if (text.length > longest) return done(c, refuse('too_large', 'Send less at a time'))
      const asked = mustBe(shape, JSON.parse(text))
      return done(c, await run(c.get('actor'), board(c), asked))
    })
/** Where somebody is and what they react with. It comes many times a second, so nothing here asks the database. */
export function hereFor({ rooms }: Parts): Hono<Env> {
  const app = new Hono<Env>(),
    post = postsOf(app)
  post('/here', SentHere, (actor, board, { connection, here }) => rooms.here(actor, board, connection, here))
  post('/react', SentReaction, (actor, board, asked) => rooms.react(actor, board, asked))
  return app
}
/** What people do together on an open board. Each of these asks for access again, and none is a change of the board. */
export function togetherFor({ rooms, meetings }: Parts): Hono<Env> {
  const app = new Hono<Env>(),
    post = postsOf(app)
  post('/gather', SentGather, (actor, board, { connection }) => rooms.gather(actor, board, connection))
  post('/timer', TimerStep, (actor, board, step) => meetings.timer(actor, board, step))
  post('/vote', VoteAsked, (actor, board, asked) => meetings.startVote(actor, board, asked))
  post('/ballot', Ballot, (actor, board, ballot) => meetings.cast(actor, board, ballot))
  app.post('/vote/:vote/close', async (c) =>
    done(c, await meetings.closeVote(c.get('actor'), board(c), c.req.param('vote'))),
  )
  app.delete('/vote/:vote', async (c) =>
    done(c, await meetings.clearVote(c.get('actor'), board(c), c.req.param('vote'))),
  )
  app.post('/round', async (c) => done(c, await meetings.notes.start(c.get('actor'), board(c))))
  app.post('/round/:round/reveal', async (c) =>
    done(c, await meetings.notes.reveal(c.get('actor'), board(c), c.req.param('round'))),
  )
  post('/private-note', SentPrivateNote, (actor, board, note) => meetings.notes.write(actor, board, note))
  app.delete('/private-note/:note', async (c) =>
    done(c, await meetings.notes.remove(c.get('actor'), board(c), c.req.param('note'))),
  )
  return app
}
