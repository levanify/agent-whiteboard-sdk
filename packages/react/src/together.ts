import {
  type Ballot,
  type Camera,
  coloursOf,
  type Here,
  joined,
  type LiveEvent,
  type Meeting,
  mostChosen,
  movedOn,
  type PersonHere,
  type reactions,
  type Spot,
  viewOf,
} from '@agent-whiteboard/engine'
import { phrase } from './language/phrase.ts'
import { PrivateWriting } from './private-writing.ts'

/** Asks the server to do something on this board. Gives what went wrong, if anything did. */
export type Say = (method: 'POST' | 'DELETE', path: string, body?: unknown) => Promise<string | undefined>
export type Emoji = (typeof reactions)[number]
export interface Reaction {
  readonly id: number
  readonly emoji: Emoji
  readonly at: Spot
}
export interface Peer extends PersonHere {
  readonly colour: string
}
export interface TogetherView {
  /** Every other open window, and agents at work. */
  readonly peers: readonly Peer[]
  readonly reactions: readonly Reaction[]
  readonly following: Peer | undefined
  /** Somebody asks to look at what they see. */
  readonly asked: Peer | undefined
  readonly meeting: Meeting
  /** Private notes of this person that the server does not have, and why. */
  readonly unsaved: ReadonlyMap<string, string>
  /** When the meeting was heard, on the clock of this browser. */
  readonly heard: number
  readonly laser: boolean
  /** Whether a laser is still fading somewhere. */
  readonly lit: boolean
}
export interface Trail {
  readonly colour: string
  readonly points: readonly (Spot & { readonly age: number })[]
}

/** A window says where it is this often at most, and never twice at a time. */
const sayEvery = 60
export const laserFades = 900
const reactionLasts = 2_600
const closeEnough = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by
const sameCamera = (a: Camera, b: Camera): boolean =>
  a.x === b.x && a.y === b.y && a.zoom === b.zoom && a.width === b.width && a.height === b.height

/** The other people on a board: where they are, who follows whom, and what they run together. Nothing here is saved. */
export class Together {
  readonly #say: Say
  readonly #listeners = new Set<() => void>()
  #connection: string | undefined
  #people: readonly PersonHere[] = []
  #meeting: Meeting = { timer: null, vote: null, round: null }
  #heard = 0
  #ballot: Ballot | undefined
  #reactions: readonly Reaction[] = []
  #reactionCount = 0
  #asked: string | undefined
  #laser = false
  #lights = new Map<string, readonly (Spot & { readonly at: number })[]>()
  #dark: ReturnType<typeof setTimeout> | undefined
  #lit = false

  /** What this window shows and points at. */
  #mine: Here = {}
  #waiting: Here | undefined
  #saying = false

  #following: string | undefined
  /** The last places that following moved this window to. Any other place is one this person went to. */
  #led: readonly Camera[] = []
  #step: number | undefined
  #move: ((camera: Camera) => void) | undefined
  #isOver = false
  /** What this person writes for themselves until all is revealed. */
  readonly privately: PrivateWriting
  #view: TogetherView

  constructor(say: Say) {
    this.#say = say
    this.privately = new PrivateWriting(say, () => this.#tell())
    this.#view = this.#look()
  }
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  readonly view = (): TogetherView => this.#view
  #look(): TogetherView {
    const colours = this.#colours()
    const peers = this.#people
      .filter(({ connection }) => connection !== this.#connection)
      .map((person) => ({ ...person, colour: colours(person) }))
    const named = (connection: string | undefined) => peers.find((peer) => peer.connection === connection)
    return {
      peers,
      reactions: this.#reactions,
      following: named(this.#following),
      asked: named(this.#asked),
      meeting: { ...this.#withBallot(), round: this.privately.view() },
      unsaved: this.privately.failed(),
      heard: this.#heard,
      laser: this.#laser,
      lit: this.#lit,
    }
  }
  #colours(): (person: PersonHere | undefined) => string {
    const key = ({ id, name, via }: PersonHere) => (via === 'agent' ? name : id),
      all = coloursOf(this.#people.map(key))
    return (person) => (person && all.get(key(person))) ?? ''
  }
  #tell(): void {
    this.#view = this.#look()
    for (const listener of this.#listeners) listener()
  }
  readonly close = (): void => {
    this.#isOver = true
    clearTimeout(this.#dark)
    if (this.#step !== undefined) cancelAnimationFrame(this.#step)
    this.#people = []
    this.#asked = this.#following = undefined
    this.#tell()
  }

  /** Without a connection nobody else is seen. Whoever was followed is followed again when all are back. */
  alone(): void {
    this.#people = []
    this.#asked = undefined
    this.#tell()
  }

  hear(event: LiveEvent): void {
    switch (event.kind) {
      case 'joined':
        this.#connection = event.connection
        this.#queue(this.#mine)
        return
      case 'people':
        this.#people = event.people
        break
      case 'moved':
        for (const { connection, here } of event.moved) {
          if (here.laser !== undefined) this.#shine(connection, here.laser)
          this.#people = this.#people.map((one) =>
            one.connection === connection ? { ...one, here: movedOn(one.here, here) } : one,
          )
        }
        break
      case 'reacted': {
        const { emoji, at } = event.reacted,
          id = ++this.#reactionCount
        this.#reactions = [...this.#reactions.slice(-40), { id, emoji, at }]
        setTimeout(() => {
          this.#reactions = this.#reactions.filter((one) => one.id !== id)
          this.#tell()
        }, reactionLasts)
        break
      }
      case 'gathered':
        if (this.#following !== event.connection) this.#asked = event.connection
        break
      case 'meeting':
        this.#meeting = event.meeting
        this.privately.hear(event.meeting.round)
        this.#heard = Date.now()
        break
      case 'closed':
        this.close()
        return
      default:
        return
    }
    if (this.#following !== undefined) {
      if (this.#people.some(({ connection }) => connection === this.#following)) this.#chase()
      else this.#stop()
    }
    this.#tell()
  }

  #queue(here: Here): void {
    this.#mine = movedOn(this.#mine, here)
    this.#waiting = this.#waiting === undefined ? here : joined(this.#waiting, here)
    if (!this.#saying) void this.#sayHere()
  }
  async #sayHere(): Promise<void> {
    this.#saying = true
    while (this.#waiting !== undefined && this.#connection !== undefined && !this.#isOver) {
      const here = this.#waiting,
        { connection } = this
      this.#waiting = undefined
      if (Object.keys(here).length > 0) await this.#say('POST', 'here', { connection, here })
      await new Promise((done) => setTimeout(done, sayEvery))
    }
    this.#saying = false
  }
  get connection(): string | undefined {
    return this.#connection
  }
  get camera(): Camera | undefined {
    return this.#mine.camera
  }
  /** Tells what this window shows. It is also how a move by this person is told from one made by following. */
  readonly look = (camera: Camera): void => {
    const before = this.#mine.camera
    if (before !== undefined && sameCamera(before, camera)) return
    const isMine =
      this.#following !== undefined &&
      !this.#led.some(({ x, y, zoom }) => x === camera.x && y === camera.y && zoom === camera.zoom)
    this.#queue({ camera })
    if (isMine) this.stopFollowing()
    else if (this.#following !== undefined && camera.width !== before?.width) this.#chase()
  }
  readonly choose = (chosen: readonly string[]): void => {
    if (JSON.stringify(this.#mine.chosen ?? []) !== JSON.stringify(chosen))
      this.#queue({ chosen: chosen.slice(0, mostChosen) })
  }
  readonly point = (at: Spot | null): void => {
    const pointer = at === null ? null : { x: Number(at.x.toFixed(2)), y: Number(at.y.toFixed(2)) }
    const isLaser = this.#laser && pointer !== null
    this.#queue({ pointer, ...(isLaser ? { laser: [pointer] } : {}) })
    if (isLaser) {
      this.#shine(this.#connection ?? '', [pointer])
      this.#tell()
    }
  }

  readonly toggleLaser = (): void => {
    this.#laser = !this.#laser
    this.#tell()
  }
  /** Points that came together were made one after another, so they are shown that way. */
  #shine(connection: string, points: readonly Spot[]): void {
    const now = Date.now(),
      before = this.#lights.get(connection) ?? [],
      fresh = points.map((point, at) => ({ ...point, at: now + (at * sayEvery) / points.length }))
    this.#lights.set(connection, [...before.filter(({ at }) => now - at < laserFades), ...fresh])
    this.#lit = true
    clearTimeout(this.#dark)
    this.#dark = setTimeout(() => {
      this.#lit = false
      this.#lights.clear()
      this.#tell()
    }, laserFades + sayEvery)
  }
  trails(now: number): readonly Trail[] {
    const colours = this.#colours()
    return Array.from(this.#lights, ([connection, points]) => ({
      colour: colours(this.#people.find((one) => one.connection === connection)),
      points: points.flatMap(({ x, y, at }) =>
        now < at || now - at >= laserFades ? [] : [{ x, y, age: (now - at) / laserFades }],
      ),
    }))
  }

  /** The editor gives a way to move it here, and takes it back when it goes. */
  readonly leads = (move: (camera: Camera) => void): (() => void) => {
    this.#move = move
    return () => {
      if (this.#move === move) this.#move = undefined
    }
  }
  readonly follow = (connection: string): void => {
    this.#asked = undefined
    this.#following = connection
    this.#led = []
    this.#queue({ follows: connection })
    this.#chase()
    this.#tell()
  }
  #stop(): void {
    this.#following = undefined
    this.#led = []
    this.#queue({ follows: null })
  }
  readonly stopFollowing = (): void => {
    if (this.#following === undefined) return
    this.#stop()
    this.#tell()
  }
  /** Goes a part of the way in every frame, so a few places a second look like one movement. */
  #chase(): void {
    this.#step ??= requestAnimationFrame(() => {
      this.#step = undefined
      const mine = this.#mine.camera
      if (this.#following === undefined || mine === undefined || this.#move === undefined) return
      const to = viewOf(this.#following, this.#people, mine)
      if (to === undefined || sameCamera(mine, to)) return
      const isNear =
        closeEnough(mine.x, to.x, 0.5 / to.zoom) &&
        closeEnough(mine.y, to.y, 0.5 / to.zoom) &&
        closeEnough(mine.zoom / to.zoom, 1, 0.002)
      const part = (from: number, end: number) => (isNear || prefersStill() ? end : from + (end - from) * 0.22)
      const next = { ...to, x: part(mine.x, to.x), y: part(mine.y, to.y), zoom: part(mine.zoom, to.zoom) }
      this.#led = [...this.#led.slice(-30), next]
      this.#move(next)
      this.#chase()
    })
  }

  readonly notNow = (): void => {
    this.#asked = undefined
    this.#tell()
  }
  readonly gather = (): Promise<string | undefined> =>
    this.#say('POST', 'gather', { connection: this.#connection ?? '' })
  readonly react = (emoji: Emoji, at: Spot): Promise<string | undefined> =>
    this.#say('POST', 'react', { connection: this.#connection ?? '', emoji, at })
  readonly startTimer = (seconds: number) => this.#say('POST', 'timer', { do: 'start', seconds })
  readonly timer = (what: 'pause' | 'resume' | 'stop') => this.#say('POST', 'timer', { do: what })
  readonly startRound = () => this.privately.begin()
  readonly reveal = async (round: string): Promise<string | undefined> =>
    round === '' ? this.privately.giveUp() : this.#say('POST', `round/${round}/reveal`, {})
  readonly startVote = (frames: readonly string[], each: number) => this.#say('POST', 'vote', { frames, each })
  readonly closeVote = (vote: string) => this.#say('POST', `vote/${vote}/close`, {})
  readonly clearVote = (vote: string) => this.#say('DELETE', `vote/${vote}`)
  /** Shows the ballot at once. Of several quick ones only the last has to arrive. */
  readonly cast = async (vote: string, votes: readonly string[]): Promise<string | undefined> => {
    const isBusy = this.#ballot !== undefined
    this.#ballot = { vote, votes }
    this.#tell()
    if (isBusy) return undefined
    let sent: Ballot | undefined, wrong: string | undefined
    while (sent !== this.#ballot) {
      sent = this.#ballot
      wrong = await this.#say('POST', 'ballot', sent)
    }
    if (wrong === undefined) this.#meeting = this.#withBallot()
    this.#ballot = undefined
    this.#tell()
    return wrong
  }
  #withBallot(): Meeting {
    const { vote } = this.#meeting
    return vote?.state === 'open' && vote.id === this.#ballot?.vote
      ? { ...this.#meeting, vote: { ...vote, mine: this.#ballot.votes } }
      : this.#meeting
  }
}
const prefersStill = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches
/** What everybody is told when somebody wants them to look. An agent sees nothing itself: it shows a place. */
export const asksToLook = ({ name, via }: Peer): string =>
  via === 'agent'
    ? phrase('{name} asks everybody to look at a place', { name })
    : phrase('{name} asks everybody to look at what they see', { name })
