import type { AnyStep, ListedEdit, ListedInverse, RawEdit } from './edit.ts'
import { fixed } from './fixed.ts'
import type { PersonId } from './ids.ts'
import { type InShape, inNewestShape } from './older-shape.ts'
import type { Gap, Overlap, Place, Touch } from './place.ts'
import type { MustBeReadonly } from './recordable.ts'
import type { Refusal } from './refusal.ts'
import type { Role } from './role.ts'

export type ResultState = 'calculated' | 'saved' | 'may_be_old' | 'out_of_date' | 'missing'
export interface Settled {
  readonly after: unknown
  readonly before: unknown
  readonly count: number
  readonly unfinished?: boolean
  readonly meant?: readonly Touch[]
}

export interface SettledMidway extends Settled {
  readonly editsBefore: number
}

export interface EditPrincipal {
  readonly person: PersonId
  readonly role: Role
  readonly via: 'person' | 'agent'
  readonly review?: true
  readonly member: (person: PersonId) => boolean
}
export type ProposedChange =
  | { readonly kind: 'edit'; readonly edit: string; readonly recorded: unknown; readonly touches: readonly Touch[] }
  | { readonly kind: 'settled'; readonly touches: readonly Touch[] }

export interface EditsDone {
  readonly edits: readonly EditDone[]
  readonly undo: readonly EditDone[]
}
interface EditDone {
  readonly edit: string
  readonly recorded: unknown
}
export interface TypeDefinition<Name extends string, Reader, Writer extends Reader> {
  readonly name: Name
  readonly edits: readonly ListedEdit<Reader, Writer>[]
  readonly inverses: readonly ListedInverse<Reader, Writer>[]
  readonly restrictions?: (state: Reader) => readonly unknown[]
  readonly authorize?: (
    state: Reader,
    change: ProposedChange,
    principal: EditPrincipal | undefined,
  ) => Refusal | undefined
  readonly empty: (title: string) => Uint8Array
  readonly open: (snapshot: Uint8Array) => Writer
  readonly save: (state: Reader) => Uint8Array
  readonly selections?: {
    readonly at: (reader: Reader, address: string) => Place | Refusal | undefined
    readonly address: (reader: Reader, place: string) => string | undefined
    readonly follow?: (reader: Reader, place: string, change: EditsDone) => Place | undefined
  }
  readonly overlaps: (state: Reader, a: Place | Gap, b: Place) => boolean
  readonly settle: (state: Writer, context: SettleContext) => Settled | undefined
  readonly putResults: (state: Writer, results: unknown) => void
  readonly startFrom?: (state: Writer, results: unknown) => void
  readonly midway?: {
    readonly behind: (state: Reader) => boolean
    readonly joined: (state: Reader, early: readonly SettledMidway[], last?: Settled) => Settled
    readonly putEarlier: (state: Writer, results: unknown, editsBefore: number) => void
    readonly settlingFirst: (state: Reader, settle: () => void) => Reader
  }
  /** What a file does by itself after the edits of a person, as edits of the same change. */
  readonly follow?: (state: Reader, touched: readonly Touch[]) => Iterable<RawEdit>
  readonly checkpoint?: (state: Writer) => () => void
  readonly begin?: (state: Writer, edits: 'said' | 'stored') => void
  readonly close?: (state: Writer) => void
}
export interface SettleContext {
  readonly now: string
  readonly fresh: 'no' | 'day' | 'random'
  readonly atMost?: number
}

export interface ArtifactType<Name extends string, Reader, Writer extends Reader>
  extends TypeDefinition<Name, Reader, Writer> {
  readonly step: (name: string) => AnyStep<Reader, Writer> | undefined
  readonly listed: (name: string) => ListedEdit<Reader, Writer> | undefined
  readonly inNewestShape: (stored: InShape) => InShape | Refusal
  readonly overlapIn: (state: Reader) => Overlap
}

export function defineType<Reader, Writer extends Reader>() {
  return <const Name extends string>(
    t: TypeDefinition<Name, Reader, Writer> & MustBeReadonly<Reader>,
  ): ArtifactType<Name, Reader, Writer> => {
    const edits = new Map(t.edits.map((e) => [e.name, e])),
      steps = new Map<string, AnyStep<Reader, Writer>>([...t.edits, ...t.inverses].map((e) => [e.name, e]))
    if (steps.size !== t.edits.length + t.inverses.length) throw new Error(`${t.name} has two edits with one name`)
    const all: TypeDefinition<Name, Reader, Writer> = fixed(t)
    return Object.freeze({
      ...all,
      step: (name: string) => steps.get(name),
      listed: (name: string) => edits.get(name),
      inNewestShape: (stored: InShape) => {
        const step = steps.get(stored.edit)
        return step === undefined ? stored : inNewestShape(step, stored)
      },
      overlapIn:
        (state: Reader): Overlap =>
        (a, b) =>
          t.overlaps(state, a, b),
    })
  }
}
