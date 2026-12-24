import type { Context, RawEdit } from '../define/edit.ts'
import { isRefusal, type OldNumber, type Refusal } from '../define/refusal.ts'
import { namesInShort } from '../define/what-changed.ts'
import type { Recorded } from './change.ts'
import type { Attempt } from './open-artifact.ts'

const word = 'oldIsFine'
type Tried = Recorded | Attempt | Refusal
function without(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(without)
  return typeof value !== 'object' || value === null
    ? value
    : Object.fromEntries(
        Object.entries(value)
          .filter(([name]) => name !== word)
          .map(([name, inside]) => [name, without(inside)]),
      )
}
const says = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  Object.entries(value).some(([name, inside]) => (name === word && inside === true) || says(inside))
const plain = (edit: RawEdit): RawEdit => ({
  ...Object.fromEntries(
    Object.entries(edit)
      .filter(([name]) => name !== word)
      .map(([name, inside]) => [name, without(inside)]),
  ),
  edit: edit.edit,
})

export class OldNumbers {
  readonly #edits: readonly RawEdit[]
  readonly #asking: ReadonlySet<number>
  readonly #titleOf: (artifact: string) => string | undefined
  #standing: readonly OldNumber[] = []
  constructor(edits: readonly RawEdit[], titleOf: (artifact: string) => string | undefined) {
    this.#edits = edits
    this.#titleOf = titleOf
    this.#asking = new Set(edits.flatMap((edit, at) => (says(edit) ? [at] : [])))
  }
  get isAsked(): boolean {
    return this.#asking.size > 0
  }
  #place({ place, artifact }: OldNumber): string {
    const title = artifact === undefined ? undefined : this.#titleOf(artifact)
    return artifact === undefined ? place : `${place} in ${title === undefined ? 'another file' : `"${title}"`}`
  }
  get items(): readonly { readonly name: string; readonly detail: string }[] {
    return this.#standing.map((old) => ({
      name: this.#place(old),
      detail:
        old.value === ''
          ? 'It is out of date or may be old'
          : `It shows ${old.value}, and is out of date or may be old`,
    }))
  }
  saidBy(person: string): string {
    return this.#standing.length === 0
      ? ''
      : `; old numbers that ${person} let stand: ${namesInShort(this.#standing.map((old) => this.#place(old)))}`
  }
  through<T extends Tried>(context: Context, make: (edits: readonly RawEdit[], context: Context) => T): T {
    if (!this.isAsked) return make(this.#edits, context)
    const allowed = new Map<number, Refusal>()
    for (;;) {
      const standing = new Map<string, OldNumber>(),
        add = (old: OldNumber): void => {
          standing.set(`${old.artifact ?? ''} ${old.place}`, old)
        }
      const tried: T = make(
        this.#edits.map((edit, at) => (allowed.has(at) ? edit : plain(edit))),
        { ...context, letStand: add },
      )
      if (
        !isRefusal(tried) &&
        'refusal' in tried &&
        (tried.refusal.refused === 'unconfirmed' || tried.refusal.old.length > 0) &&
        this.#asking.has(tried.index) &&
        !allowed.has(tried.index)
      ) {
        allowed.set(tried.index, tried.refusal)
        continue
      }
      for (const { old } of allowed.values()) old.forEach(add)
      this.#standing =
        standing.size > 0
          ? [...standing.values()]
          : [...allowed.values()].map(({ message }) => ({ place: message, value: '' }))
      return tried
    }
  }
}
