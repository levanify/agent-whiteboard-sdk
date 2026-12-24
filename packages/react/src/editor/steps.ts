import { type BoardReader, deletionOf } from '@agent-whiteboard/engine'
import type { Command, WorldFrame } from './frame-properties.tsx'

interface Point {
  readonly x: number
  readonly y: number
}
interface Box extends Point {
  readonly width: number
  readonly height: number
}
export type Kind = 'box' | 'note' | 'diamond' | 'table' | 'schedule' | 'mindMap'
export const sideNames = ['left', 'right', 'top', 'bottom'] as const
export type Side = (typeof sideNames)[number]
const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const

const sizes: Readonly<Record<Kind, { readonly width: number; readonly height: number }>> = {
  box: { width: 200, height: 100 },
  note: { width: 180, height: 180 },
  diamond: { width: 200, height: 130 },
  table: { width: 360, height: 124 },
  schedule: { width: 480, height: 160 },
  mindMap: { width: 168, height: 60 },
}
const names: Readonly<Record<Kind, string>> = {
  box: 'Box',
  note: 'Note',
  diamond: 'Decision',
  table: 'Table',
  schedule: 'Schedule',
  mindMap: 'Main topic',
}
const inkColour = '#192738'
const look = { colour: inkColour, bold: false, italic: false }
const newFrameId = (): string => `b_${crypto.randomUUID().replaceAll('-', '')}`

function filling(kind: Kind, id: string): readonly Command[] {
  switch (kind) {
    case 'box':
      return [{ edit: 'styleFrame', id, preset: 'rect', fill: '#ffffff', size: 14, ...look }]
    case 'note':
      return [{ edit: 'styleFrame', id, preset: 'note', fill: '#ffe27a', size: 16, ...look }]
    case 'diamond':
      return [{ edit: 'styleFrame', id, preset: 'diamond', fill: '#e3eef7', size: 14, ...look }]
    case 'table':
      return [
        {
          edit: 'setBoardTable',
          id,
          columns: ['Name', 'Amount', 'Remark'].map((label, i) => ({ id: `c_${i + 1}`, label, width: 120 })),
          rows: [1, 2, 3].map((n) => ({ id: `r_${n}`, height: 32, cells: [null, null, null] })),
        },
      ]
    case 'schedule': {
      const day = (after: number) => new Date(Date.now() + after * 86_400_000).toISOString().slice(0, 10)
      const tasks = [
        { id: 'r_1', label: 'First task', start: day(0), end: day(2), lane: 0 },
        { id: 'r_2', label: 'Second task', start: day(3), end: day(6), lane: 1 },
      ]
      return [{ edit: 'setCalendar', id, calendar: { kind: 'standalone', tasks, links: [] } }]
    }
    case 'mindMap':
      return [{ edit: 'addBranch', id, parent: null, position: 0, label: 'First branch' }]
  }
}
/** The first free place at a point or to the right of it. */
function freePlace(box: Box, taken: readonly Box[]): Point {
  const gap = 40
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
/** A new thing with its middle at a point, or beside what is there already, as one step. */
export function adding(
  kind: Kind,
  { x, y }: Point,
  taken: readonly Box[],
): { readonly id: string; readonly edits: readonly Command[] } {
  const id = newFrameId(),
    { width, height } = sizes[kind]
  const size = { width, height },
    middle = { x: Math.round(x - width / 2), y: Math.round(y - height / 2) },
    at = { ...freePlace({ ...middle, ...size }, taken), ...size }
  return {
    id,
    edits: [{ edit: 'addFrame', id, ...at, label: names[kind], clip: kind !== 'mindMap' }, ...filling(kind, id)],
  }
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

export type Corner = 'nw' | 'ne' | 'sw' | 'se'
const least = 16
/** The box after one of its corners was dragged. Pictures keep their shape. */
export function resized(box: Box, corner: Corner, by: Point, ratio: number | undefined): Box {
  const west = corner === 'nw' || corner === 'sw',
    north = corner === 'nw' || corner === 'ne'
  const width = Math.max(least, Math.round(box.width + (west ? -by.x : by.x)))
  const height = ratio === undefined ? Math.max(least, Math.round(box.height + (north ? -by.y : by.y))) : width / ratio
  return { x: west ? box.x + box.width - width : box.x, y: north ? box.y + box.height - height : box.y, width, height }
}
export function resizing(frame: WorldFrame, box: Box): readonly Command[] {
  const { id } = frame,
    { x, y, width, height } = box
  const moves = x !== frame.x || y !== frame.y
  return [
    frame.artwork?.kind === 'picture'
      ? { edit: 'resizePicture', id, width }
      : { edit: 'resizeFrame', id, width, height },
    ...(moves ? [{ edit: 'moveFrame' as const, id, x, y }] : []),
  ]
}
export function deleting(reader: BoardReader, id: string): readonly Command[] {
  return id.startsWith('e_') ? [{ edit: 'disconnectFrames', id }] : deletionOf(reader, id)
}
