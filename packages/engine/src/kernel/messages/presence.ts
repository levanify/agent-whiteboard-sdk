import { z } from 'zod'
import { listOf, record, told } from '../define/ids.ts'

const spot = record({ x: z.number(), y: z.number() })
export type Spot = z.infer<typeof spot>
const Camera = record({
  x: z.number(),
  y: z.number(),
  zoom: z.number().positive(),
  width: z.number().positive(),
  height: z.number().positive(),
})
/** The middle of what a window shows, in board units, and the size of that window in pixels. */
export type Camera = z.infer<typeof Camera>

export const mostChosen = 200
export const mostLaserPoints = 64
/** What one open window shows and points at. A message carries only the parts that are new. */
export const Here = record({
  camera: Camera.optional(),
  pointer: spot.nullable().optional(),
  chosen: z.array(z.string().max(60)).max(mostChosen).readonly().optional(),
  /** Where the laser went since the message before. */
  laser: z.array(spot).max(mostLaserPoints).readonly().optional(),
  /** The connection this window follows. */
  follows: z.string().max(60).nullable().optional(),
})
export type Here = z.infer<typeof Here>

/** One open window of a person, or an agent at work. An agent has the ID of its person and its own name. */
export const PersonHere = told({
  id: z.string(),
  name: z.string(),
  via: z.enum(['web', 'agent']),
  connection: z.string(),
  here: Here,
})
export type PersonHere = z.infer<typeof PersonHere>
export const Moved = told({ connection: z.string(), here: Here })
export type Moved = z.infer<typeof Moved>

export const reactions = ['👍', '❤️', '🎉', '😂', '😮', '👏', '🤔', '👎'] as const
export const SentHere = record({ connection: z.string().max(60), here: Here })
export const SentReaction = record({ connection: z.string().max(60), emoji: z.enum(reactions), at: spot })
export const SentGather = record({ connection: z.string().max(60) })
export const Reacted = told({ connection: z.string(), emoji: z.enum(reactions), at: spot })
export const Member = told({ id: z.string(), name: z.string() })
export type Member = z.infer<typeof Member>
export const Members = listOf(Member)

/** Where a window is once this has happened. Laser points are passed on and never kept. */
export function movedOn(before: Here, { laser: _passing, ...now }: Here): Here {
  return { ...before, ...now }
}
/** Two messages of one window as one. */
export function joined(first: Here, second: Here): Here {
  const laser = [...(first.laser ?? []), ...(second.laser ?? [])].slice(-mostLaserPoints)
  return { ...first, ...second, ...(laser.length === 0 ? {} : { laser }) }
}

const colours = [
  '#c2255c',
  '#9c36b5',
  '#6741d9',
  '#3b5bdb',
  '#1864ab',
  '#0b7285',
  '#087f5b',
  '#2a7a39',
  '#a04d00',
  '#c92a2a',
] as const
/** The place of the colour of somebody who is alone on a board. */
function colourAt(id: string): number {
  let sum = 2_166_136_261
  for (const letter of id) sum = Math.imul(sum ^ (letter.codePointAt(0) ?? 0), 16_777_619) >>> 0
  return sum % colours.length
}
/**
 * A colour for each of these, by their ID. Everybody has one of their own while there are enough, and hears of the
 * others in the same order, so it is the same on every screen. White is readable on all of them.
 */
export function coloursOf(ids: readonly string[]): ReadonlyMap<string, string> {
  const found = new Map<string, string>(),
    taken = new Set<string>()
  for (const id of new Set(ids)) {
    const from = colourAt(id),
      turns = [...colours.slice(from), ...colours.slice(0, from)]
    const colour = turns.find((one) => !taken.has(one)) ?? turns[0] ?? colours[0]
    taken.add(colour)
    found.set(id, colour)
  }
  return found
}

/** Shows at least what the other window shows, whatever the size of this one. */
export function sameView(theirs: Camera, mine: Pick<Camera, 'width' | 'height'>): Camera {
  const zoom = theirs.zoom * Math.min(mine.width / theirs.width, mine.height / theirs.height)
  return { x: theirs.x, y: theirs.y, zoom, width: mine.width, height: mine.height }
}
/** What to look at to follow a connection. Following somebody who follows leads to the one in front. */
export function viewOf(
  connection: string,
  people: readonly PersonHere[],
  mine: Camera,
  passed: readonly string[] = [],
): Camera | undefined {
  const here = people.find((one) => one.connection === connection)?.here
  if (here === undefined || passed.includes(connection)) return undefined
  if (typeof here.follows === 'string') return viewOf(here.follows, people, mine, [...passed, connection])
  if (here.camera !== undefined) return sameView(here.camera, mine)
  // An agent has no window. What it works on is moved into the middle.
  return here.pointer == null ? undefined : { ...mine, ...here.pointer }
}
