import { Result } from 'effect'
import type { Context } from '../kernel/define/edit.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { type Diagram, invalid, plainRelations } from '../model/diagram.ts'
import { imported } from '../model/flow.ts'
import { distance } from '../model/frame.ts'
import { firstStyle } from '../model/style.ts'
import { forward, layered, type Step } from './layered.ts'
import { widthOf } from './measure.ts'

const size = 14,
  gap = 80,
  least = { width: 160, height: 80 }

/** The words of a box, and how large it is with them. */
function boxOf({ label, members = [] }: Diagram['participants'][number]) {
  if (members.length === 0) return { label, ...least }
  const lines = [...label.split('\n'), ...members],
    long = Math.max(...lines.map((line) => widthOf(line, size, true)))
  return {
    label: lines.join('\n'),
    runs: [{ text: label, bold: true }, { text: `\n${members.join('\n')}` }],
    style: { ...firstStyle('rect'), align: 'left' },
    // The words have 85% of a box.
    width: Math.min(480, Math.max(least.width, Math.ceil((long + 8) / 0.85))),
    height: Math.max(least.height, Math.ceil((lines.length * size * 1.3 + 8) / 0.85)),
  }
}

type Sized = ReturnType<typeof boxOf> & { readonly key: string }
/** A sequence diagram is one row. In the others what a class comes from stands above it, and entities go to the right. */
function spotsOf({ kind, relations }: Pick<Diagram, 'kind' | 'relations'>, boxes: readonly Sized[]) {
  if (kind === 'sequence') return new Map(boxes.map(({ key }, i) => [key, { x: i * 240, y: 0 }]))
  const isDown = kind === 'class'
  const steps = boxes.map(({ key, width, height }, i): Step => {
    return { id: key, long: isDown ? height : width, wide: isDown ? width : height, along: 0, across: i }
  })
  const links = relations.map(({ kind, from, to, label }) => {
    const isUp = kind === 'inheritance' || kind === 'realization'
    return { from: isUp ? to : from, to: isUp ? from : to, label: isDown ? 40 : Math.min(280, label.length * 8 + 80) }
  })
  const spots = layered(steps, forward(steps, links, steps), gap),
    first = Math.min(...Array.from(spots.values(), ({ across }) => across))
  return new Map(
    Array.from(spots, ([key, { along, across }]) => [
      key,
      isDown ? { x: across - first, y: along } : { x: along, y: across - first },
    ]),
  )
}

/** The frames and connectors of a class, entity or sequence diagram, with their top left corner at x and y. */
export function drawnDiagram(input: Diagram, context: Context) {
  const { participants, relations, kind, x, y } = input
  const index = new Map(participants.map((p, i) => [p.key, i]))
  if (
    index.size !== participants.length ||
    Result.isFailure(readAs(distance, x)) ||
    Result.isFailure(readAs(distance, y))
  )
    return invalid()
  for (const link of relations) {
    const expected = link.kind === 'er' ? 'er' : link.kind === 'message' ? 'sequence' : 'class'
    if (expected !== kind || link.from === link.to || !index.has(link.from) || !index.has(link.to)) return invalid()
  }
  const boxes = participants.map((one) => ({ key: one.key, ...boxOf(one) })),
    spots = spotsOf(input, boxes),
    byKey = new Map(boxes.map((box) => [box.key, { ...box, ...(spots.get(box.key) ?? { x: 0, y: 0 }) }]))
  const next = (prefix: string) => prefix + context.ids.next().replace(/[^a-zA-Z0-9]/g, ''),
    ids = new Map(participants.map((p) => [p.key, next('b_')]))
  const frames = Array.from(byKey.values(), ({ key, x: right, y: down, ...box }) => ({
    ...box,
    ...{ id: ids.get(key), entity: kind, parent: null, x: x + right, y: y + down, locked: false, clip: false },
    ...(kind === 'sequence' && { height: 80 + 36 * relations.length }),
  }))
  const edges = relations.map((link, order) => {
    const [from, to] = [byKey.get(link.from), byKey.get(link.to)],
      { counts, dash } = link
    const about =
      link.kind === 'message'
        ? { semantic: { kind: link.kind, order } }
        : link.kind === 'er'
          ? { semantic: { kind: link.kind, from: link.start, to: link.end } }
          : link.kind === 'association' || link.kind === 'inheritance'
            ? { semantic: { kind: link.kind } }
            : plainRelations[link.kind]
    const more = [
      ...(counts?.from === undefined ? [] : [{ text: counts.from, at: 0.12 }]),
      ...(counts?.to === undefined ? [] : [{ text: counts.to, at: 0.88 }]),
    ]
    return {
      ...{ id: next('e_'), label: link.label, ...about },
      ...(dash && { dash }),
      ...(more.length > 0 && { moreLabels: more.map((one) => ({ id: next('w_'), ...one })) }),
      from: { id: ids.get(link.from), side: sideTo(from, to, kind === 'class') },
      to: { id: ids.get(link.to), side: sideTo(to, from, kind === 'class') },
    }
  })
  const result = readAs(imported, { insert: true, frames, edges })
  return Result.isSuccess(result) ? result.success : invalid()
}
type Spot = { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined
/** The side of a box where a line to another one leaves: the way the diagram goes if there is room between them. */
function sideTo(box: Spot, other: Spot, isDown: boolean) {
  if (box === undefined || other === undefined) return 'auto'
  const down = other.y >= box.y + box.height ? 'bottom' : other.y + other.height <= box.y ? 'top' : undefined,
    across = other.x >= box.x + box.width ? 'right' : other.x + other.width <= box.x ? 'left' : undefined
  return (isDown ? (down ?? across) : (across ?? down)) ?? 'auto'
}
