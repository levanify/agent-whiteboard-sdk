import { extentOf, firstStyle, type Preset, type ShapeKind, shapeKinds, type Theme } from '@agent-whiteboard/engine'
import type { Box, Point } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

export type Kind =
  'box' | 'table' | 'schedule' | 'mindMap' | 'taskCard' | 'kanban' | 'swimlanes' | 'swimlanesDown' | 'chart' | Preset
/** What asks for more before it is added. */
export type Form = 'diagram' | 'link' | 'notes' | 'formula'
export const sideNames = ['left', 'right', 'top', 'bottom'] as const
export type Side = (typeof sideNames)[number]
const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const

const sizes: Readonly<Partial<Record<Kind, { readonly width: number; readonly height: number }>>> = {
  box: { width: 200, height: 100 },
  note: { width: 180, height: 180 },
  diamond: { width: 200, height: 130 },
  text: { width: 200, height: 40 },
  section: { width: 640, height: 420 },
  code: { width: 360, height: 200 },
  table: { width: 360, height: 124 },
  schedule: { width: 480, height: 160 },
  mindMap: { width: 168, height: 60 },
  taskCard: { width: 240, height: 42 },
  kanban: { width: 848, height: 384 },
  swimlanes: { width: 960, height: 480 },
  swimlanesDown: { width: 780, height: 560 },
  // With the table beside it.
  chart: { width: 920, height: 300 },
}
const names = {
  box: 'Box',
  table: 'Table',
  schedule: 'Schedule',
  mindMap: 'Main topic',
  taskCard: 'Card',
  kanban: 'Kanban',
  swimlanes: 'Swimlanes',
  swimlanesDown: 'Swimlanes',
  chart: 'Chart',
}
export const isPreset = (kind: string): kind is Preset => Object.hasOwn(shapeKinds, kind)
export const isKind = (tool: string): tool is Kind => isPreset(tool) || Object.hasOwn(names, tool)
export const nameOf = (kind: Kind): string => (isPreset(kind) ? shapeKinds[kind].says : names[kind])
export function usualSize(kind: Kind): Pick<Box, 'width' | 'height'> {
  const shape: ShapeKind | undefined = isPreset(kind) ? shapeKinds[kind] : undefined
  if (shape?.isSquare) return { width: 130, height: 130 }
  return sizes[kind] ?? (shape?.isTall ? { width: 50, height: 160 } : { width: 160, height: 110 })
}
/** The smallest that somebody can draw. With less room nobody could read what is in it. */
const leastSizes: Readonly<Partial<Record<Kind, Pick<Box, 'width' | 'height'>>>> = {
  table: { width: 150, height: 100 },
  schedule: { width: 240, height: 120 },
  mindMap: { width: 80, height: 40 },
  swimlanes: { width: 360, height: 240 },
  swimlanesDown: { width: 360, height: 240 },
  chart: { width: 460, height: 180 },
}
export const leastSize = (kind: Kind): Pick<Box, 'width' | 'height'> => leastSizes[kind] ?? { width: 16, height: 16 }
export const newFrameId = (): string => `b_${crypto.randomUUID().replaceAll('-', '')}`

function making(kind: Kind, id: string, box: Box, theme: Theme | undefined): readonly Command[] {
  const at = { x: box.x, y: box.y },
    usual = usualSize(kind),
    clip = kind !== 'mindMap' && kind !== 'section',
    // What is only its words starts without any, for whoever adds it to write them.
    label = kind !== 'section' && (kind === 'box' || isPreset(kind)) ? '' : nameOf(kind),
    frame: Command = { edit: 'addFrame', id, ...box, label, clip }
  switch (kind) {
    case 'taskCard':
      return [
        { edit: 'addCard', id, title: 'New card', ...at },
        ...(box.width === usual.width && box.height === usual.height
          ? []
          : [{ edit: 'resizeFrame' as const, id, width: box.width, height: box.height }]),
      ]
    case 'kanban':
      return [{ edit: 'addKanban', id, title: 'Kanban', ...at }]
    case 'swimlanes':
    case 'swimlanesDown': {
      const direction = kind === 'swimlanes' ? 'across' : 'down'
      const lanes = [1, 2, 3].map((n) => ({ id: newFrameId(), title: `Lane ${n}` })),
        isUsual = box.width === usual.width && box.height === usual.height,
        [long, wide] = direction === 'across' ? [box.width, box.height] : [box.height, box.width],
        side = direction === 'across' ? 'height' : 'width'
      return [
        { edit: 'addSwimlanes', id, title: 'Swimlanes', direction, lanes, ...at, ...(isUsual ? {} : { length: long }) },
        ...(isUsual
          ? []
          : lanes.map((lane): Command => ({ edit: 'sizeLane', id: lane.id, [side]: wide / lanes.length }))),
      ]
    }
    case 'chart': {
      const table = newFrameId(),
        across = box.width / usual.width,
        down = box.height / usual.height
      return [
        { edit: 'addFrame', id: table, label: 'Numbers', ...at, width: 360 * across, height: 156 * down, clip: true },
        {
          edit: 'setBoardTable',
          id: table,
          columns: ['Month', 'Plan', 'Actual'].map((label, i) => ({ id: `c_${i + 1}`, label, width: 120 * across })),
          rows: [
            ['Jan', 40, 32],
            ['Feb', 48, 51],
            ['Mar', 60, 57],
            ['Apr', 72, 80],
          ].map((cells, i) => ({ id: `r_${i + 1}`, height: 32 * down, cells })),
        },
        { edit: 'addChart', id, table, kind: 'column', title: 'Plan and actual', x: at.x + 400 * across, y: at.y },
        ...(across === 1 && down === 1
          ? []
          : [{ edit: 'resizeFrame' as const, id, width: 520 * across, height: box.height }]),
      ]
    }
    case 'box':
      return [frame, { edit: 'styleFrame', id, ...firstStyle('rect', theme) }]
    case 'table':
      return [
        frame,
        {
          edit: 'setBoardTable',
          id,
          columns: ['Name', 'Amount', 'Remark'].map((label, i) => ({ id: `c_${i + 1}`, label, width: box.width / 3 })),
          // Its head is 28 high.
          rows: [1, 2, 3].map((n) => ({ id: `r_${n}`, height: (box.height - 28) / 3, cells: [null, null, null] })),
        },
      ]
    case 'schedule': {
      const day = (after: number) => new Date(Date.now() + after * 86_400_000).toISOString().slice(0, 10)
      const tasks = [
        { id: 'r_1', label: 'First task', start: day(0), end: day(2), lane: 0 },
        { id: 'r_2', label: 'Second task', start: day(3), end: day(6), lane: 1 },
      ]
      return [frame, { edit: 'setCalendar', id, calendar: { kind: 'standalone', tasks, links: [] } }]
    }
    case 'mindMap':
      return [frame, { edit: 'addBranch', id, parent: null, position: 0, label: 'First branch' }]
    default:
      return [frame, { edit: 'styleFrame', id, ...firstStyle(kind, theme) }]
  }
}
/** Something new that fills a box, as edits for the open board. */
export function made(kind: Kind, box: Box, theme?: Theme): { readonly id: string; readonly edits: readonly Command[] } {
  const id = newFrameId()
  return { id, edits: making(kind, id, box, theme) }
}
/** The first free place at a point or to the right of it. The branches of a mind map take room too. */
export function freePlace(box: Box, things: readonly Parameters<typeof extentOf>[0][]): Point {
  const gap = 40,
    taken = things.map(extentOf)
  let x = box.x
  for (;;) {
    const inWay = taken.find(
      (other) =>
        x < other.x + other.width + gap &&
        x + box.width + gap > other.x &&
        box.y < other.y + other.height + gap &&
        box.y + box.height + gap > other.y,
    )
    if (inWay === undefined) return { x, y: box.y }
    x = Math.ceil(inWay.x + inWay.width + gap)
  }
}
/** A box for a new thing with its middle at a point, or beside what is there already. */
export function roomFor(kind: Kind, { x, y }: Point, taken: Parameters<typeof freePlace>[1]): Box {
  const size = usualSize(kind),
    { width, height } = size,
    middle = { x: Math.round(x - width / 2), y: Math.round(y - height / 2) },
    // The first branch of a mind map stands beside it.
    reach = kind === 'mindMap' ? width + 240 : width
  return { ...freePlace({ ...middle, width: reach, height }, taken), ...size }
}
/** The new thing itself, as one step. */
export function adding(kind: Kind, at: Point, taken: Parameters<typeof freePlace>[1], theme?: Theme) {
  const box = roomFor(kind, at, taken)
  return { box, ...made(kind, box, theme) }
}

/** The side of a box that faces a point. */
export function facing(box: Box, point: Point): Side {
  const across = (point.x - box.x - box.width / 2) / box.width,
    down = (point.y - box.y - box.height / 2) / box.height
  if (Math.abs(across) > Math.abs(down)) return across > 0 ? 'right' : 'left'
  return down > 0 ? 'bottom' : 'top'
}
/** An arrow from a frame to another one, or to a new frame like it beside it. */
export function connecting(from: WorldFrame, side: Side, to: WorldFrame | undefined, at: Point) {
  if (to !== undefined)
    return {
      id: from.id as string,
      edits: [
        {
          edit: 'connectFrames',
          label: '',
          from: { id: from.id, side },
          to: { id: to.id, side: facing(to, { x: from.x + from.width / 2, y: from.y + from.height / 2 }) },
        },
      ] satisfies readonly Command[],
    }
  const id = newFrameId(),
    { width, height, style } = from
  const edits: readonly Command[] = [
    {
      edit: 'addFrame',
      id,
      x: Math.round(at.x - width / 2),
      y: Math.round(at.y - height / 2),
      width,
      height,
      label: '',
      clip: true,
    },
    ...(style === undefined ? [] : [{ edit: 'styleFrame' as const, id, ...style }]),
    { edit: 'connectFrames', label: '', from: { id: from.id, side }, to: { id, side: opposite[side] } },
  ]
  return { id, edits }
}
export function beside(frame: Box, side: Side): Point {
  const gap = 80,
    middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
  if (side === 'left' || side === 'right')
    return { ...middle, x: middle.x + (side === 'left' ? -1 : 1) * (frame.width + gap) }
  return { ...middle, y: middle.y + (side === 'top' ? -1 : 1) * (frame.height + gap) }
}
