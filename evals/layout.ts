/**
 * How well can people read a diagram after `layoutFrames`? 270 made-up diagrams of nine kinds. Each one is made
 * together with a drawing in which no two arrows cross, so every crossing that the layout leaves could be avoided.
 * It also counts arrows that run through a box, labels that lie on something, bends, how stretched the whole is, and how
 * far boxes move when three more arrive.
 *
 * No model is called. It takes only what the engine exports, from its source, because no version has a built package at
 * a fixed place: `pnpm bench --against v0.6.0` works.
 *
 * Not measured: whether the picture is beautiful, and what a cleverer use of `hold` or `into` would give. Crossings
 * stand for how readable it is, which is what studies of graph drawing found to matter most, and not something that we tested
 * with people. To compare with dagre or ELK, give them the same `Diagram`, set the places with `moveFrame`, and write
 * the result as another subject. The arrows are then still drawn by our router.
 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import {
  type BoardEdit,
  boards,
  isRefusal,
  labelRoom,
  labelsOf,
  type Refusal,
  routes,
} from '../packages/engine/src/index.ts'

const { BENCH_OUT, BENCH_VERSION, BENCH_MACHINE } = process.env
if (!BENCH_OUT) throw new Error('Run it with `pnpm bench`')
const EACH = 30
const words =
  'review order invoice approve customer payment ship notify legal draft publish warehouse refund stock manager budget check sign archive request'.split(
    ' ',
  )

interface Point {
  readonly x: number
  readonly y: number
}
interface Box extends Point {
  readonly width: number
  readonly height: number
}
interface Arrow {
  readonly from: number
  readonly to: number
  /** Its way in the drawing without crossings. The point (3, 1) is the second place of the fourth column. */
  readonly way: readonly Point[]
}
interface Diagram {
  readonly boxes: number
  readonly arrows: readonly Arrow[]
}
interface Kind {
  readonly boxes: readonly [least: number, most: number]
  /** How likely a box has an arrow that skips columns, and how likely two boxes lead to the same one. */
  readonly skips: number
  readonly joins: number
  readonly goesBack?: true
  readonly labels?: true
  readonly manySizes?: true
  readonly way?: 'tree' | 'mermaid' | 'added'
}
const process20 = { boxes: [20, 30], skips: 0.15, joins: 0.35 } as const
const kinds: Readonly<Record<string, Kind>> = {
  'organisation chart': { boxes: [15, 40], skips: 0, joins: 0, way: 'tree' },
  'small process': { boxes: [6, 12], skips: 0.15, joins: 0.35 },
  'large process': { boxes: [50, 80], skips: 0.15, joins: 0.35 },
  'arrows that skip steps': { ...process20, skips: 0.7 },
  'arrows that go back': { ...process20, skips: 0.7, goesBack: true },
  'labels on arrows': { ...process20, labels: true },
  'boxes of many sizes': { ...process20, manySizes: true },
  'from Mermaid text': { ...process20, way: 'mermaid' },
  'three boxes added': { ...process20, way: 'added' },
}

/** The same seed gives the same diagram, whatever the others are. */
function dice(start: number) {
  let seed = start
  const roll = () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 3; i++) roll()
  const upTo = (most: number) => Math.floor(roll() * (most + 1))
  const shuffled = <T>(list: readonly T[]): T[] =>
    list
      .map((one) => ({ one, at: roll() }))
      .sort((a, b) => a.at - b.at)
      .map(({ one }) => one)
  const text = () => Array.from({ length: 1 + upTo(3) }, () => words[upTo(words.length - 1)]).join(' ')
  return { roll, upTo, shuffled, text }
}
type Dice = ReturnType<typeof dice>

/** A place in a column: a box, or an arrow on its way to a later column. */
type Place = { readonly box: number } | { readonly from: number; readonly way: readonly Point[] }
/** Column by column. Whatever leaves a place goes next to what left the place above it, so nothing ever crosses. */
function diagram({ roll, upTo }: Dice, { boxes: [least, most], skips, joins, goesBack }: Kind): Diagram {
  const wanted = least + upTo(most - least),
    arrows: Arrow[] = [],
    before = new Map<number, readonly number[]>()
  let column: Place[] = [{ box: 0 }],
    boxes = 1
  for (let x = 0; boxes < wanted; x++) {
    const next: Place[] = [],
      lastBox = column.findLastIndex((place) => 'box' in place)
    for (const [y, place] of column.entries()) {
      const above = next.at(-1),
        end = { x: x + 1, y: next.length - 1 }
      if ('from' in place) {
        const way = [...place.way, { x, y }]
        if (above && 'box' in above && roll() < 0.5)
          arrows.push({ from: place.from, to: above.box, way: [...way, end] })
        else next.push({ from: place.from, way })
        continue
      }
      const { box } = place,
        lead = (to: number, at: number) => {
          arrows.push({
            from: box,
            to,
            way: [
              { x, y },
              { x: x + 1, y: at },
            ],
          })
          before.set(to, [...(before.get(to) ?? []), box])
        }
      if (above && 'box' in above && roll() < joins) lead(above.box, end.y)
      // At least one box in each column, and columns that a screen can show.
      const isNeeded = y === lastBox && !next.some((one) => 'box' in one)
      const count = Math.max(isNeeded ? 1 : 0, upTo(next.length > 5 ? 1 : 3))
      for (let i = 0; i < count && boxes < wanted; i++) {
        lead(boxes, next.length)
        next.push({ box: boxes++ })
      }
      if (roll() < skips) next.push({ from: box, way: [{ x, y }] })
    }
    column = next
  }
  const leadsTo = (from: number, to: number): boolean =>
    from === to || (before.get(to) ?? []).some((earlier) => leadsTo(from, earlier))
  // A skipping arrow turned round goes back to an earlier step, and the drawing stays as it is.
  const turned = arrows.map((arrow) =>
    goesBack && arrow.way.length > 2 && leadsTo(arrow.from, arrow.to)
      ? { from: arrow.to, to: arrow.from, way: arrow.way.toReversed() }
      : arrow,
  )
  return { boxes, arrows: turned }
}

const pairs = <T>(list: readonly T[]): (readonly [T, T])[] =>
  list.flatMap((one, i) => list.slice(i + 1).map((other) => [one, other] as const))
const steps = (way: readonly Point[]) => way.slice(1).flatMap((end, i) => (way[i] ? [[way[i], end] as const] : []))
const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
/**
 * How often two arrows cross. Those that only touch, or run together for a while, do not count. Where one crosses two that
 * run together, a reader sees one crossing and this counts two: a layout cannot do better by hiding arrows behind others.
 */
const crossings = (ways: readonly (readonly Point[])[]): number =>
  pairs(ways.map(steps)).reduce(
    (sum, [one, other]) =>
      sum +
      one.reduce(
        (all, [a, b]) =>
          all + other.filter(([c, d]) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0).length,
        0,
      ),
    0,
  )
const overlap = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 2 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 2
/** Our lines go straight across or down, so the room of a step is a box of almost no width. */
const runsThrough = (way: readonly Point[], box: Box) =>
  steps(way).some(([a, b]) =>
    overlap(box, {
      x: Math.min(a.x, b.x) - 1.5,
      y: Math.min(a.y, b.y) - 1.5,
      width: Math.abs(a.x - b.x) + 3,
      height: Math.abs(a.y - b.y) + 3,
    }),
  )
const middle = (list: readonly number[]) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0
const mean = (list: readonly number[]) => list.reduce((sum, one) => sum + one, 0) / Math.max(1, list.length)

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function emptyBoard() {
  let id = 0
  const context = () => ({
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  })
  return boards.create('Diagram', { context })
}
type Session = ReturnType<typeof emptyBoard>
const readerOf = ({ reader }: Session) => {
  assert(reader)
  return reader
}
const placesOf = (session: Session): ReadonlyMap<string, Box> => readerOf(session).frames

/** Draws the diagram as an agent would, with the boxes anywhere, and lays it out. */
function laidOut(random: Dice, { boxes, arrows }: Diagram, kind: Kind) {
  const session = emptyBoard()
  // Neither the IDs nor the order may give away where a box belongs.
  const names = random.shuffled(Array.from({ length: boxes }, (_, i) => `b_${i}`)),
    spots = random.shuffled(names.map((_, i) => i)),
    says = names.map(() => random.text())
  const label = () => (kind.labels ? random.text() : '')
  const one = (box: number): BoardEdit => ({
    edit: 'addFrame',
    id: names[box],
    x: ((spots[box] ?? 0) % 8) * 340,
    y: Math.floor((spots[box] ?? 0) / 8) * 180,
    width: kind.manySizes ? 120 + random.upTo(200) : 160,
    height: kind.manySizes ? 60 + random.upTo(100) : 80,
    label: says[box] ?? '',
    clip: true,
  })
  const line = ({ from, to }: Arrow): BoardEdit => ({
    edit: 'connectFrames',
    from: { id: names[from] ?? '', side: 'auto' },
    to: { id: names[to] ?? '', side: 'auto' },
    label: label(),
  })
  let ms = 0
  const timed = (edits: readonly BoardEdit[]) => {
    const start = performance.now()
    value(session.edit(edits))
    ms = performance.now() - start
  }
  const layOut = (ids: readonly string[]) =>
    timed([
      kind.way === 'tree'
        ? { edit: 'layoutFrames', ids, layout: 'tree', direction: 'down' }
        : { edit: 'layoutFrames', ids, layout: 'flow', direction: 'right' },
    ])
  const order = random.shuffled(names.map((_, i) => i)),
    drawn = random.shuffled(arrows)
  if (kind.way === 'mermaid') {
    const source = [
      'flowchart LR',
      ...order.map((box) => `n${box}[${says[box]}]`),
      ...drawn.map(({ from, to }) => `n${from} --> n${to}`),
    ].join('\n')
    timed([{ edit: 'importDiagram', source, x: 0, y: 0 }])
    return { session, ms }
  }
  const leads = new Set(arrows.map(({ from }) => from)),
    late = new Set(kind.way === 'added' ? order.filter((box) => !leads.has(box)).slice(0, 3) : []),
    isLate = ({ to }: Arrow) => late.has(to)
  const early = order.filter((box) => !late.has(box))
  value(session.edit([...early.map(one), ...drawn.filter((arrow) => !isLate(arrow)).map(line)]))
  layOut(early.flatMap((box) => names[box] ?? []))
  if (late.size === 0) return { session, ms }
  const before = new Map(placesOf(session))
  value(session.edit([...[...late].map(one), ...drawn.filter(isLate).map(line)]))
  layOut(names)
  const after = placesOf(session)
  const moves = [...before].flatMap(([id, { x, y }]) => {
    const now = after.get(id)
    return now ? [{ x: now.x - x, y: now.y - y }] : []
  })
  // When all of them move together, nothing changed for who looks at it.
  const [x, y] = [middle(moves.map((move) => move.x)), middle(moves.map((move) => move.y))]
  return { session, ms, moved: mean(moves.map((move) => Math.hypot(move.x - x, move.y - y))) }
}

function measured(session: Session, { boxes, arrows }: Diagram) {
  const lines = value(routes(readerOf(session))),
    frames = placesOf(session),
    all = [...frames.values()]
  assert.equal(frames.size, boxes, 'Every box is there')
  assert.equal(lines.length, arrows.length, 'Every arrow is there')
  const edges = readerOf(session).edges
  const others = (id: string) => {
    const ends = [...edges.values()].filter((edge) => edge.id === id).flatMap(({ from, to }) => [from, to])
    const own = new Set(ends.flatMap((end) => ('id' in end ? [String(end.id)] : [])))
    return [...frames].filter(([frame]) => !own.has(frame)).map(([, box]) => box)
  }
  const labels = lines.flatMap((line) => labelsOf(line).map((label) => labelRoom(label, line.look)))
  const hidden = labels.filter(
    (label) =>
      all.some((box) => overlap(box, label)) || labels.some((other) => other !== label && overlap(other, label)),
  )
  const width = Math.max(...all.map((box) => box.x + box.width)) - Math.min(...all.map((box) => box.x)),
    height = Math.max(...all.map((box) => box.y + box.height)) - Math.min(...all.map((box) => box.y))
  const each100 = (count: number, of: number) => Number(((100 * count) / of).toFixed(2))
  return {
    crossings: each100(crossings(lines.map(({ points }) => points)), lines.length),
    through: each100(
      lines.filter(({ id, points }) => others(id).some((box) => runsThrough(points, box))).length,
      lines.length,
    ),
    ...(labels.length > 0 && { hidden: each100(hidden.length, labels.length) }),
    bends: Number(mean(lines.map(({ points }) => points.length - 2)).toFixed(2)),
    stretch: Number((Math.max(width, height) / Math.min(width, height)).toFixed(2)),
  }
}

const cases = Object.entries(kinds).flatMap(([group, kind], at) =>
  Array.from({ length: EACH }, (_, i) => {
    // Diagrams without three last boxes cannot get three more, so another one is made.
    const random = dice(1000 * (at + 1) + i)
    let made = diagram(random, kind)
    const ends = ({ boxes, arrows }: Diagram) => boxes - new Set(arrows.map(({ from }) => from)).size
    while (kind.way === 'added' && ends(made) < 3) made = diagram(random, kind)
    assert.equal(crossings(made.arrows.map(({ way }) => way)), 0, 'It can be drawn without a crossing')
    const { session, ms, moved } = laidOut(random, made, kind)
    return {
      id: `${group} ${i + 1}`,
      group,
      ...(i % 3 === 0 && { held: true }),
      values: {
        ...measured(session, made),
        ...(moved !== undefined && { moved: Math.round(moved) }),
        ms: Number(ms.toFixed(2)),
      },
    }
  }),
)
const result = {
  benchmark: 'layout',
  form: 'synthetic',
  question: 'How well can people read a diagram that was laid out for them?',
  data: { source: 'evals/layout.ts', version: '1', licence: 'Apache-2.0' },
  subject: { name: 'agent-whiteboard-sdk', version: BENCH_VERSION },
  run: { command: 'pnpm bench', machine: BENCH_MACHINE, at: new Date().toISOString(), model: null },
  metrics: {
    crossings: { unit: 'per 100 arrows', better: 'lower' },
    through: { unit: 'per 100 arrows', better: 'lower' },
    hidden: { unit: 'per 100 labels', better: 'lower' },
    bends: { unit: 'per arrow', better: 'lower' },
    stretch: { unit: 'times as long as wide', better: 'lower' },
    moved: { unit: 'units', better: 'lower' },
    ms: { unit: 'ms', better: 'lower' },
  },
  main: 'crossings',
  cases,
}
writeFileSync(BENCH_OUT, JSON.stringify(result))
