import { z } from 'zod'
import type { MustBeReadonly, MustBeRecordable } from './recordable.ts'
import type { Touch } from './place.ts'
import type { Address, Amount, ArtifactId, NonEmpty, UserText } from './ids.ts'
import { fixed } from './fixed.ts'
import { problemWith } from './input-problem.ts'
import { frozen, isRefusal, refuse, type OldNumber, type Refusal } from './refusal.ts'
import { unbroken, type OlderShape } from './older-shape.ts'

export type EditRole = 'commenter' | 'editor' | 'owner'
export type LinkedValue =
  | { readonly kind: 'number'; readonly number: Amount }
  | { readonly kind: 'text'; readonly text: UserText }
  | { readonly kind: 'missing' }
export interface LinkedRange {
  readonly artifact: ArtifactId
  readonly address: Address
  readonly at?: string
  readonly hasMoved?: true
  readonly revision: number
  readonly mark: string
  readonly format: string | undefined
  readonly formats?: readonly (readonly (string | undefined)[])[]
  readonly rows: readonly (readonly LinkedValue[])[]
  readonly shown: readonly (readonly string[])[]
  readonly old: boolean
}
export interface Cut {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
export type PictureCutter = (picture: Uint8Array, cut: Cut) => Uint8Array | undefined
export interface OtherFile {
  readonly file: unknown
  readonly allMayEdit: (artifact: string) => boolean
}
export interface Context {
  readonly baseRevision?: number
  readonly ids: { readonly next: () => string }
  readonly author: string
  readonly authorName?: string
  readonly isOwner?: boolean
  readonly now: string
  readonly linked: (artifact: string, address: string, since?: number) => LinkedRange | 'gone' | undefined
  readonly upload: (id: string) => Uint8Array | undefined
  readonly source?: (artifact: string, revision: number) => OtherFile | undefined
  readonly cut?: PictureCutter | undefined
  readonly leaveToServer?: () => void
  readonly letStand?: (old: OldNumber) => void
  readonly later?: readonly RawEdit[]
}
export interface RawEdit {
  readonly edit: string
  readonly [field: string]: unknown
}

export interface EditDefinition<
  Reader,
  Writer extends Reader,
  Name extends string,
  Input,
  Stored,
  Reason extends string,
> {
  readonly name: Name
  readonly version: number
  readonly role: EditRole
  readonly says: string
  readonly input: z.ZodType<Input>
  readonly stored: z.ZodType<Stored> & MustBeRecordable<Stored> & MustBeReadonly<Stored>
  readonly older?: readonly OlderShape[]
  readonly refuses: readonly Reason[]
  readonly resolve: (state: Reader, input: Input, context: Context) => Stored | Refusal<'invalid' | NoInfer<Reason>>
  readonly check: (state: Reader, edit: Stored) => Refusal<NoInfer<Reason>> | undefined
  readonly touches: (state: Reader, edit: Stored) => NonEmpty<Touch>
  readonly apply: (state: Writer, edit: Stored) => Undo<Writer>
  readonly example: NoInfer<Input>
}

class UndoStep<Writer> {
  readonly #recorded: unknown
  readonly #edit: string
  readonly #version: number
  readonly needs?: (file: Writer) => void
  constructor(edit: string, version: number, recorded: unknown) {
    this.#edit = edit
    this.#version = version
    this.#recorded = recorded
    Object.freeze(this)
  }
  get edit(): string {
    return this.#edit
  }
  get version(): number {
    return this.#version
  }
  get recorded(): unknown {
    return this.#recorded
  }
}
export type Undo<Writer> = UndoStep<Writer>

class PreparedEdit<Writer> {
  readonly #recorded: unknown
  readonly edit: string
  readonly version: number
  readonly touches: NonEmpty<Touch>
  readonly run: (file: Writer) => Undo<Writer> | Refusal
  constructor(
    edit: string,
    version: number,
    recorded: unknown,
    touches: NonEmpty<Touch>,
    run: (file: Writer) => Undo<Writer> | Refusal,
  ) {
    this.edit = edit
    this.version = version
    this.#recorded = recorded
    this.touches = frozen(touches)
    this.run = run
    Object.freeze(this)
  }
  get recorded(): unknown {
    return this.#recorded
  }
}
export type Prepared<Writer> = PreparedEdit<Writer>

const types: unique symbol = Symbol('types')
type Confirm<Reader, Writer> = (state: Reader, recorded: unknown, settled?: Reader) => Prepared<Writer> | Refusal
interface StepParts<Reader, Writer> {
  readonly name: string
  readonly version: number
  readonly stored: z.ZodType
  readonly older: readonly OlderShape[]
  readonly confirm: Confirm<Reader, Writer>
  readonly again: (file: Writer, recorded: unknown) => Undo<Writer>
  readonly own: (recorded: unknown) => unknown
}
class Step<Reader, Writer> {
  readonly name: string
  readonly version: number
  readonly stored: z.ZodType
  readonly older: readonly OlderShape[]
  readonly confirm: Confirm<Reader, Writer>
  readonly #again: (file: Writer, recorded: unknown) => Undo<Writer>
  readonly #own: (recorded: unknown) => unknown
  constructor(parts: StepParts<Reader, Writer>) {
    this.name = parts.name
    this.version = parts.version
    this.stored = fixed(parts.stored)
    this.older = fixed(unbroken(parts))
    this.confirm = parts.confirm
    this.#again = parts.again
    this.#own = parts.own
  }
  static own(step: Step<never, never>, recorded: unknown): unknown {
    return step.#own(recorded)
  }
  static replay<File>(step: Step<never, File>, file: File, recorded: unknown): Undo<File> {
    return step.#again(file, recorded)
  }
}
export const replay = <File>(step: Step<never, File>, file: File, recorded: unknown): Undo<File> =>
  Step.replay(step, file, recorded)

type Prepare<Reader, Writer> = (
  state: Reader,
  raw: unknown,
  context: Context,
  settled?: Reader,
) => Prepared<Writer> | Refusal
class FinishedEdit<Reader, Writer, Name extends string, Input, Stored> extends Step<Reader, Writer> {
  declare readonly name: Name
  declare readonly [types]: { readonly input: Input; readonly stored: (value: Stored) => Stored }
  readonly kind = 'edit'
  readonly role: EditRole
  readonly says: string
  readonly refuses: readonly string[]
  readonly input: z.ZodType
  readonly example: unknown
  readonly prepare: Prepare<Reader, Writer>
  constructor(
    parts: StepParts<Reader, Writer>,
    about: {
      readonly role: EditRole
      readonly says: string
      readonly refuses: readonly string[]
      readonly input: z.ZodType
      readonly example: unknown
    },
    prepare: Prepare<Reader, Writer>,
  ) {
    super(parts)
    this.role = about.role
    this.says = about.says
    this.refuses = fixed(about.refuses)
    this.input = fixed(about.input)
    this.example = fixed(about.example)
    this.prepare = prepare
    Object.freeze(this)
  }
}
class FinishedInverse<Reader, Writer, Name extends string, Stored> extends Step<Reader, Writer> {
  declare readonly name: Name
  declare readonly [types]: { readonly stored: (value: Stored) => Stored }
  readonly kind = 'inverse'
  constructor(parts: StepParts<Reader, Writer>) {
    super(parts)
    Object.freeze(this)
  }
}
export type Edit<Reader, Writer extends Reader, Name extends string, Input, Stored> = FinishedEdit<
  Reader,
  Writer,
  Name,
  Input,
  Stored
>
export type Inverse<Reader, Writer extends Reader, Name extends string, Stored> = FinishedInverse<
  Reader,
  Writer,
  Name,
  Stored
>
export type AnyStep<Reader, Writer> = Step<Reader, Writer>
export type ListedEdit<Reader, Writer> = Step<Reader, Writer> &
  Pick<
    FinishedEdit<Reader, Writer, string, unknown, unknown>,
    'kind' | 'role' | 'says' | 'refuses' | 'prepare' | 'input' | 'example'
  >
export type ListedInverse<Reader, Writer> = Step<Reader, Writer> & { readonly kind: 'inverse' }
export type InputOf<E> = E extends { readonly [types]: { readonly input: infer I } } ? I : never

type Judged<Reader, Writer extends Reader, Name extends string, Stored, Reason extends string> = Pick<
  EditDefinition<Reader, Writer, Name, never, Stored, Reason>,
  'name' | 'version' | 'stored' | 'older' | 'refuses' | 'check' | 'touches' | 'apply'
>

function parts<Reader, Writer extends Reader, Name extends string, Stored, Reason extends string>(
  d: Judged<Reader, Writer, Name, Stored, Reason>,
): StepParts<Reader, Writer> {
  const confirm = (state: Reader, recorded: unknown, settled = state): Prepared<Writer> | Refusal => {
    const stored = d.stored.safeParse(recorded)
    if (!stored.success) return refuse('invalid', problemWith(stored.error))
    const said = frozen(stored.data)
    return (
      d.check(settled, said) ??
      new PreparedEdit<Writer>(
        d.name,
        d.version,
        said,
        d.touches(state, said),
        (file) => d.check(file, said) ?? d.apply(file, said),
      )
    )
  }
  return {
    name: d.name,
    version: d.version,
    stored: d.stored,
    older: d.older ?? [],
    confirm,
    again: (file, recorded) => d.apply(file, d.stored.parse(recorded)),
    own: (recorded) => frozen(d.stored.parse(recorded)),
  }
}

const tooMuch = (): Refusal<'invalid'> =>
  refuse('invalid', 'That is more than one edit can hold. Send it in several smaller ones')
function orTooMuch<T>(resolve: () => T): T | Refusal<'invalid'> {
  try {
    return resolve()
  } catch (error) {
    if (error instanceof z.ZodError && error.issues.every((i) => i.code === 'too_big')) return tooMuch()
    throw error
  }
}

export function defineEdit<Reader, Writer extends Reader>() {
  return <const Name extends string, Input, Stored, const Reason extends string = never>(
    d: EditDefinition<Reader, Writer, Name, Input, Stored, Reason>,
  ): Edit<Reader, Writer, Name, Input, Stored> => {
    const step = parts<Reader, Writer, Name, Stored, Reason>(d)
    return new FinishedEdit(step, d, (state, raw, context, settled = state) => {
      const input = d.input.safeParse(raw)
      if (!input.success) return refuse('invalid', problemWith(input.error))
      const resolved = orTooMuch(() => d.resolve(settled, input.data, context))
      return isRefusal(resolved) ? resolved : step.confirm(state, resolved, settled)
    })
  }
}
export function defineInverse<Reader, Writer extends Reader>() {
  return <const Name extends string, Stored, const Reason extends string = never>(
    d: Judged<Reader, Writer, Name, Stored, Reason>,
  ): Inverse<Reader, Writer, Name, Stored> => new FinishedInverse(parts<Reader, Writer, Name, Stored, Reason>(d))
}
export interface Through<Reader, Writer, OwnReader, OwnWriter> {
  readonly read: (state: Reader) => OwnReader
  readonly write: (file: Writer) => OwnWriter
}
const sameUndo = <Writer, OwnWriter>(undo: Undo<OwnWriter>): Undo<Writer> =>
  new UndoStep<Writer>(undo.edit, undo.version, undo.recorded)
const preparedThrough = <Writer, OwnWriter>(
  ready: Prepared<OwnWriter>,
  write: (file: Writer) => OwnWriter,
): Prepared<Writer> =>
  new PreparedEdit<Writer>(ready.edit, ready.version, ready.recorded, ready.touches, (file) => {
    const undo = ready.run(write(file))
    return isRefusal(undo) ? undo : sameUndo<Writer, OwnWriter>(undo)
  })
function partsThrough<Reader, Writer extends Reader, OwnReader, OwnWriter>(
  step: Step<OwnReader, OwnWriter>,
  through: Through<Reader, Writer, OwnReader, OwnWriter>,
): StepParts<Reader, Writer> {
  return {
    name: step.name,
    version: step.version,
    stored: step.stored,
    older: step.older,
    own: (recorded) => Step.own(step, recorded),
    again: (file, recorded) => sameUndo<Writer, OwnWriter>(replay(step, through.write(file), recorded)),
    confirm: (state, recorded, settled) => {
      const own = through.read(state),
        ready = step.confirm(own, recorded, settled === undefined ? own : through.read(settled))
      return isRefusal(ready) ? ready : preparedThrough(ready, through.write)
    },
  }
}
export function editThrough<
  Reader,
  Writer extends Reader,
  OwnReader,
  OwnWriter extends OwnReader,
  Name extends string,
  Input,
  Stored,
>(
  edit: Edit<OwnReader, OwnWriter, Name, Input, Stored>,
  through: Through<Reader, Writer, OwnReader, OwnWriter>,
  example: NoInfer<Input>,
): Edit<Reader, Writer, Name, Input, Stored> {
  return new FinishedEdit(
    partsThrough(edit, through),
    { role: edit.role, says: edit.says, refuses: edit.refuses, input: edit.input, example },
    (state, raw, context, settled) => {
      const own = through.read(state),
        ready = edit.prepare(own, raw, context, settled === undefined ? own : through.read(settled))
      return isRefusal(ready) ? ready : preparedThrough(ready, through.write)
    },
  )
}
interface LikeAnother<Reader, Writer extends Reader, Name extends string, Input, Stored> {
  readonly name: Name
  readonly like: Edit<Reader, Writer, Name, Input, Stored>
  readonly example: NoInfer<Input>
}
export const defineEditLike = <Reader, Writer extends Reader, const Name extends string, Input, Stored>({
  like,
  example,
}: LikeAnother<Reader, Writer, Name, Input, Stored>): Edit<Reader, Writer, Name, Input, Stored> =>
  editThrough<Reader, Writer, Reader, Writer, Name, Input, Stored>(
    like,
    { read: (state) => state, write: (file) => file },
    example,
  )
export const inverseThrough = <
  Reader,
  Writer extends Reader,
  OwnReader,
  OwnWriter extends OwnReader,
  Name extends string,
  Stored,
>(
  inverse: Inverse<OwnReader, OwnWriter, Name, Stored>,
  through: Through<Reader, Writer, OwnReader, OwnWriter>,
): Inverse<Reader, Writer, Name, Stored> => new FinishedInverse(partsThrough(inverse, through))
export const undoWith = <Writer, Stored>(
  edit: Step<never, Writer> & { readonly [types]: { readonly stored: (value: Stored) => Stored } },
  recorded: 0 extends 1 & Stored ? never : NoInfer<Stored>,
): Undo<Writer> => new UndoStep<Writer>(edit.name, edit.version, Step.own(edit, recorded))
