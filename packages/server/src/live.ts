import {
  type Change,
  type Here,
  isRefusal,
  joined,
  type LiveEvent,
  type Member,
  meetingNeeds,
  mostChosen,
  movedOn,
  type PersonHere,
  type Refusal,
  type Role,
  refuse,
  routeEach,
  type SentReaction,
  scene,
} from '@agent-whiteboard/engine'
import type { z } from 'zod'
import type { About, Boards } from './boards.ts'
import type { Crowd } from './crowd.ts'
import type { Area } from './looks.ts'
import type { Meetings } from './meetings.ts'
import type { Actor } from './people.ts'
import { newId } from './tokens.ts'

interface Guest {
  readonly board: string
  /** Who this is, as we last heard. */
  actor: Actor
  /** What their window was told that they may do. */
  role: Role
  readonly who: Who
  here: PersonHere
  readonly send: (event: LiveEvent) => void
}
interface Agent {
  readonly board: string
  here: PersonHere
  gone: ReturnType<typeof setTimeout>
  /** Until what it changed is no longer marked. */
  marked: ReturnType<typeof setTimeout>
}
/** Asks who sent the request that opened a line. Nobody, once they have signed out or their account has ended. */
interface Who {
  /** The same for all windows of one browser. */
  readonly session: string
  readonly now: () => Promise<Actor | undefined>
}
export interface Seat {
  readonly leave: () => void
}
type Why = Extract<LiveEvent, { kind: 'closed' }>['why']

/** How often everybody on a line is asked for again. Who left an organization is out within this and a minute. */
export const usualCheck = 10_000
/** Places are gathered this long and sent together, so a full board stays quiet. */
const gatherFor = 40
/** Open boards of one person, in all windows together. Far more than anybody looks at, and few enough to serve. */
export const mostWindows = 50
/** An agent has no line of its own. It is shown this long after the last thing it did. */
const agentStays = 60_000
/** What it changed is marked this long, so that people can then look at the result itself. */
const marksStay = 4_000
/** What one person can say on a board: so much at once, and so much a second. A place costs 1. */
const budget = { most: 60, aSecond: 30 }
const costs = { place: 1, reaction: 6, gather: 30 }
/** Nobody is brought nearer than this many board units, however small what an agent shows. */
const leastShown = { width: 800, height: 500 }

/** Who has which board open, and what each of them is told. Nothing of it is stored. */
export class Rooms {
  readonly #boards: Boards
  readonly #meetings: Meetings
  readonly #crowd: Crowd
  readonly #checking: ReturnType<typeof setInterval>
  #isChecking = false
  /** The boards that somebody has open, so that what is sent all the time needs no look at the database. */
  readonly #rooms = new Map<string, About>()
  /** Who has yet to hear of news about the timer, the vote and the private notes. Undefined stands for everybody. */
  readonly #meetingNews = new Map<string, Set<string | undefined>>()
  /** The members that each board was last told of. */
  readonly #told = new Map<string, string>()
  readonly #guests = new Map<string, Guest>()
  readonly #agents = new Map<string, Agent>()
  readonly #spent = new Map<string, { left: number; at: number }>()
  readonly #moved = new Map<string, { people: boolean; readonly places: Map<string, Here> }>()
  #sending: ReturnType<typeof setTimeout> | undefined
  constructor(boards: Boards, meetings: Meetings, crowd: Crowd, checkEvery = usualCheck) {
    this.#boards = boards
    this.#meetings = meetings
    this.#crowd = crowd
    this.#checking = setInterval(() => {
      if (this.#isChecking) return
      this.#isChecking = true
      void this.check()
        .catch(report)
        .finally(() => {
          this.#isChecking = false
        })
    }, checkEvery)
    this.#checking.unref()
    boards.listen((board, happened) => {
      switch (happened.kind) {
        case 'closed':
          for (const guest of this.#on(board)) this.#end(guest, happened.why)
          for (const [key, agent] of this.#agents) if (agent.board === board) this.#forgetAgent(key)
          break
        case 'changed':
          this.#know(board, { revision: happened.change.revision })
          for (const guest of this.#on(board)) this.#deliver(guest, happened)
          if (happened.change.via === 'agent') void this.#agentChanged(board, happened.change).catch(report)
          break
        case 'renamed':
          this.#know(board, { title: happened.title })
          for (const guest of this.#on(board)) if (this.#may(guest)) this.#sendBoard(guest)
          break
        case 'shared':
          this.#know(board, { shares: happened.shares })
          for (const guest of this.#on(board)) this.#may(guest)
          void this.#checkBoard(board).catch(report)
      }
    })
    meetings.listen((board, only) => this.#tellMeeting(board, only))
  }
  #know(board: string, news: Partial<About>): void {
    const room = this.#rooms.get(board)
    if (room !== undefined) this.#rooms.set(board, { ...room, ...news })
  }
  readonly close = (): void => {
    clearTimeout(this.#sending)
    clearInterval(this.#checking)
    for (const { gone, marked } of this.#agents.values()) {
      clearTimeout(gone)
      clearTimeout(marked)
    }
    this.#guests.clear()
    this.#agents.clear()
    this.#rooms.clear()
  }

  /**
   * Sends how things are now, then everything that follows. The caller reads earlier changes from the board. All in one
   * turn of the board, so that nothing happens between what is read here and the first thing that is heard.
   */
  join(who: Who, actor: Actor, board: string, send: Guest['send']): Promise<Seat> {
    return this.#boards.turn(board, async () => {
      const about = await this.#boards.about(board),
        meeting = await this.#meetings.readForAll(board),
        role = this.#boards.roleIn(about, actor, board)
      if (isRefusal(role) || about === undefined) {
        send({ kind: 'closed', why: 'no_access' })
        return { leave: () => undefined }
      }
      const { id, name } = actor.person
      if ([...this.#guests.values()].filter((guest) => guest.here.id === id).length >= mostWindows) {
        send({ kind: 'closed', why: 'too_many_windows' })
        return { leave: () => undefined }
      }
      const connection = newId('c_'),
        guest: Guest = { board, who, actor, role, here: { id, name, via: 'web', connection, here: {} }, send }
      this.#rooms.set(board, about)
      this.#guests.set(connection, guest)
      send({ kind: 'joined', connection })
      this.#sendBoard(guest)
      send({ kind: 'meeting', meeting: meeting(id) })
      this.#tellMembers(board)
      this.#tellWho(board)
      return { leave: () => this.#left(guest) }
    })
  }
  /** Asks again who everybody is, and ends the line of whoever has signed out or lost the board. */
  async check(): Promise<void> {
    await Promise.all(
      [...this.#guests.values()].map(async (guest) => {
        // Whoever cannot be asked for in time is treated as gone. Their page tries again by itself.
        const actor = await guest.who.now().catch(() => undefined)
        if (actor === undefined || actor.person.id !== guest.here.id) return this.#end(guest, 'signed_out')
        guest.actor = actor
        this.#may(guest)
      }),
    )
    const boards = new Set([...this.#guests.values(), ...this.#agents.values()].map(({ board }) => board))
    await Promise.all([...boards].map((board) => this.#checkBoard(board).catch(report)))
  }
  async #checkBoard(board: string): Promise<void> {
    await this.#crowd.load(board)
    await this.#boards.turn(board, async () => {
      const about = await this.#boards.about(board),
        room = this.#rooms.get(board)
      // This server does all the work. While a new version takes over there can be two, and one hears of the other here.
      const missed =
        room !== undefined && about !== undefined && about.revision > room.revision
          ? await this.#boards.changeAfter(board, about.revision - 1)
          : undefined
      if (about === undefined) {
        for (const guest of this.#on(board)) this.#end(guest, 'deleted')
        return
      }
      if (this.#on(board).length > 0) this.#rooms.set(board, about)
      for (const guest of this.#on(board)) {
        if (this.#may(guest) && room?.title !== about.title) this.#sendBoard(guest)
        if (missed !== undefined) this.#deliver(guest, { kind: 'changed', change: missed })
      }
      const members = this.#crowd.known(board, about.shares),
        there = new Set(members.map(({ id }) => id))
      for (const [key, agent] of this.#agents)
        if (agent.board === board && !there.has(agent.here.id)) this.#forgetAgent(key)
      const before = this.#told.get(board)
      this.#tellMembers(board)
      // The private notes of somebody who may no longer add notes go with them, and come back with them.
      if (before !== this.#told.get(board)) this.#tellMeeting(board)
    })
  }
  /** Ends all lines of a browser that signs out. */
  signedOut(session: string): void {
    for (const guest of [...this.#guests.values()]) if (guest.who.session === session) this.#end(guest, 'signed_out')
  }

  here(actor: Actor, board: string, connection: string, here: Here): Refusal | undefined {
    const guest = this.#speaker(actor, board, connection, costs.place)
    if (isRefusal(guest)) return guest
    guest.here = { ...guest.here, here: movedOn(guest.here.here, here) }
    const { places } = this.#waiting(board),
      before = places.get(connection)
    places.set(connection, before === undefined ? here : joined(before, here))
    return undefined
  }
  react(actor: Actor, board: string, reacted: z.output<typeof SentReaction>): Refusal | undefined {
    const guest = this.#speaker(actor, board, reacted.connection, costs.reaction)
    if (isRefusal(guest)) return guest
    for (const one of this.#on(board)) this.#deliver(one, { kind: 'reacted', reacted })
    return undefined
  }
  /** Asks everybody else to look at what this window shows. Each of them decides. */
  async gather(actor: Actor, board: string, connection: string): Promise<Refusal | undefined> {
    const may = await this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    const guest = this.#speaker(actor, board, connection, costs.gather)
    if (isRefusal(guest)) return guest
    for (const one of this.#on(board))
      if (one !== guest) this.#deliver(one, { kind: 'gathered', connection, name: guest.here.name })
    return undefined
  }
  /** An agent has no window. Its name is shown at the place, so that people see whose reaction it is. Gives who saw it. */
  async agentReacts(
    actor: Actor,
    board: string,
    { emoji, at }: Omit<z.output<typeof SentReaction>, 'connection'>,
  ): Promise<readonly string[] | Refusal> {
    const may = await this.#boards.access(actor, board)
    if (isRefusal(may)) return may
    const no = this.#spend(`${actor.person.id} ${actor.shownAs}`, costs.reaction)
    if (no !== undefined) return no
    const connection = this.agentAt(board, actor.person.id, actor.shownAs, { pointer: at })
    return this.#fromAgent(board, { kind: 'reacted', reacted: { connection, emoji, at } })
  }
  /** Asks everybody, its own person too, to look at a part of the board. Gives who was asked. */
  async agentGathers(actor: Actor, board: string, { x, y, width, height }: Area): Promise<readonly string[] | Refusal> {
    const may = await this.#boards.access(actor, board, meetingNeeds.run)
    if (isRefusal(may)) return may
    const no = this.#spend(`${actor.person.id} ${actor.shownAs}`, costs.gather)
    if (no !== undefined) return no
    const middle = { x: x + width / 2, y: y + height / 2 },
      camera = {
        ...middle,
        zoom: 1,
        width: Math.max(width, leastShown.width),
        height: Math.max(height, leastShown.height),
      },
      connection = this.agentAt(board, actor.person.id, actor.shownAs, { camera, pointer: middle })
    return this.#fromAgent(board, { kind: 'gathered', connection, name: actor.shownAs })
  }
  /** Tells everybody first who the agent is and where, so that no window hears of somebody it does not know. */
  #fromAgent(board: string, event: LiveEvent): readonly string[] {
    clearTimeout(this.#sending)
    this.#send()
    const guests = this.#on(board)
    for (const one of guests) this.#deliver(one, event)
    return [...new Map(guests.map(({ here }) => [here.id, here.name])).values()]
  }
  /** The IDs of the people who have the board open. Callers have checked access. */
  peopleOn(board: string): ReadonlySet<string> {
    return new Set(this.#on(board).map(({ here }) => here.id))
  }
  /** Shows an agent beside the people, under its own name, and gives the name of its place. */
  agentAt(board: string, id: string, name: string, here: Here = {}): string {
    const key = JSON.stringify([board, id, name]),
      before = this.#agents.get(key)
    clearTimeout(before?.gone)
    clearTimeout(before?.marked)
    const gone = setTimeout(() => this.#forgetAgent(key), agentStays),
      marked = setTimeout(() => this.#unmark(key), marksStay)
    gone.unref()
    marked.unref()
    const { connection, here: past } = before?.here ?? { connection: newId('c_'), here: {} },
      { camera: _left, ...still } = past,
      // What it showed to people is over when it goes to work somewhere else.
      was = here.pointer === undefined ? past : still
    this.#agents.set(key, {
      board,
      gone,
      marked,
      here: { id, name, via: 'agent', connection, here: movedOn(was, here) },
    })
    this.#tellWho(board)
    return connection
  }
  async #agentChanged(board: string, { by, byName, recorded }: Change): Promise<void> {
    const touched = new Set(
      recorded.touched.flatMap((touch) => ('writes' in touch ? [touch.writes.split('/')[0]] : [])),
    )
    const { reader } = await this.#boards.read(board),
      all = scene(reader),
      frames = all.filter((frame) => touched.has(frame.id)),
      edges = [...reader.edges.values()].filter((edge) => touched.has(edge.id)),
      last = frames.at(-1),
      line = routeEach(edges.slice(-1), all, reader.edges.values())[0]?.path
    const at =
      last !== undefined
        ? { x: last.x + last.width / 2, y: last.y + last.height / 2 }
        : line === undefined || isRefusal(line)
          ? undefined
          : { x: line.label.x, y: line.label.y }
    this.agentAt(board, by, byName, {
      chosen: [...edges, ...frames].slice(-mostChosen).map(({ id }) => id),
      ...(at === undefined ? {} : { pointer: at }),
    })
  }
  #unmark(key: string): void {
    const agent = this.#agents.get(key)
    if (agent === undefined) return
    agent.here = { ...agent.here, here: movedOn(agent.here.here, { chosen: [] }) }
    this.#tellWho(agent.board)
  }
  #forgetAgent(key: string): void {
    const agent = this.#agents.get(key)
    if (agent === undefined) return
    clearTimeout(agent.gone)
    clearTimeout(agent.marked)
    this.#agents.delete(key)
    this.#tellWho(agent.board)
  }

  #on(board: string): readonly Guest[] {
    return [...this.#guests.values()].filter((guest) => guest.board === board)
  }
  /** The window that speaks, if it is one of this person and they have not said too much. */
  #speaker(actor: Actor, board: string, connection: string, cost: number): Guest | Refusal {
    const guest = this.#guests.get(connection)
    if (guest === undefined || guest.board !== board || guest.here.id !== actor.person.id || !this.#may(guest))
      return refuse('not_there', 'Open the board first')
    return this.#spend(actor.person.id, cost) ?? guest
  }
  #spend(who: string, cost: number): Refusal | undefined {
    const now = Date.now(),
      before = this.#spent.get(who) ?? { left: budget.most, at: now },
      left = Math.min(budget.most, before.left + ((now - before.at) / 1000) * budget.aSecond)
    if (left < cost) return refuse('too_many', 'That is too much at once. Wait a moment')
    this.#spent.set(who, { left: left - cost, at: now })
    return undefined
  }
  /** Asked before anything is sent, so a line that should have ended carries nothing more. */
  #may(guest: Guest): boolean {
    const role = this.#boards.roleIn(this.#rooms.get(guest.board), guest.actor, guest.board)
    if (isRefusal(role)) {
      this.#end(guest, 'no_access')
      return false
    }
    if (role !== guest.role) {
      guest.role = role
      this.#sendBoard(guest)
    }
    return true
  }
  #sendBoard(guest: Guest): void {
    guest.send({ kind: 'board', title: this.#rooms.get(guest.board)?.title ?? '', role: guest.role })
  }
  #deliver(guest: Guest, event: LiveEvent): void {
    if (this.#may(guest)) guest.send(event)
  }
  #end(guest: Guest, why: Why): void {
    if (this.#left(guest)) guest.send({ kind: 'closed', why })
  }
  #left({ board, here }: Guest): boolean {
    if (!this.#guests.delete(here.connection)) return false
    if (this.#on(board).length === 0) {
      this.#told.delete(board)
      this.#rooms.delete(board)
    }
    this.#tellWho(board)
    return true
  }

  /** News that comes before it is told joins it, however many people write notes at once. */
  #tellMeeting(board: string, only?: string): void {
    const waiting = this.#meetingNews.get(board)
    if (waiting !== undefined) {
      waiting.add(only)
      return
    }
    const people = new Set([only])
    this.#meetingNews.set(board, people)
    const tell = async () => {
      this.#meetingNews.delete(board)
      if (this.#on(board).length === 0) return
      const meeting = await this.#meetings.readForAll(board)
      for (const guest of this.#on(board))
        if (people.has(undefined) || people.has(guest.here.id))
          this.#deliver(guest, { kind: 'meeting', meeting: meeting(guest.here.id) })
    }
    this.#boards.turn(board, tell).catch((error: unknown) => {
      // The next look at who is here tells it.
      this.#told.delete(board)
      report(error)
    })
  }
  #tellMembers(board: string): void {
    const guests = this.#on(board),
      room = this.#rooms.get(board)
    if (room === undefined) return
    const all = this.#crowd.known(board, room.shares),
      members: readonly Member[] = all.map(({ id, name }) => ({ id, name }))
    this.#told.set(board, JSON.stringify(all))
    for (const guest of guests) this.#deliver(guest, { kind: 'members', members })
  }
  #waiting(board: string) {
    this.#sending ??= setTimeout(() => this.#send(), gatherFor)
    const waiting = this.#moved.get(board) ?? { people: false, places: new Map<string, Here>() }
    this.#moved.set(board, waiting)
    return waiting
  }
  #tellWho(board: string): void {
    this.#waiting(board).people = true
  }
  #send(): void {
    this.#sending = undefined
    const waiting = [...this.#moved]
    this.#moved.clear()
    for (const [board, { people, places }] of waiting) {
      const guests = this.#on(board),
        agents = [...this.#agents.values()].filter((agent) => agent.board === board),
        everybody = [...guests, ...agents].map(({ here }) => here),
        moved = [...places].map(([connection, here]): { connection: string; here: Here } => ({ connection, here }))
      for (const guest of guests) {
        if (people) this.#deliver(guest, { kind: 'people', people: everybody })
        const others = moved.filter(({ connection }) => connection !== guest.here.connection)
        if (others.length > 0) this.#deliver(guest, { kind: 'moved', moved: others })
      }
    }
  }
}

const report = (error: unknown): void => console.error('Telling the people on a board what is new failed:', error)

/** Puts an event in line for a reader who may be slow. Newer places replace older ones, and the end leaves nothing. */
export function queued(
  queue: readonly LiveEvent[],
  event: Exclude<LiveEvent, { kind: 'changed' }>,
): readonly LiveEvent[] {
  switch (event.kind) {
    case 'closed':
      return [event]
    case 'board':
    case 'people':
    case 'members':
    case 'meeting':
    case 'gathered':
      return [...queue.filter(({ kind }) => kind !== event.kind), event]
    case 'reacted':
      return queue.length > 200 ? queue : [...queue, event]
    case 'moved': {
      const places = new Map<string, Here>()
      for (const { connection, here } of queue
        .flatMap((one) => (one.kind === 'moved' ? one.moved : []))
        .concat(event.moved)) {
        const before = places.get(connection)
        places.set(connection, before === undefined ? here : joined(before, here))
      }
      const moved = Array.from(places, ([connection, here]) => ({ connection, here }))
      return [...queue.filter(({ kind }) => kind !== 'moved'), { kind: 'moved', moved }]
    }
    default:
      return [...queue, event]
  }
}
