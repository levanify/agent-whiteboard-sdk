import { Result, Schema } from 'effect'
import { isUpTo } from '../kernel/define/formats.ts'
import { lastingId, lastingNumber, lastingText, listOf, record } from '../kernel/define/ids.ts'
import { problemWith } from '../kernel/define/input-problem.ts'
import { ifReads, readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { rewritten } from '../kernel/define/rewriting.ts'
import { distance } from './distance.ts'
import { semantic } from './semantic.ts'
import { objectId } from './spatial-index.ts'

export interface Point {
  readonly x: number
  readonly y: number
}
export interface Box extends Point {
  readonly width: number
  readonly height: number
}
export const dashes = ['solid', 'dashed', 'dotted', 'dashDot'] as const
export const lines = ['straight', 'elbow', 'curved'] as const
export const heads = [
  'none',
  'arrow',
  'triangle',
  'triangleOpen',
  'circle',
  'circleOpen',
  'diamond',
  'diamondOpen',
  'bar',
  'bars',
  'cross',
  // How many of one thing go with one of the other, as entity diagrams draw it. Diagram links use the same names.
  'one',
  'many',
  'zeroOrOne',
  'oneOrMany',
  'zeroOrMany',
] as const
/** How fast something moves along a line, from its start to its end. */
export const flows = ['slow', 'medium', 'fast'] as const
const mostBends = 100,
  mostLabels = 50,
  widest = 32,
  largestLabel = 200
const hex = /^#[0-9a-fA-F]{6}$/

export const edgeId = lastingId('Edge', 'e_')
const side = Schema.Literals(['auto', 'left', 'right', 'top', 'bottom'])
const point = record({ x: distance, y: distance })
/** A side of a frame, or a point on the board. */
const end = Schema.Union([record({ id: objectId, side }), point])
export const edgeLabel = lastingText('EdgeLabel', 32767)
const colour = lastingText('Colour', 7, hex)
const along = lastingNumber('Along').check(Schema.makeFilter((n) => n >= 0 && n <= 1))
export const labelId = lastingId('LabelId', 'w_')
const lineLabel = record({ text: edgeLabel.check(Schema.makeFilter((text) => text.trim() !== '')), at: along })
/** The labels after the first one, by their IDs, so that the same labels are always saved the same way. */
const moreLabels = rewritten(listOf(record({ id: labelId, ...lineLabel.fields })), (list) =>
  list.toSorted((a, b) => (a.id < b.id ? -1 : 1)),
).check(
  Schema.makeFilter((list) => list.length > 0 && list.length <= mostLabels, {
    message: `Give a line at most ${mostLabels} more labels`,
  }),
  Schema.makeFilter((list) => new Set(list.map(({ id }) => id)).size === list.length, {
    message: 'Give each label its own ID',
  }),
)
const within = (most: number) => lastingNumber('LineSize').check(Schema.makeFilter((n) => n > 0 && n <= most))
const seeThrough = lastingNumber('LineOpacity').check(Schema.makeFilter((n) => n >= 0 && n <= 1))
const ground = Schema.Union([Schema.Literal('none'), colour])
/** Everything but the ID and the meaning. What is not there has its usual look. */
const fields = {
  from: end,
  to: end,
  label: edgeLabel,
  /** The bends, from the middle between the two ends, so that they come along when both frames move. */
  via: listOf(point).check(Schema.makeFilter((list) => list.length > 0 && list.length <= mostBends)),
  labelAt: along,
  colour,
  width: within(widest),
  dash: Schema.Literals(dashes),
  line: Schema.Literals(lines),
  fromHead: Schema.Literals(heads),
  toHead: Schema.Literals(heads),
  labelSize: within(largestLabel),
  labelColour: colour,
  labelFill: ground,
  opacity: seeThrough,
  flow: Schema.Literals(flows),
}
export const connector = record({
  id: edgeId,
  from: end,
  to: end,
  label: edgeLabel,
  semantic: Schema.optional(semantic),
  via: Schema.optional(fields.via),
  labelAt: Schema.optional(fields.labelAt),
  colour: Schema.optional(colour),
  width: Schema.optional(fields.width),
  dash: Schema.optional(fields.dash),
  line: Schema.optional(fields.line),
  fromHead: Schema.optional(fields.fromHead),
  toHead: Schema.optional(fields.toHead),
  labelSize: Schema.optional(fields.labelSize),
  labelColour: Schema.optional(colour),
  labelFill: Schema.optional(ground),
  opacity: Schema.optional(seeThrough),
  moreLabels: Schema.optional(moreLabels),
  flow: Schema.optional(fields.flow),
}).check(
  Schema.makeFilter(
    (edge) => edge.semantic === undefined || (edge.fromHead === undefined && edge.toHead === undefined),
    { message: 'The ends of a diagram link show what it means. Leave fromHead and toHead out' },
  ),
  Schema.makeFilter((edge) => edge.semantic?.kind !== 'message' || edge.via === undefined, {
    message: 'A message goes straight across. Leave its bends out',
  }),
)
export type Connector = typeof connector.Type
export type End = Connector['from']

/** Some properties of a connector. Null stands for the usual look. */
export const patch = record({
  from: Schema.optional(end),
  to: Schema.optional(end),
  label: Schema.optional(edgeLabel),
  via: Schema.optional(Schema.NullOr(fields.via)),
  labelAt: Schema.optional(Schema.NullOr(fields.labelAt)),
  colour: Schema.optional(Schema.NullOr(colour)),
  width: Schema.optional(Schema.NullOr(fields.width)),
  dash: Schema.optional(Schema.NullOr(fields.dash)),
  line: Schema.optional(Schema.NullOr(fields.line)),
  fromHead: Schema.optional(Schema.NullOr(fields.fromHead)),
  toHead: Schema.optional(Schema.NullOr(fields.toHead)),
  labelSize: Schema.optional(Schema.NullOr(fields.labelSize)),
  labelColour: Schema.optional(Schema.NullOr(colour)),
  /** Only the labels that change. Null stands for a label that is not there. */
  moreLabels: Schema.optional(
    listOf(record({ id: labelId, is: Schema.NullOr(lineLabel) })).check(Schema.makeFilter((list) => list.length > 0)),
  ),
  flow: Schema.optional(Schema.NullOr(fields.flow)),
  labelFill: Schema.optional(Schema.NullOr(ground)),
  opacity: Schema.optional(Schema.NullOr(seeThrough)),
})
export type Patch = typeof patch.Type

const place = record({ x: Schema.Finite, y: Schema.Finite })
export const endInput = Schema.Union([record({ id: Schema.String, side: Schema.optional(side) }), place]).annotate({
  description: 'A side of a frame, where auto picks the best one as frames move, or a point on the board',
})
export const bendsInput = listOf(place).annotate({
  description: 'Points on the board that the line passes through, in order. Empty lets it find its own way',
})
export const connectorIds = Schema.Array(Schema.String)
  .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
  .annotate({ readOnly: true })
const colourInput = Schema.String.check(Schema.isPattern(hex, { message: 'Use a colour such as #1f5eff' }))
const sizeInput = (most: number) =>
  Schema.optional(Schema.NullOr(Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(most))))
const headInput = Schema.optional(Schema.NullOr(Schema.Literals(heads))),
  headsSay =
    'Open heads are hollow, bars is two bars. one, many, zeroOrOne, oneOrMany and zeroOrMany are the crow’s feet of entity diagrams: each says how many of the thing at its own end there are'
export const lookInput = {
  colour: Schema.optional(Schema.NullOr(colourInput)),
  width: sizeInput(widest).annotate({ description: 'Of the line, in board units. Usually 2' }),
  dash: Schema.optional(Schema.NullOr(Schema.Literals(dashes))),
  opacity: Schema.optional(
    Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))).annotate({
      description: 'Of the line and its heads, from 0 to 1. Usually 1',
    }),
  ),
  line: Schema.optional(
    Schema.NullOr(Schema.Literals(lines)).annotate({ description: 'Usually elbow, which goes round frames' }),
  ),
  fromHead: headInput.annotate({ description: `What the line starts with. Usually none. ${headsSay}` }),
  toHead: headInput.annotate({ description: `What the line ends with. Usually triangle. ${headsSay}` }),
  labelSize: sizeInput(largestLabel),
  labelColour: Schema.optional(Schema.NullOr(colourInput)),
  labelFill: Schema.optional(
    Schema.NullOr(Schema.Union([Schema.Literal('none'), colourInput])).annotate({
      description: 'Behind its labels: a colour, or none. Usually the colour of the board, close around the letters',
    }),
  ),
  flow: Schema.optional(
    Schema.NullOr(Schema.Literals(flows)).annotate({
      description: 'Dots that move along the line, from its start to its end. In pictures and files they stand still',
    }),
  ),
}
export const alongInput = Schema.optional(
  Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))).annotate({
    description: 'Where along the line the label is, from 0 at its start to 1 at its end',
  }),
)
export const moreLabelsInput = Schema.Array(
  record({
    text: Schema.String.check(Schema.isMinCodePoints(1), isUpTo(32767)),
    at: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  }),
)
  .check(Schema.isMaxLength(mostLabels))
  .annotate({ readOnly: true })
  .annotate({ description: 'Labels after the first one, each with its place along the line, from 0 to 1' })
const looks = record(lookInput)
export type Look = typeof looks.Type
export interface LabelChange {
  readonly id: string
  readonly is: { readonly text: string; readonly at: number } | null
}
export interface Revision extends Look {
  readonly from?: typeof endInput.Type | undefined
  readonly to?: typeof endInput.Type | undefined
  readonly label?: string | undefined
  readonly labelAt?: number | null | undefined
  readonly bends?: readonly Point[] | undefined
  /** Labels after the first one that change. Null takes one away. */
  readonly moreLabels?: readonly LabelChange[] | undefined
}

type FrameId = typeof objectId.Type
export const frameOf = (place: End): FrameId | undefined => ('id' in place ? place.id : undefined)
/** The frames a connector is attached to: none, one or two. */
export const framesOf = ({ from, to }: Pick<Connector, 'from' | 'to'>) =>
  [frameOf(from), frameOf(to)].filter((id) => id !== undefined)

/** What its labels say, the first one first. */
export const wordsOnLine = ({ label, moreLabels = [] }: Pick<Connector, 'label' | 'moreLabels'>): readonly string[] =>
  [label, ...moreLabels.toSorted((a, b) => a.at - b.at).map(({ text }) => text)].filter((text) => text.trim() !== '')

export type BoxOf = (id: string) => Box | undefined
export const boxAt = (place: End, boxOf: BoxOf): Box | undefined =>
  'id' in place ? boxOf(place.id) : { x: place.x, y: place.y, width: 0, height: 0 }
/** Bends are kept from here: the middle between the two ends. */
export const bendsFrom = (from: Box, to: Box): Point => ({
  x: (from.x + from.width / 2 + to.x + to.width / 2) / 2,
  y: (from.y + from.height / 2 + to.y + to.height / 2) / 2,
})

/** The middle of the widest part of the line that has no label. */
export function placeForLabel({ label, labelAt, moreLabels = [] }: Connector): number {
  const taken = [0, ...(label.trim() === '' ? [] : [labelAt ?? 0.5]), ...moreLabels.map(({ at }) => at), 1].toSorted(
    (a, b) => a - b,
  )
  const gaps = taken.slice(1).map((end, i) => ({ start: taken[i] ?? 0, end })),
    { start, end } = gaps.reduce((best, gap) => (gap.end - gap.start > best.end - best.start ? gap : best))
  return Math.round((start + end) * 500) / 1000
}
function relabelled({ moreLabels = [] }: Connector, changes: readonly LabelChange[] = []) {
  const labels = new Map<string, unknown>(moreLabels.map((label) => [label.id, label]))
  for (const { id, is } of changes)
    if (is === null) labels.delete(id)
    else labels.set(id, { id, ...is })
  return labels.size === 0 ? null : [...labels.values()]
}
export function patched(
  edge: Connector,
  change: { readonly [Name in Exclude<keyof Patch, 'moreLabels'>]?: unknown } & Pick<Revision, 'moreLabels'>,
): Connector | Refusal<'invalid'> {
  const { moreLabels, ...rest } = change,
    said = Object.entries(rest).filter(([, value]) => value !== undefined),
    all = { ...edge, ...Object.fromEntries(said), moreLabels: relabelled(edge, moreLabels) }
  const next = readAs(
    connector,
    Object.fromEntries(
      Object.entries(all).filter(([name, value]) => value !== null && !(name === 'opacity' && value === 1)),
    ),
  )
  return Result.isSuccess(next) ? next.success : refuse('invalid', problemWith(next.failure))
}
/** Runs the other way. What it says where stays in its place on the board. */
export function turned(edge: Connector): Connector | Refusal<'invalid'> {
  const across = (at: number) => Math.round((1 - at) * 1e9) / 1e9
  return patched(edge, {
    from: edge.to,
    to: edge.from,
    via: edge.via?.toReversed(),
    labelAt: edge.labelAt === undefined ? undefined : across(edge.labelAt),
    moreLabels: edge.moreLabels?.map(({ id, text, at }) => ({ id, is: { text, at: across(at) } })),
  })
}
/**
 * A connector on other frames, with its loose ends moved. Its bends come along, as they are kept from its ends.
 * Nothing when it is attached to a frame that has no new ID, or when the ends would be off the board.
 */
export function relocated(
  edge: Connector,
  idOf: (id: FrameId) => FrameId | undefined,
  by: Point,
): Connector | undefined {
  const at = (place: End) =>
    'id' in place ? { ...place, id: idOf(place.id) } : { x: place.x + by.x, y: place.y + by.y }
  return ifReads(connector, { ...edge, from: at(edge.from), to: at(edge.to) })
}
/** A connector after a change said in points on the board. Its bends stay where they are when an end moves. */
const bothEnds = Schema.Struct({ from: end, to: end })
export function revised(
  edge: Connector,
  { from, to, bends, ...rest }: Revision,
  boxOf: BoxOf,
): Connector | Refusal<'invalid' | 'deleted'> {
  if (from === undefined && to === undefined && bends === undefined) return patched(edge, rest)
  const ends = readAs(bothEnds, {
    from: sided(from) ?? edge.from,
    to: sided(to) ?? edge.to,
  })
  if (Result.isFailure(ends)) return refuse('invalid', 'Supply valid endpoint IDs')
  const base = ({ from, to }: Pick<Connector, 'from' | 'to'>) => {
    const start = boxAt(from, boxOf),
      finish = boxAt(to, boxOf)
    return start === undefined || finish === undefined ? undefined : bendsFrom(start, finish)
  }
  const old = base(edge),
    now = base(ends.success)
  if (old === undefined || now === undefined) return refuse('deleted', 'Choose existing frames to connect')
  const passed = bends ?? edge.via?.map(({ x, y }) => ({ x: x + old.x, y: y + old.y })) ?? []
  return patched(edge, {
    ...rest,
    ...ends.success,
    via: passed.length === 0 ? null : passed.map(({ x, y }) => ({ x: x - now.x, y: y - now.y })),
  })
}
const sided = (place: Revision['from']) =>
  place !== undefined && 'id' in place ? { id: place.id, side: place.side ?? 'auto' } : place

export function connected(
  { id, from, to, label = '', ...rest }: Revision & { readonly id: string },
  boxOf: BoxOf,
): Connector | Refusal<'invalid' | 'deleted'> {
  const plain = readAs(connector, { id, from: sided(from), to: sided(to), label })
  return Result.isSuccess(plain) ? revised(plain.success, rest, boxOf) : refuse('invalid', 'Supply valid endpoint IDs')
}
