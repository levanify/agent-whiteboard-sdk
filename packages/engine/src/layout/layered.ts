import { layers } from '../model/flow.ts'

/** A box to place. Along is the way the flow goes, across is the other way. */
export interface Step {
  readonly id: string
  readonly long: number
  readonly wide: number
  /** Where it is now, which decides between orders that are equally good. */
  readonly along: number
  readonly across: number
}
export interface Link {
  readonly from: string
  readonly to: string
  /** How much room its label needs. */
  readonly label: number
}
export interface Spot {
  readonly along: number
  readonly across: number
}
export type Spots = Map<string, Spot>

const mostBends = 20_000
const sweeps = 12

/** In a circle without a beginning, the step that more arrows leave than reach is the likeliest one. */
function byWeight(steps: readonly Step[], links: readonly Link[]): readonly Step[] {
  const balance = new Map<string, number>()
  for (const { from, to } of links) balance.set(from, (balance.get(from) ?? 0) - 1).set(to, (balance.get(to) ?? 0) + 1)
  return steps.toSorted((a, b) => (balance.get(a.id) ?? 0) - (balance.get(b.id) ?? 0))
}
/** The links without those that lead back to where the flow came from. The likeliest beginning of a circle comes first. */
export function forward(
  steps: readonly Step[],
  links: readonly Link[],
  likely: readonly Step[] = byWeight(steps, links),
): readonly Link[] {
  const out = new Map<string, Link[]>(),
    entered = new Set(links.map((link) => link.to))
  for (const link of links) out.set(link.from, [...(out.get(link.from) ?? []), link])
  const state = new Map<string, 'open' | 'done'>(),
    kept = new Set<Link>()
  const starts = [...steps.filter(({ id }) => !entered.has(id)), ...likely]
  for (const { id } of starts) {
    if (state.has(id)) continue
    state.set(id, 'open')
    const path = [{ id, next: 0 }]
    for (let here = path.at(-1); here !== undefined; here = path.at(-1)) {
      const link = out.get(here.id)?.[here.next++]
      if (link === undefined) {
        state.set(here.id, 'done')
        path.pop()
      } else if (state.get(link.to) !== 'open') {
        kept.add(link)
        if (!state.has(link.to)) {
          state.set(link.to, 'open')
          path.push({ id: link.to, next: 0 })
        }
      }
    }
  }
  return links.filter((link) => kept.has(link))
}

/** The column of each step. A step that only starts something stands just before it. */
export function ranksOf(steps: readonly Step[], links: readonly Link[]): ReadonlyMap<string, number> {
  const found = layers(new Map(steps.map((step) => [step.id, step])), links)
  if (found === undefined) throw new Error('The links still go round')
  const ranks = new Map(steps.map(({ id }) => [id, found.get(id) ?? 0])),
    entered = new Set(links.map((link) => link.to)),
    soonest = new Map<string, number>()
  for (const { from, to } of links) soonest.set(from, Math.min(soonest.get(from) ?? Infinity, ranks.get(to) ?? 0))
  for (const [id, next] of soonest) if (!entered.has(id)) ranks.set(id, next - 1)
  return ranks
}

/** Where each column starts. Labels on the arrows between two columns get the room they need. */
export function columns(
  steps: readonly Step[],
  links: readonly Link[],
  ranks: ReadonlyMap<string, number>,
  gap: number,
): readonly { readonly start: number; readonly long: number }[] {
  const long: number[] = [],
    room: number[] = []
  for (const step of steps) {
    const rank = ranks.get(step.id) ?? 0
    long[rank] = Math.max(long[rank] ?? 0, step.long)
  }
  for (const link of links) {
    const rank = ranks.get(link.from) ?? 0
    room[rank] = Math.max(room[rank] ?? 0, link.label)
  }
  let start = 0
  return Array.from(long, (size = 0, rank) => {
    const column = { start, long: size }
    start += size + Math.max(gap, room[rank] ?? 0)
    return column
  })
}

interface Node {
  readonly key: string
  readonly step: Step | undefined
  readonly wide: number
  readonly before: Node[]
  readonly after: Node[]
}
const mean = (numbers: readonly number[]): number => numbers.reduce((sum, n) => sum + n, 0) / numbers.length

function crossings(rows: readonly (readonly Node[])[]): number {
  let count = 0
  for (const [rank, row] of rows.entries()) {
    const places = new Map((rows[rank + 1] ?? []).map((node, i) => [node, i]))
    const ends = row.flatMap((node) => node.after.map((next) => places.get(next) ?? 0).sort((a, b) => a - b))
    // Each end that a later one stands before is a crossing. Counted in a tree of sums.
    const sums = new Array<number>(places.size + 1).fill(0)
    for (const [seen, end] of ends.entries()) {
      let before = 0
      for (let i = end + 1; i > 0; i -= i & -i) before += sums[i] ?? 0
      count += seen - before
      for (let i = end + 1; i < sums.length; i += i & -i) sums[i] = (sums[i] ?? 0) + 1
    }
  }
  return count
}
function untangled(first: readonly Node[][]): readonly Node[][] {
  let rows = first,
    best = first,
    fewest = crossings(first)
  for (let sweep = 0; sweep < sweeps && fewest > 0; sweep++) {
    const down = sweep % 2 === 0,
      next = rows.map((row) => [...row])
    for (let i = 1; i < next.length; i++) {
      const rank = down ? i : next.length - 1 - i
      const beside = new Map((next[down ? rank - 1 : rank + 1] ?? []).map((node, at) => [node, at]))
      const wants = new Map(
        next[rank]?.map((node, at) => {
          const near = (down ? node.before : node.after).flatMap((other) => beside.get(other) ?? [])
          return [node, near.length === 0 ? at : mean(near)]
        }),
      )
      next[rank]?.sort((a, b) => (wants.get(a) ?? 0) - (wants.get(b) ?? 0))
    }
    rows = next
    const count = crossings(rows)
    if (count < fewest) {
      best = rows
      fewest = count
    }
  }
  return best
}
/** Places as near as possible to the wanted ones, in this order and with room between them. */
export function spaced(wants: readonly number[], room: readonly number[]): number[] {
  const offsets: number[] = []
  let offset = 0
  for (const [i] of wants.entries()) {
    if (i > 0) offset += room[i - 1] ?? 0
    offsets.push(offset)
  }
  const blocks: { sum: number; count: number }[] = []
  for (const [i, want] of wants.entries()) {
    let block = { sum: want - (offsets[i] ?? 0), count: 1 }
    for (let last = blocks.at(-1); last !== undefined; last = blocks.at(-1)) {
      if (last.sum / last.count < block.sum / block.count) break
      block = { sum: block.sum + last.sum, count: block.count + last.count }
      blocks.pop()
    }
    blocks.push(block)
  }
  return blocks
    .flatMap(({ sum, count }) => new Array<number>(count).fill(sum / count))
    .map((at, i) => at + (offsets[i] ?? 0))
}

/** One connected flow in columns, with few crossings and arrows as straight as they can be. */
export function layered(steps: readonly Step[], links: readonly Link[], gap: number): Spots {
  const ranks = ranksOf(steps, links),
    places = columns(steps, links, ranks, gap * 2)
  const nodes = new Map<string, Node>(
    steps.map((step) => [step.id, { key: step.id, step, wide: step.wide, before: [], after: [] }]),
  )
  const rows: Node[][] = places.map(() => [])
  for (const step of steps.toSorted((a, b) => a.across - b.across || a.along - b.along)) {
    const node = nodes.get(step.id)
    if (node !== undefined) rows[ranks.get(step.id) ?? 0]?.push(node)
  }
  const join = (a: Node, b: Node) => {
    a.after.push(b)
    b.before.push(a)
  }
  const rankOf = (id: string) => ranks.get(id) ?? 0
  const bends = links.reduce((sum, { from, to }) => sum + rankOf(to) - rankOf(from) - 1, 0)
  for (const [i, { from, to }] of links.entries()) {
    const start = nodes.get(from),
      end = nodes.get(to)
    if (start === undefined || end === undefined || (bends > mostBends && rankOf(to) - rankOf(from) > 1)) continue
    let last = start
    // An arrow that skips columns keeps a place free in each of them.
    for (let rank = rankOf(from) + 1; rank < rankOf(to); rank++) {
      const bend: Node = { key: `${i} ${rank}`, step: undefined, wide: 0, before: [], after: [] }
      rows[rank]?.push(bend)
      join(last, bend)
      last = bend
    }
    join(last, end)
  }
  const order = untangled(rows),
    centre = new Map<Node, number>()
  const rooms = order.map((row) => row.slice(1).map((node, i) => ((row[i]?.wide ?? 0) + node.wide) / 2 + gap))
  for (const [rank, row] of order.entries()) {
    let at = 0
    for (const [i, node] of row.entries()) {
      centre.set(node, at)
      at += rooms[rank]?.[i] ?? 0
    }
  }
  for (let sweep = 0; sweep <= sweeps; sweep++) {
    const down = sweep % 2 === 0
    for (let i = 0; i < order.length; i++) {
      const rank = down ? i : order.length - 1 - i,
        row = order[rank] ?? []
      const wants = row.map((node) => {
        const near = sweep === sweeps ? [...node.before, ...node.after] : down ? node.before : node.after
        return near.length === 0 ? (centre.get(node) ?? 0) : mean(near.map((other) => centre.get(other) ?? 0))
      })
      for (const [at, place] of spaced(wants, rooms[rank] ?? []).entries()) {
        const node = row[at]
        if (node !== undefined) centre.set(node, place)
      }
    }
  }
  const spots: Spots = new Map()
  for (const node of nodes.values()) {
    const { step } = node,
      place = places[ranks.get(node.key) ?? 0]
    if (step !== undefined && place !== undefined)
      spots.set(step.id, {
        along: place.start + (place.long - step.long) / 2,
        across: (centre.get(node) ?? 0) - step.wide / 2,
      })
  }
  return spots
}

/** Parents before their children, each above the middle of them. */
export function tree(steps: readonly Step[], links: readonly Link[], gap: number): Spots {
  const entered = new Set(links.map((link) => link.to)),
    byId = new Map(steps.map((step) => [step.id, step])),
    out = new Map<string, Link[]>()
  for (const link of links) out.set(link.from, [...(out.get(link.from) ?? []), link])
  const children = new Map<string, Step[]>(),
    ranks = new Map<string, number>(),
    used: Link[] = []
  const roots = steps.filter(({ id }) => !entered.has(id)),
    order: Step[] = []
  // Each step hangs under the first parent that reaches it.
  for (const root of roots) {
    ranks.set(root.id, 0)
    order.push(root)
  }
  for (const step of order)
    for (const link of out.get(step.id) ?? []) {
      const child = byId.get(link.to)
      if (child === undefined || ranks.has(child.id)) continue
      ranks.set(child.id, (ranks.get(step.id) ?? 0) + 1)
      children.set(step.id, [...(children.get(step.id) ?? []), child])
      used.push(link)
      order.push(child)
    }
  const spans = new Map<string, number>()
  const below = (id: string) => (children.get(id) ?? []).toSorted((a, b) => a.across - b.across || a.along - b.along)
  const spanOf = (list: readonly Step[]) =>
    list.reduce((sum, { id }) => sum + (spans.get(id) ?? 0), 0) + gap * Math.max(0, list.length - 1)
  for (const step of order.toReversed()) spans.set(step.id, Math.max(step.wide, spanOf(below(step.id))))
  const places = columns(order, used, ranks, gap * 2),
    starts = new Map<string, number>(),
    spots: Spots = new Map()
  let at = 0
  for (const root of roots) {
    starts.set(root.id, at)
    at += (spans.get(root.id) ?? 0) + gap
  }
  for (const step of order) {
    const start = starts.get(step.id) ?? 0,
      span = spans.get(step.id) ?? 0,
      next = below(step.id),
      place = places[ranks.get(step.id) ?? 0]
    spots.set(step.id, { along: place?.start ?? 0, across: start + (span - step.wide) / 2 })
    let child = start + (span - spanOf(next)) / 2
    for (const { id } of next) {
      starts.set(id, child)
      child += (spans.get(id) ?? 0) + gap
    }
  }
  return spots
}

/** Rows and columns in reading order. */
export function grid(steps: readonly Step[], gap: number, count = Math.ceil(Math.sqrt(steps.length))): Spots {
  const rows: Step[][] = []
  // Steps that start before the middle of the first one in a row are in that row now.
  const inOrder: Step[] = []
  for (const step of steps.toSorted((a, b) => a.across - b.across)) {
    const row = rows.at(-1),
      first = row?.[0]
    if (row === undefined || first === undefined || step.across > first.across + first.wide / 2) rows.push([step])
    else row.push(step)
  }
  for (const row of rows) inOrder.push(...row.sort((a, b) => a.along - b.along))
  const across = Math.max(1, Math.min(count, steps.length)),
    long: number[] = [],
    wide: number[] = []
  for (const [i, step] of inOrder.entries()) {
    const column = i % across,
      row = Math.floor(i / across)
    long[column] = Math.max(long[column] ?? 0, step.long)
    wide[row] = Math.max(wide[row] ?? 0, step.wide)
  }
  const sum = (sizes: readonly number[], to: number) => sizes.slice(0, to).reduce((all, size) => all + size + gap, 0)
  return new Map(
    inOrder.map((step, i) => [step.id, { along: sum(long, i % across), across: sum(wide, Math.floor(i / across)) }]),
  )
}

/** Around a circle from the top, the way a clock goes: in the order of the links, and else as one reads. */
export function circle(steps: readonly Step[], links: readonly Link[], gap: number): Spots {
  const next = new Map<string, string[]>(),
    byId = new Map(steps.map((step) => [step.id, step])),
    entered = new Set(links.map(({ to }) => to)),
    order = new Set<Step>()
  for (const { from, to } of links) next.set(from, [...(next.get(from) ?? []), to])
  for (const start of [...steps.filter(({ id }) => !entered.has(id)), ...steps]) {
    const waiting = [start]
    for (let step = waiting.pop(); step !== undefined; step = waiting.pop()) {
      if (order.has(step)) continue
      order.add(step)
      waiting.push(...(next.get(step.id) ?? []).toReversed().flatMap((id) => byId.get(id) ?? []))
    }
  }
  const all = [...order],
    across = all.map(({ long, wide }) => Math.hypot(long, wide) + gap),
    // As far from each other as the two are large, so that lines between them have room.
    apart = across.map((size, i) => (size + (across[(i + 1) % all.length] ?? size)) / 2)
  const turn = (radius: number) => apart.reduce((sum, chord) => sum + 2 * Math.asin(Math.min(1, chord / 2 / radius)), 0)
  let small = Math.max(...apart) / 2,
    large = apart.reduce((sum, chord) => sum + chord, small)
  for (let i = 0; i < 50; i++) {
    const middle = (small + large) / 2
    if (turn(middle) > 2 * Math.PI) small = middle
    else large = middle
  }
  const spots: Spots = new Map(),
    spare = (2 * Math.PI - turn(large)) / all.length
  let angle = -Math.PI / 2
  for (const [i, { id, long, wide }] of all.entries()) {
    spots.set(id, { along: large * Math.cos(angle) - long / 2, across: large * Math.sin(angle) - wide / 2 })
    angle += 2 * Math.asin(Math.min(1, (apart[i] ?? 0) / 2 / large)) + spare
  }
  return spots
}
