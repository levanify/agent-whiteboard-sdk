import { z } from 'zod'
import { lastingId, lastingNumber, lastingText, listOf, record } from '../kernel/define/ids.ts'
import { problemWith } from '../kernel/define/input-problem.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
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
const side = z.enum(['auto', 'left', 'right', 'top', 'bottom'])
const point = record({ x: distance, y: distance })
/** A side of a frame, or a point on the board. */
const end = z.union([record({ id: objectId, side }), point])
export const edgeLabel = lastingText('EdgeLabel', 32767)
const colour = lastingText('Colour', 7, hex)
const along = lastingNumber('Along').refine((n) => n >= 0 && n <= 1)
export const labelId = lastingId('LabelId', 'w_')
const lineLabel = record({ text: edgeLabel.refine((text) => text.trim() !== ''), at: along })
/** The labels after the first one, by their IDs, so that the same labels are always saved the same way. */
const moreLabels = listOf(record({ id: labelId, ...lineLabel.unwrap().shape }))
  .overwrite((list) => list.toSorted((a, b) => (a.id < b.id ? -1 : 1)))
  .refine((list) => list.length > 0 && list.length <= mostLabels, `Give a line at most ${mostLabels} more labels`)
  .refine((list) => new Set(list.map(({ id }) => id)).size === list.length, 'Give each label its own ID')
const within = (most: number) => lastingNumber('LineSize').refine((n) => n > 0 && n <= most)
const seeThrough = lastingNumber('LineOpacity').refine((n) => n >= 0 && n <= 1)
const ground = z.union([z.literal('none'), colour])
/** Everything but the ID and the meaning. What is not there has its usual look. */
const fields = {
  from: end,
  to: end,
  label: edgeLabel,
  /** The bends, from the middle between the two ends, so that they come along when both frames move. */
  via: listOf(point).refine((list) => list.length > 0 && list.length <= mostBends),
  labelAt: along,
  colour,
  width: within(widest),
  dash: z.enum(dashes),
  line: z.enum(lines),
  fromHead: z.enum(heads),
  toHead: z.enum(heads),
  labelSize: within(largestLabel),
  labelColour: colour,
  labelFill: ground,
  opacity: seeThrough,
  flow: z.enum(flows),
}
export const connector = record({
  id: edgeId,
  from: end,
  to: end,
  label: edgeLabel,
  semantic: semantic.optional(),
  via: fields.via.optional(),
  labelAt: fields.labelAt.optional(),
  colour: colour.optional(),
  width: fields.width.optional(),
  dash: fields.dash.optional(),
  line: fields.line.optional(),
  fromHead: fields.fromHead.optional(),
  toHead: fields.toHead.optional(),
  labelSize: fields.labelSize.optional(),
  labelColour: colour.optional(),
  labelFill: ground.optional(),
  opacity: seeThrough.optional(),
  moreLabels: moreLabels.optional(),
  flow: fields.flow.optional(),
})
  .refine(
    (edge) => edge.semantic === undefined || (edge.fromHead === undefined && edge.toHead === undefined),
    'The ends of a diagram link show what it means. Leave fromHead and toHead out',
  )
  .refine(
    (edge) => edge.semantic?.kind !== 'message' || edge.via === undefined,
    'A message goes straight across. Leave its bends out',
  )
export type Connector = z.output<typeof connector>
export type End = Connector['from']

/** Some properties of a connector. Null stands for the usual look. */
export const patch = record({
  from: end.optional(),
  to: end.optional(),
  label: edgeLabel.optional(),
  via: fields.via.nullable().optional(),
  labelAt: fields.labelAt.nullable().optional(),
  colour: colour.nullable().optional(),
  width: fields.width.nullable().optional(),
  dash: fields.dash.nullable().optional(),
  line: fields.line.nullable().optional(),
  fromHead: fields.fromHead.nullable().optional(),
  toHead: fields.toHead.nullable().optional(),
  labelSize: fields.labelSize.nullable().optional(),
  labelColour: colour.nullable().optional(),
  /** Only the labels that change. Null stands for a label that is not there. */
  moreLabels: listOf(record({ id: labelId, is: lineLabel.nullable() }))
    .refine((list) => list.length > 0)
    .optional(),
  flow: fields.flow.nullable().optional(),
  labelFill: ground.nullable().optional(),
  opacity: seeThrough.nullable().optional(),
})
export type Patch = z.output<typeof patch>

const place = record({ x: z.number(), y: z.number() })
export const endInput = z
  .union([record({ id: z.string(), side: side.optional() }), place])
  .describe('A side of a frame, where auto picks the best one as frames move, or a point on the board')
export const bendsInput = listOf(place).describe(
  'Points on the board that the line passes through, in order. Empty lets it find its own way',
)
export const connectorIds = z.array(z.string()).min(1).max(1000).readonly()
const colourInput = z.string().regex(hex, 'Use a colour such as #1f5eff')
const sizeInput = (most: number) => z.number().positive().max(most).nullable().optional()
const headInput = z.enum(heads).nullable().optional(),
  headsSay =
    'Open heads are hollow, bars is two bars. one, many, zeroOrOne, oneOrMany and zeroOrMany are the crow’s feet of entity diagrams: each says how many of the thing at its own end there are'
export const lookInput = {
  colour: colourInput.nullable().optional(),
  width: sizeInput(widest).describe('Of the line, in board units. Usually 2'),
  dash: z.enum(dashes).nullable().optional(),
  opacity: z.number().min(0).max(1).nullable().optional().describe('Of the line and its heads, from 0 to 1. Usually 1'),
  line: z.enum(lines).nullable().optional().describe('Usually elbow, which goes round frames'),
  fromHead: headInput.describe(`What the line starts with. Usually none. ${headsSay}`),
  toHead: headInput.describe(`What the line ends with. Usually triangle. ${headsSay}`),
  labelSize: sizeInput(largestLabel),
  labelColour: colourInput.nullable().optional(),
  labelFill: z
    .union([z.literal('none'), colourInput])
    .nullable()
    .optional()
    .describe('Behind its labels: a colour, or none. Usually the colour of the board, close around the letters'),
  flow: z
    .enum(flows)
    .nullable()
    .optional()
    .describe('Dots that move along the line, from its start to its end. In pictures and files they stand still'),
}
export const alongInput = z
  .number()
  .min(0)
  .max(1)
  .nullable()
  .optional()
  .describe('Where along the line the label is, from 0 at its start to 1 at its end')
export const moreLabelsInput = z
  .array(record({ text: z.string().min(1).max(32767), at: z.number().min(0).max(1) }))
  .max(mostLabels)
  .readonly()
  .describe('Labels after the first one, each with its place along the line, from 0 to 1')
const looks = record(lookInput)
export type Look = z.output<typeof looks>
export interface LabelChange {
  readonly id: string
  readonly is: { readonly text: string; readonly at: number } | null
}
export interface Revision extends Look {
  readonly from?: z.output<typeof endInput> | undefined
  readonly to?: z.output<typeof endInput> | undefined
  readonly label?: string | undefined
  readonly labelAt?: number | null | undefined
  readonly bends?: readonly Point[] | undefined
  /** Labels after the first one that change. Null takes one away. */
  readonly moreLabels?: readonly LabelChange[] | undefined
}

type FrameId = z.output<typeof objectId>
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
  const next = connector.safeParse(
    Object.fromEntries(
      Object.entries(all).filter(([name, value]) => value !== null && !(name === 'opacity' && value === 1)),
    ),
  )
  return next.success ? next.data : refuse('invalid', problemWith(next.error))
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
  return connector.safeParse({ ...edge, from: at(edge.from), to: at(edge.to) }).data
}
/** A connector after a change said in points on the board. Its bends stay where they are when an end moves. */
export function revised(
  edge: Connector,
  { from, to, bends, ...rest }: Revision,
  boxOf: BoxOf,
): Connector | Refusal<'invalid' | 'deleted'> {
  if (from === undefined && to === undefined && bends === undefined) return patched(edge, rest)
  const ends = z.object({ from: end, to: end }).safeParse({ from: sided(from) ?? edge.from, to: sided(to) ?? edge.to })
  if (!ends.success) return refuse('invalid', 'Supply valid endpoint IDs')
  const base = ({ from, to }: Pick<Connector, 'from' | 'to'>) => {
    const start = boxAt(from, boxOf),
      finish = boxAt(to, boxOf)
    return start === undefined || finish === undefined ? undefined : bendsFrom(start, finish)
  }
  const old = base(edge),
    now = base(ends.data)
  if (old === undefined || now === undefined) return refuse('deleted', 'Choose existing frames to connect')
  const passed = bends ?? edge.via?.map(({ x, y }) => ({ x: x + old.x, y: y + old.y })) ?? []
  return patched(edge, {
    ...rest,
    ...ends.data,
    via: passed.length === 0 ? null : passed.map(({ x, y }) => ({ x: x - now.x, y: y - now.y })),
  })
}
const sided = (place: Revision['from']) =>
  place !== undefined && 'id' in place ? { id: place.id, side: place.side ?? 'auto' } : place

export function connected(
  { id, from, to, label = '', ...rest }: Revision & { readonly id: string },
  boxOf: BoxOf,
): Connector | Refusal<'invalid' | 'deleted'> {
  const plain = connector.safeParse({ id, from: sided(from), to: sided(to), label })
  return plain.success ? revised(plain.data, rest, boxOf) : refuse('invalid', 'Supply valid endpoint IDs')
}
