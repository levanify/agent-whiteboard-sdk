import { fromBase64 } from '../drawing/charts/base64.ts'
import { board, isRefusal, OpenArtifact } from '../index.ts'
import type { Recorded, StoredEdit } from '../kernel/changes/change.ts'
import type { Context, RawEdit } from '../kernel/define/edit.ts'
import type { Touch } from '../kernel/define/place.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { fillings } from '../model/restyle.ts'
import { boardWith, dot, type Kind } from './kinds.ts'

const settle = { now: '2026-07-02T00:00:00Z', fresh: 'no' } as const,
  picture = fromBase64(dot.data)
/** What a person has when they make a change. Their name is in the IDs that they make. */
export function person(name: 'Ann' | 'Bob'): Context {
  let made = 0
  return {
    ids: { next: () => `${name}${++made}` },
    ...{ author: name === 'Ann' ? 'u_1' : 'u_2', authorName: name, isOwner: true, now: settle.now },
    members: [{ id: 'u_1', name: 'Ann' }],
    upload: (upload) => (upload === 'asset' ? picture : undefined),
  }
}

export const opened = (saved: Uint8Array) => new OpenArtifact(board, saved)
export type Open = ReturnType<typeof opened>
export type Done = Pick<Recorded, 'edits' | 'undo' | 'touched' | 'results' | 'resultsBefore'>
export const saved = (kind: Kind): Uint8Array => new TextEncoder().encode(JSON.stringify(boardWith(kind)))

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, part]) => [key, sorted(part)]),
  )
}
interface Saved {
  readonly frames: readonly {
    readonly id: string
    readonly parent: string | null
    readonly kanban?: string
    readonly lane?: string
    readonly card?: unknown
  }[]
}
const read = (file: Open): Saved => JSON.parse(new TextDecoder().decode(file.save()))
/** All that a board says, whatever the order of its parts. */
export const said = (file: Open): string => JSON.stringify(sorted(read(file)))
/** The same without the places in a kanban or among swimlanes, which finds those itself for what is in it now. */
export function saidWithoutRoom(file: Open): string {
  const all = read(file),
    withLanes = new Set(all.frames.flatMap(({ lane, parent }) => (lane === undefined ? [] : parent)))
  const frames = all.frames.map((frame) => {
    const { x: _x, y: _y, width: _width, height: _height, ...rest } = frame as Record<string, unknown>
    const isPlaced = [frame.kanban, frame.card, frame.lane].some((one) => one !== undefined) || withLanes.has(frame.id)
    return isPlaced ? rest : frame
  })
  return JSON.stringify(sorted({ ...all, frames }))
}

/** As a server or another browser gets it. */
export const sent = <T>(change: T): T => JSON.parse(JSON.stringify(change))
export type Told = Refusal | Done
const told = (result: ReturnType<Open['request']>): Told => ('refusal' in result ? result.refusal : sent(result))
export const ask = (file: Open, edits: readonly RawEdit[], who = person('Ann')): Told =>
  told(file.request(edits, who, settle))
/** What the server does with a change of somebody who may not have seen the last ones of the others. */
export const accept = (file: Open, edits: readonly StoredEdit[], theirs: readonly Touch[] = []): Told =>
  told(file.accept(edits, settle, unlessChanged(file, theirs)))
export const takeBack = (file: Open, { undo }: Done, theirs: readonly Touch[] = []): Told =>
  told(file.accept(undo, settle, unlessChanged(file, theirs), 'undo'))
const unlessChanged = (file: Open, theirs: readonly Touch[]) => ({
  allow: (mine: readonly Touch[]) =>
    file.clashes(mine, theirs) ? refuse('changed_since', 'Bob changed this in the meantime') : undefined,
})

const words = (value: unknown): readonly string[] =>
  typeof value === 'string'
    ? [value]
    : typeof value === 'object' && value !== null
      ? Object.values(value).flatMap(words)
      : []
/**
 * What is wrong with a refusal, if something is: its reason is not true of the board, or it does not say what to do.
 * An example names things that a board has, so when one of them is said to be gone, it has to be.
 */
export function falseReason({ refused, message }: Refusal, edits: readonly RawEdit[], now: string, isExample = true) {
  const names = words(edits).flatMap((word) => word.match(/^[bcemnr]_[A-Za-z0-9]+/) ?? []),
    // Rows and tasks are both r_1, so such an ID can be there and still be the wrong one.
    isClear = isExample && names.length > 0 && !names.some((name) => name.startsWith('r_'))
  if (refused === 'locked' && !now.includes('"locked":true')) return 'Nothing is locked'
  if (refused === 'deleted' && isClear && names.every((name) => now.includes(`"id":"${name}"`)))
    return 'All that it names is there'
  if (/undefined|null|NaN|\[object|pattern|Invalid input|WorldExtent/.test(message) || message.length < 12)
    return 'It does not say what to do'
  return undefined
}
/** The frames that hold two things, such as a table on a picture. Only one of them can be seen. */
export const crowded = (file: Open): readonly string[] =>
  [...file.reader.frames.values()].flatMap((frame) => {
    const held = fillings(frame)
    return held.length < 2 ? [] : `${frame.id} holds a ${held.join(' and a ')}`
  })
export const refusal = (result: Told): Refusal | undefined => (isRefusal(result) ? result : undefined)

/** One of so many, so that a run stays short. PAIRS=all goes over every pair, or over one of `atNight` if all take too long. */
export const oneOf = (many: number, atNight = 1): number => (process.env['PAIRS'] === 'all' ? atNight : many)
