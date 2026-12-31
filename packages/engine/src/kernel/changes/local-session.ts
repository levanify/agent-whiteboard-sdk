import { Result } from 'effect'
import type { Context, InputOf, RawEdit } from '../define/edit.ts'
import { editBatch, version } from '../define/fields.ts'
import { readAs } from '../define/read-as.ts'
import { type Refusal, refuse } from '../define/refusal.ts'
import type { ArtifactType } from '../define/type.ts'
import type { Recorded } from './change.ts'
import { type Attempt, type Guard, OpenArtifact } from './open-artifact.ts'

export type EditCommand<E> = E extends { readonly name: string } ? { readonly edit: E['name'] } & InputOf<E> : never
type Operation = 'edit' | 'undo' | 'redo'
export interface SessionHost {
  readonly context: () => Context
  readonly guard?: Guard
}
export interface SessionEvent {
  readonly kind: Operation | 'disposed'
  readonly revision: number
  readonly recalculated: number
}

type Listener = (event: SessionEvent) => void
interface Notification {
  readonly event: SessionEvent
  readonly listeners: readonly Listener[]
}

const closed = (): Refusal => refuse('deleted', 'This session is closed')
export class LocalSession<Reader, Writer extends Reader, Edit extends RawEdit> {
  readonly notes: readonly string[]
  #opened: OpenArtifact<Reader, Writer> | undefined
  #host: SessionHost | undefined
  #revision = 0
  readonly #past: Recorded[] = []
  readonly #future: Recorded[] = []
  readonly #listeners = new Set<Listener>()
  readonly #pending: Notification[] = []
  constructor(
    engine: ArtifactType<string, Reader, Writer>,
    snapshot: Uint8Array,
    host: SessionHost,
    notes: readonly string[] = [],
  ) {
    this.#opened = new OpenArtifact(engine, snapshot)
    this.#host = host
    this.notes = notes
  }
  get reader(): Reader | undefined {
    return this.#opened?.reader
  }
  get host(): SessionHost | undefined {
    return this.#host
  }
  get revision(): number {
    return this.#revision
  }
  get disposed(): boolean {
    return this.#opened === undefined
  }
  onChange(listener: Listener): () => void {
    if (!this.disposed) this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }
  dispose(): void {
    if (this.disposed) return
    this.#opened = undefined
    this.#host = undefined
    this.#past.length = 0
    this.#future.length = 0
    this.#notify({ kind: 'disposed', revision: this.#revision, recalculated: 0 })
  }
  #notify(event: SessionEvent): void {
    this.#pending.push({ event, listeners: [...this.#listeners] })
    if (event.kind === 'disposed') this.#listeners.clear()
    if (this.#pending.length > 1) return
    try {
      for (const next of this.#pending) {
        for (const listener of next.listeners) listener(next.event)
      }
    } finally {
      this.#pending.length = 0
    }
  }
  save(): Uint8Array | Refusal {
    return this.#opened?.save() ?? closed()
  }
  readonly edit = (edits: readonly Edit[]): SessionEvent | Refusal => this.applyBatch(edits)
  readonly editAt = (baseRevision: number, edits: readonly Edit[]): SessionEvent | Refusal => {
    if (this.disposed) return closed()
    if (Result.isFailure(readAs(version, baseRevision)))
      return refuse('invalid', 'Supply a nonnegative revision number')
    if (baseRevision !== this.#revision)
      return refuse('changed_since', 'Inspect the current revision before submitting this batch')
    return this.applyBatch(edits)
  }
  undo(): SessionEvent | Refusal {
    return this.#reverse('undo', this.#past)
  }
  redo(): SessionEvent | Refusal {
    return this.#reverse('redo', this.#future)
  }
  applyBatch(edits: readonly RawEdit[]): SessionEvent | Refusal {
    if (this.#opened === undefined || this.#host === undefined) return closed()
    const batch = readAs(editBatch, edits)
    if (Result.isFailure(batch)) return refuse('invalid', 'Supply between one and 1,000 named edits')
    const context = this.#host.context()
    return this.#record(
      'edit',
      this.#opened.request(batch.success, context, { now: context.now, fresh: 'no' }, this.#host.guard),
    )
  }
  #reverse(kind: 'undo' | 'redo', stack: readonly Recorded[]): SessionEvent | Refusal {
    if (this.#opened === undefined || this.#host === undefined) return closed()
    const prior = stack.at(-1)
    if (prior === undefined) return refuse('invalid', `Nothing to ${kind}`)
    return this.#record(
      kind,
      this.#opened.accept(prior.undo, { now: this.#host.context().now, fresh: 'no' }, this.#host.guard, 'undo'),
    )
  }
  #record(kind: Operation, result: Recorded | Attempt): SessionEvent | Refusal {
    if ('refusal' in result) return result.refusal
    if (kind === 'edit') this.#future.length = 0
    else if (kind === 'undo') this.#past.pop()
    else this.#future.pop()
    if (kind === 'undo') this.#future.push(result)
    else this.#past.push(result)
    const event = { kind, revision: ++this.#revision, recalculated: result.moved }
    this.#notify(event)
    return event
  }
}
