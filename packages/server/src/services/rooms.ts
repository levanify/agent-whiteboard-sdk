import {
  type Here,
  isRefusal,
  joined,
  type LiveEvent,
  type Member,
  meetingNeeds,
  movedOn,
  type PersonHere,
  type Role,
  type SentReaction,
} from '@agent-whiteboard/engine'
import { Context, Effect, Exit, FiberMap, FiberSet, Latch, Layer, Schedule, Stream } from 'effect'
import { type Fails, refused } from '../data/refusals.ts'
import { type Area, showing, workingAt } from '../rules/areas.ts'
import { type Budget, costs, isWhole, spent } from '../rules/budget.ts'
import type { Actor } from '../rules/people.ts'
import { type About, Boards } from './boards.ts'
import { Changes } from './changes.ts'
import { Crowd } from './crowd.ts'
import { NewId } from './ids.ts'
import { makeLine } from './line.ts'
import { MeetingNews } from './meeting-news.ts'
import { Meetings } from './meetings.ts'
import { clock } from './time.ts'

/** Asks who sent the request that opened a line. Nobody, once they have signed out or their account has ended. */
export interface Who {
  /** The same for all windows of one browser. */
  readonly session: string
  readonly now: Effect.Effect<Actor | undefined, Fails>
}
interface Guest {
  readonly board: string
  /** Who this is, as we last heard. */
  actor: Actor
  /** What their window was told that they may do. */
  role: Role
  readonly who: Who
  here: PersonHere
  readonly put: (event: LiveEvent) => void
}
interface Agent {
  readonly board: string
  here: PersonHere
}
type Why = Extract<LiveEvent, { kind: 'closed' }>['why']

/** Milliseconds between two looks at who everybody on a line is. Who left an organization is out within this and a minute. */
export const CheckEvery = Context.Reference<number>('whiteboard/CheckEvery', { defaultValue: () => 10_000 })
/** Places are gathered this long and sent together, so a full board stays quiet. */
const gatherFor = 40
/** Open boards of one person, in all windows together. Far more than anybody looks at, and few enough to serve. */
export const mostWindows = 50
/** An agent has no line of its own. It is shown this long after the last thing it did. */
const agentStays = 60_000
/** What it changed is marked this long, so that people can then look at the result itself. */
const marksStay = 4_000

/** Nobody waits for this work, so what goes wrong is only written down. */
const reported = Effect.ignoreCause({
  log: 'Error',
  message: 'Telling the people on a board what is new failed:',
})

/** Who has which board open, and what each of them is told. Nothing of it is stored. */
export class Rooms extends Context.Service<
  Rooms,
  {
    /**
     * How things are now, every change after this revision, and all that follows. It ends after `closed`. Whoever stops
     * reading has left. It also ends, without a word, when the server stops.
     */
    readonly join: (who: Who, actor: Actor, board: string, after: number) => Stream.Stream<LiveEvent, Fails>
    /** Asks again who everybody is, and ends the line of whoever has signed out or lost the board. */
    readonly check: Effect.Effect<void>
    /** Ends all lines of a browser that signs out. */
    readonly signedOut: (session: string) => Effect.Effect<void>
    readonly here: (actor: Actor, board: string, connection: string, here: Here) => Effect.Effect<void, Fails>
    readonly react: (actor: Actor, board: string, reacted: typeof SentReaction.Type) => Effect.Effect<void, Fails>
    /** Asks everybody else to look at what this window shows. Each of them decides. */
    readonly gather: (actor: Actor, board: string, connection: string) => Effect.Effect<void, Fails>
    /** An agent has no window. Its name is shown at the place, so that people see whose reaction it is. Gives who saw it. */
    readonly agentReacts: (
      actor: Actor,
      board: string,
      asked: Omit<typeof SentReaction.Type, 'connection'>,
    ) => Effect.Effect<readonly string[], Fails>
    /** Asks everybody, its own person too, to look at a part of the board. Gives who was asked. */
    readonly agentGathers: (actor: Actor, board: string, area: Area) => Effect.Effect<readonly string[], Fails>
    /** The IDs of the people who have the board open. Callers have checked access. */
    readonly peopleOn: (board: string) => Effect.Effect<ReadonlySet<string>>
    /** Shows an agent beside the people, under its own name, and gives the name of its place. */
    readonly agentAt: (board: string, id: string, name: string, here?: Here) => Effect.Effect<string>
  }
>()('whiteboard/Rooms') {
  static readonly layer = Layer.effect(
    Rooms,
    Effect.gen(function* () {
      const boards = yield* Boards,
        changes = yield* Changes,
        meetings = yield* Meetings,
        meetingNews = yield* MeetingNews,
        crowd = yield* Crowd,
        newId = yield* NewId,
        time = yield* clock,
        checkEvery = yield* CheckEvery,
        begin = yield* FiberSet.makeRuntime<never, void, never>(),
        /** One for each agent that is shown. Another thing that it does starts its time again. */
        stay = yield* FiberMap.makeRuntime<never, string, never, void>(),
        /** The boards that somebody has open, so that what is sent all the time needs no look at the database. */
        rooms = new Map<string, About>(),
        /** Who has yet to hear of news about the timer, the vote and the private notes. Undefined stands for everybody. */
        untold = new Map<string, Set<string | undefined>>(),
        /** The members that each board was last told of. */
        told = new Map<string, string>(),
        guests = new Map<string, Guest>(),
        agents = new Map<string, Agent>(),
        budgets = new Map<string, Budget>(),
        moved = new Map<string, { people: boolean; readonly places: Map<string, Here> }>(),
        hasMoved = Latch.makeUnsafe(false)

      const know = (board: string, news: Partial<About>): void => {
        const room = rooms.get(board)
        if (room !== undefined) rooms.set(board, { ...room, ...news })
      }
      const on = (board: string): readonly Guest[] => [...guests.values()].filter((guest) => guest.board === board)

      const waiting = (board: string) => {
        const there = moved.get(board) ?? { people: false, places: new Map<string, Here>() }
        moved.set(board, there)
        hasMoved.openUnsafe()
        return there
      }
      const tellWho = (board: string): void => {
        waiting(board).people = true
      }
      const leave = ({ board, here }: Guest): boolean => {
        if (!guests.delete(here.connection)) return false
        if (on(board).length === 0) {
          told.delete(board)
          rooms.delete(board)
        }
        tellWho(board)
        return true
      }
      const end = (guest: Guest, why: Why): void => {
        if (leave(guest)) guest.put({ kind: 'closed', why })
      }
      const sendBoard = (guest: Guest): void =>
        guest.put({ kind: 'board', title: rooms.get(guest.board)?.title ?? '', role: guest.role })
      /** Asked before anything is sent, so a line that should have ended carries nothing more. */
      const may = (guest: Guest): boolean => {
        const role = boards.roleIn(rooms.get(guest.board), guest.actor, guest.board)
        if (isRefusal(role)) {
          end(guest, 'no_access')
          return false
        }
        if (role !== guest.role) {
          guest.role = role
          sendBoard(guest)
        }
        return true
      }
      const deliver = (guest: Guest, event: LiveEvent): void => {
        if (may(guest)) guest.put(event)
      }
      const send = (): void => {
        hasMoved.closeUnsafe()
        const news = [...moved]
        moved.clear()
        for (const [board, { people, places }] of news) {
          const there = on(board),
            everybody = [...there, ...[...agents.values()].filter((agent) => agent.board === board)].map(
              ({ here }) => here,
            ),
            all = Array.from(places, ([connection, here]) => ({ connection, here }))
          for (const guest of there) {
            if (people) deliver(guest, { kind: 'people', people: everybody })
            const others = all.filter(({ connection }) => connection !== guest.here.connection)
            if (others.length > 0) deliver(guest, { kind: 'moved', moved: others })
          }
        }
      }

      const forgetAgent = (key: string): void => {
        const agent = agents.get(key)
        if (agent !== undefined && agents.delete(key)) tellWho(agent.board)
      }
      const unmark = (key: string): void => {
        const agent = agents.get(key)
        if (agent === undefined) return
        agent.here = { ...agent.here, here: movedOn(agent.here.here, { chosen: [] }) }
        tellWho(agent.board)
      }
      const showAgent = (board: string, id: string, name: string, here: Here = {}): string => {
        const key = JSON.stringify([board, id, name]),
          { connection, here: past } = agents.get(key)?.here ?? { connection: newId('c_'), here: {} },
          { camera: _left, ...still } = past,
          // What it showed to people is over when it goes to work somewhere else.
          was = here.pointer === undefined ? past : still
        agents.set(key, { board, here: { id, name, via: 'agent', connection, here: movedOn(was, here) } })
        stay(
          key,
          Effect.sleep(marksStay).pipe(
            Effect.andThen(Effect.sync(() => unmark(key))),
            Effect.andThen(Effect.sleep(agentStays - marksStay)),
            Effect.andThen(Effect.sync(() => forgetAgent(key))),
          ),
        )
        tellWho(board)
        return connection
      }
      /** Tells everybody first who the agent is and where, so that no window hears of somebody it does not know. */
      const fromAgent = (board: string, event: LiveEvent): readonly string[] => {
        send()
        const there = on(board)
        for (const guest of there) deliver(guest, event)
        return [...new Map(there.map(({ here }) => [here.id, here.name])).values()]
      }

      const spend = (who: string, cost: number) =>
        Effect.suspend(() => {
          const left = spent(budgets.get(who), cost, time())
          if (left === undefined) return refused('too_many', 'That is too much at once. Wait a moment')
          budgets.set(who, left)
          return Effect.void
        })
      const spendAs = ({ person, shownAs }: Actor, cost: number) => spend(`${person.id} ${shownAs}`, cost)
      /** The window that speaks, if it is one of this person and they have not said too much. */
      const speaker = (actor: Actor, board: string, connection: string, cost: number): Effect.Effect<Guest, Fails> =>
        Effect.suspend((): Effect.Effect<Guest, Fails> => {
          const guest = guests.get(connection)
          if (guest?.board !== board || guest.here.id !== actor.person.id || !may(guest))
            return refused('not_there', 'Open the board first')
          return Effect.as(spend(actor.person.id, cost), guest)
        })

      const tellMembers = (board: string): void => {
        const room = rooms.get(board)
        if (room === undefined) return
        const all = crowd.known(board, room.shares),
          members: readonly Member[] = all.map(({ id, name }) => ({ id, name }))
        told.set(board, JSON.stringify(all))
        for (const guest of on(board)) deliver(guest, { kind: 'members', members })
      }
      /** News that comes before it is told joins it, however many people write notes at once. */
      const tellMeeting = (board: string, only?: string): void => {
        const before = untold.get(board)
        if (before !== undefined) {
          before.add(only)
          return
        }
        const people = new Set([only])
        untold.set(board, people)
        const tell = Effect.gen(function* () {
          untold.delete(board)
          if (on(board).length === 0) return
          const meeting = yield* meetings.readForAll(board)
          for (const guest of on(board))
            if (people.has(undefined) || people.has(guest.here.id))
              deliver(guest, { kind: 'meeting', meeting: meeting(guest.here.id) })
        })
        begin(
          boards.turn(board, tell).pipe(
            // The next look at who is here tells it.
            Effect.tapCause(() => Effect.sync(() => told.delete(board))),
            reported,
          ),
        )
      }

      /** In a turn of the board: how it is now, and the newest change if this server has not heard of it. */
      const look = Effect.fnUntraced(function* (board: string) {
        const about = yield* boards.about(board),
          room = rooms.get(board)
        // This server does all the work. While a new version takes over there can be two, and one hears of the other here.
        const missed =
          room !== undefined && about !== undefined && about.revision > room.revision
            ? yield* changes.after(board, about.revision - 1)
            : undefined
        return { about, missed }
      })
      type Look = Effect.Success<ReturnType<typeof look>>
      /** Tells those who are here what this server had not heard of. */
      const catchUp = (board: string, about: About, missed: Look['missed']): void => {
        const there = on(board),
          title = rooms.get(board)?.title
        if (there.length === 0) return
        rooms.set(board, about)
        for (const guest of there) {
          if (may(guest) && title !== about.title) sendBoard(guest)
          if (missed !== undefined) deliver(guest, { kind: 'changed', change: missed })
        }
      }
      const checkBoard = Effect.fnUntraced(function* (board: string) {
        yield* crowd.load(board)
        yield* boards.turn(
          board,
          Effect.gen(function* () {
            const { about, missed } = yield* look(board)
            if (about === undefined) {
              for (const guest of on(board)) end(guest, 'deleted')
              return
            }
            catchUp(board, about, missed)
            const there = new Set(crowd.known(board, about.shares).map(({ id }) => id))
            for (const [key, agent] of agents) if (agent.board === board && !there.has(agent.here.id)) forgetAgent(key)
            const before = told.get(board)
            tellMembers(board)
            // The private notes of somebody who may no longer add notes go with them, and come back with them.
            if (before !== told.get(board)) tellMeeting(board)
          }),
        )
      })
      const check = Effect.gen(function* () {
        yield* Effect.forEach(
          [...guests.values()],
          Effect.fnUntraced(function* (guest) {
            const asked = yield* Effect.exit(guest.who.now),
              actor = Exit.isSuccess(asked) ? asked.value : undefined
            // Whoever cannot be asked for in time is treated as gone. Their page tries again by itself.
            if (actor === undefined || actor.person.id !== guest.here.id) return end(guest, 'signed_out')
            guest.actor = actor
            may(guest)
          }),
          { concurrency: 'unbounded', discard: true },
        )
        const open = new Set([...guests.values(), ...agents.values()].map(({ board }) => board))
        yield* Effect.forEach(open, (board) => reported(checkBoard(board)), { concurrency: 'unbounded', discard: true })
        for (const [who, budget] of budgets) if (isWhole(budget, time())) budgets.delete(who)
      })

      /**
       * All in one turn of the board, so that nothing happens between what is read here and the first thing that is
       * heard. The line reads earlier changes from the board.
       */
      const enter = (
        guest: Pick<Guest, 'who' | 'actor' | 'board' | 'put'>,
        connection: string,
      ): Effect.Effect<void, Fails> => {
        const { actor, board, put } = guest,
          { id, name } = actor.person
        return boards.turn(
          board,
          Effect.gen(function* () {
            const { about, missed } = yield* look(board),
              meeting = yield* meetings.readForAll(board),
              role = boards.roleIn(about, actor, board)
            if (isRefusal(role) || about === undefined) return put({ kind: 'closed', why: 'no_access' })
            if ([...guests.values()].filter(({ here }) => here.id === id).length >= mostWindows)
              return put({ kind: 'closed', why: 'too_many_windows' })
            catchUp(board, about, missed)
            rooms.set(board, about)
            const mine = { ...guest, role, here: { id, name, via: 'web' as const, connection, here: {} } }
            guests.set(connection, mine)
            put({ kind: 'joined', connection })
            sendBoard(mine)
            put({ kind: 'meeting', meeting: meeting(id) })
            tellMembers(board)
            tellWho(board)
          }),
        )
      }

      boards.listen((board, happened) => {
        switch (happened.kind) {
          case 'closed':
            for (const guest of on(board)) end(guest, happened.why)
            for (const [key, agent] of agents) if (agent.board === board) forgetAgent(key)
            break
          case 'changed': {
            const { change } = happened
            know(board, { revision: change.revision })
            for (const guest of on(board)) deliver(guest, happened)
            if (change.via === 'agent')
              begin(
                Effect.map(boards.read(board), ({ reader }) => {
                  showAgent(board, change.by, change.byName, workingAt(reader, change))
                }).pipe(reported),
              )
            break
          }
          case 'renamed':
            know(board, { title: happened.title })
            for (const guest of on(board)) if (may(guest)) sendBoard(guest)
            break
          case 'shared':
            know(board, { shares: happened.shares })
            for (const guest of on(board)) may(guest)
            begin(reported(checkBoard(board)))
        }
      })
      meetingNews.listen(tellMeeting)
      yield* hasMoved.await.pipe(
        Effect.andThen(Effect.sleep(gatherFor)),
        Effect.andThen(Effect.sync(send)),
        reported,
        Effect.forever,
        Effect.forkScoped,
      )
      yield* reported(check).pipe(
        Effect.repeat(Schedule.fixed(checkEvery)),
        Effect.delay(checkEvery),
        Effect.forkScoped,
      )
      const lines = new Set<() => void>()
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const stop of lines) stop()
        }),
      )

      return Rooms.of({
        join: (who, actor, board, after) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const line = makeLine(after, (revision) => changes.after(board, revision)),
                connection = newId('c_')
              lines.add(line.end)
              // Before the turn, because somebody can go away while it lasts.
              yield* Effect.addFinalizer(() =>
                Effect.sync(() => {
                  lines.delete(line.end)
                  const guest = guests.get(connection)
                  if (guest !== undefined) leave(guest)
                }),
              )
              yield* enter({ who, actor, board, put: line.put }, connection)
              return line.events
            }),
          ),
        check,
        signedOut: (session) =>
          Effect.sync(() => {
            for (const guest of [...guests.values()]) if (guest.who.session === session) end(guest, 'signed_out')
          }),
        here: (actor, board, connection, here) =>
          Effect.map(speaker(actor, board, connection, costs.place), (guest) => {
            guest.here = { ...guest.here, here: movedOn(guest.here.here, here) }
            const { places } = waiting(board),
              before = places.get(connection)
            places.set(connection, before === undefined ? here : joined(before, here))
          }),
        react: (actor, board, reacted) =>
          Effect.map(speaker(actor, board, reacted.connection, costs.reaction), () => {
            for (const guest of on(board)) deliver(guest, { kind: 'reacted', reacted })
          }),
        gather: Effect.fn('Rooms.gather')(function* (actor, board, connection) {
          yield* boards.access(actor, board, meetingNeeds.run)
          const guest = yield* speaker(actor, board, connection, costs.gather)
          for (const one of on(board))
            if (one !== guest) deliver(one, { kind: 'gathered', connection, name: guest.here.name })
        }),
        agentReacts: Effect.fn('Rooms.agentReacts')(function* (actor, board, { emoji, at }) {
          yield* boards.access(actor, board)
          yield* spendAs(actor, costs.reaction)
          const connection = showAgent(board, actor.person.id, actor.shownAs, { pointer: at })
          return fromAgent(board, { kind: 'reacted', reacted: { connection, emoji, at } })
        }),
        agentGathers: Effect.fn('Rooms.agentGathers')(function* (actor, board, area) {
          yield* boards.access(actor, board, meetingNeeds.run)
          yield* spendAs(actor, costs.gather)
          const connection = showAgent(board, actor.person.id, actor.shownAs, showing(area))
          return fromAgent(board, { kind: 'gathered', connection, name: actor.shownAs })
        }),
        peopleOn: (board) => Effect.sync(() => new Set(on(board).map(({ here }) => here.id))),
        agentAt: (...given) => Effect.sync(() => showAgent(...given)),
      })
    }),
  )
}
