import {
  Ballot,
  isRefusal,
  type Refusal,
  refuse,
  SentGather,
  SentHere,
  SentPrivateNote,
  SentReaction,
  TimerStep,
  VoteAsked,
} from '@agent-whiteboard/engine'
import { type Context, Hono } from 'hono'
import type { z } from 'zod'
import type { Env, Parts } from './http.ts'
import { statusOf } from './refusals.ts'

const longest = 32 * 1024
const board = (c: Context) => c.req.param('id') ?? ''
const done = (c: Context, no: Refusal | undefined) =>
  isRefusal(no) ? c.json({ refused: no.refused, message: no.message }, statusOf(no)) : c.json({})

/** What people do together on an open board. Each of these asks for access again, and none is a change of the board. */
export function togetherFor({ rooms, meetings }: Parts): Hono<Env> {
  const app = new Hono<Env>()
  const post = <T extends z.ZodType>(
    path: string,
    shape: T,
    run: (actor: Env['Variables']['actor'], board: string, asked: z.output<T>) => Refusal | undefined,
  ) =>
    app.post(path, async (c) => {
      const text = await c.req.text()
      if (text.length > longest) return done(c, refuse('too_large', 'Send less at a time'))
      const asked = shape.parse(JSON.parse(text))
      return done(c, run(c.get('actor'), board(c), asked))
    })
  post('/here', SentHere, (actor, board, { connection, here }) => rooms.here(actor, board, connection, here))
  post('/react', SentReaction, (actor, board, asked) => rooms.react(actor, board, asked))
  post('/gather', SentGather, (actor, board, { connection }) => rooms.gather(actor, board, connection))
  post('/timer', TimerStep, (actor, board, step) => meetings.timer(actor, board, step))
  post('/vote', VoteAsked, (actor, board, asked) => meetings.startVote(actor, board, asked))
  post('/ballot', Ballot, (actor, board, ballot) => meetings.cast(actor, board, ballot))
  app.post('/vote/:vote/close', (c) => done(c, meetings.closeVote(c.get('actor'), board(c), c.req.param('vote'))))
  app.delete('/vote/:vote', (c) => done(c, meetings.clearVote(c.get('actor'), board(c), c.req.param('vote'))))
  app.post('/round', (c) => done(c, meetings.notes.start(c.get('actor'), board(c))))
  app.post('/round/:round/reveal', (c) =>
    done(c, meetings.notes.reveal(c.get('actor'), board(c), c.req.param('round'))),
  )
  post('/private-note', SentPrivateNote, (actor, board, note) => meetings.notes.write(actor, board, note))
  app.delete('/private-note/:note', (c) =>
    done(c, meetings.notes.remove(c.get('actor'), board(c), c.req.param('note'))),
  )
  return app
}
