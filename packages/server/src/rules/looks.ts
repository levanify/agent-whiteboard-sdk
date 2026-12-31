import { type Area, frameGroup, loosely, type OfficeWish } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { refusals } from '../data/refusals.ts'

/*
 * What the second process is asked to do, and what it may answer. Files of strangers go through it, so what it says is
 * read like something that a stranger sent.
 */

export const formats = ['svg', 'jpeg', 'pdf', 'pptx', 'csv', 'texts', 'board'] as const
export const pages = ['one', 'frames'] as const
/** Which file of a board somebody wants. */
export interface FileAsked {
  readonly format: (typeof formats)[number]
  readonly ids?: readonly string[] | undefined
  readonly region?: Area | undefined
  readonly pages?: (typeof pages)[number] | undefined
  /** Whose names stand beside the notes that they wrote. */
  readonly people?: readonly { readonly id: string; readonly name: string }[] | undefined
  /** An SVG without the background of the board. */
  readonly clear?: boolean | undefined
}
export interface FileMade {
  readonly name: string
  readonly type: string
  readonly bytes: Uint8Array
  /** What is not in the file or looks different in it, for a person to read. */
  readonly leftOut: readonly string[]
}

interface Part {
  readonly board: Uint8Array
  readonly region?: Area | undefined
  readonly ids?: readonly string[] | undefined
}
export interface Jobs {
  readonly picture: Part & { /** The most pixels on the longer side. */ readonly size: number }
  readonly check: Part
  readonly cut: { readonly board: Uint8Array; readonly frame: string }
  readonly file: Part & FileAsked & { readonly title: string }
  /** To read a file of another program. It has no board. */
  readonly office: { readonly office: Uint8Array; readonly wish: OfficeWish }
}
export type Kind = keyof Jobs
export type Job = { readonly [K in Kind]: Jobs[K] & { readonly kind: K } }[Kind]

const text = Schema.String,
  texts = Schema.Array(text)
const Picture = Schema.Struct({
  png: Schema.Uint8Array,
  about: Schema.Struct({
    region: Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite }),
    width: Schema.Finite,
    height: Schema.Finite,
    scale: Schema.Finite,
    warning: Schema.optionalKey(text),
  }),
})
export type Picture = typeof Picture.Type
const Findings = Schema.Struct({
  findings: Schema.Array(
    Schema.Struct({
      fault: Schema.Literals([
        ...(['overlap', 'covered', 'text', 'connector', 'outside', 'contrast', 'stranded', 'formula'] as const),
        'description',
      ]),
      ids: texts,
      says: text,
      isHint: Schema.optionalKey(Schema.Literal(true)),
      fix: Schema.optionalKey(Schema.Array(loosely({ edit: text }))),
    }),
  ),
  count: Schema.Natural,
})
export type Findings = typeof Findings.Type
/** What shows of a cropped picture, and the words for people who cannot see it. */
const Cut = Schema.Struct({ bytes: Schema.Uint8Array, alt: Schema.UndefinedOr(text) })
export type Cut = typeof Cut.Type
/** A file without its name and type. Those are not for the second process to say. */
const Contents = Schema.Struct({ bytes: Schema.Uint8Array, leftOut: texts })
export type Contents = typeof Contents.Type
const OfficeRead = Schema.Struct({
  ...{ kind: Schema.Literals(['pptx', 'xlsx', 'docx']), leftOut: texts },
  ...{ frames: frameGroup.fields.frames, connectors: frameGroup.fields.connectors },
})
export type OfficeRead = typeof OfficeRead.Type

export const answers = { picture: Picture, check: Findings, cut: Cut, file: Contents, office: OfficeRead }
export type Answers = { readonly [K in Kind]: (typeof answers)[K]['Type'] }

/** Each job has a number, so that an answer is never taken for that of another one. */
export interface SentJob {
  readonly number: number
  readonly job: Job
}
export const Said = Schema.Union([
  Schema.Struct({ number: Schema.Int, refused: Schema.Literals(refusals.map(({ code }) => code)), message: text }),
  Schema.Struct({ number: Schema.Int, value: Schema.Unknown }),
])
