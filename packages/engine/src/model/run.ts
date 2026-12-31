import { Schema } from 'effect'
import { lastingText, record } from '../kernel/define/ids.ts'
import { rewritten } from '../kernel/define/rewriting.ts'
import { webLink } from './link.ts'
import { colour } from './style.ts'

const look = {
  bold: Schema.optional(Schema.Boolean),
  italic: Schema.optional(Schema.Boolean),
  underline: Schema.optional(Schema.Boolean),
  strike: Schema.optional(Schema.Boolean),
  colour: Schema.optional(colour),
  link: Schema.optional(webLink),
}
/** Part of a label. What it does not say about its look is as in the style of the frame. */
export const run = record({ text: lastingText('RunText', 32767), ...look })
export type Run = typeof run.Type
/** A run as people and agents write it. */
export interface WrittenRun {
  readonly text: string
  readonly bold?: boolean | undefined
  readonly italic?: boolean | undefined
  readonly underline?: boolean | undefined
  readonly strike?: boolean | undefined
  readonly colour?: string | undefined
  readonly link?: string | undefined
}
const names = Object.keys(look) as (keyof typeof look)[]
const isAlike = (a: WrittenRun, b: WrittenRun): boolean => names.every((name) => a[name] === b[name])
export const wordsOf = (runs: readonly WrittenRun[]): string => runs.map(({ text }) => text).join('')
/** Whether a run looks other than the frame says. */
export const hasLook = (run: WrittenRun): boolean => names.some((name) => run[name] !== undefined)

/** Without empty runs, and with neighbours that look the same as one. */
export function joinedRuns<T extends WrittenRun>(runs: readonly T[]): T[] {
  const out: T[] = []
  for (const run of runs) {
    const last = out.at(-1)
    if (run.text === '') continue
    if (last !== undefined && isAlike(last, run)) out[out.length - 1] = { ...last, text: last.text + run.text }
    else out.push(run)
  }
  return out
}
export const runs = rewritten(Schema.Array(run), (list) => joinedRuns(list))
  .check(Schema.isMaxLength(5_000))
  .annotate({ readOnly: true })

/** The runs between two places in their text. */
export function runsBetween<T extends WrittenRun>(runs: readonly T[], from: number, to: number): T[] {
  let start = 0
  return runs.flatMap((run) => {
    const text = run.text.slice(Math.max(0, from - start), Math.max(0, to - start))
    start += run.text.length
    return text === '' ? [] : [{ ...run, text }]
  })
}
const cutsLetter = (text: string, at: number): boolean =>
  /[\ud800-\udbff]/.test(text.charAt(at - 1)) && /[\udc00-\udfff]/.test(text.charAt(at))
/** How far left a piece that came or went can also have started, so that it starts a word: "two " and not "wo t". */
function toWordStart(text: string, from: number, to: number): number {
  for (let by = 0; from > by && to > from; by++) {
    if (/\s/.test(text.charAt(from - by - 1))) return by
    if (text[from - by - 1] !== text[to - by - 1]) return 0
  }
  return 0
}
/** The looks of a text after somebody typed another one over it. New words look like the letter before them. */
export function carriedRuns<T extends WrittenRun>(runs: readonly T[], after: string): readonly WrittenRun[] {
  const before = wordsOf(runs),
    most = Math.min(before.length, after.length)
  let head = 0,
    tail = 0
  while (head < most && before[head] === after[head]) head++
  if (cutsLetter(before, head) || cutsLetter(after, head)) head--
  while (tail < most - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++
  if (cutsLetter(before, before.length - tail) || cutsLetter(after, after.length - tail)) tail--
  if (head + tail === most) {
    const by =
      after.length < before.length
        ? toWordStart(before, head, before.length - tail)
        : toWordStart(after, head, after.length - tail)
    head -= by
    tail += by
  }
  const like = runsBetween(runs, Math.max(0, head - 1), Math.max(1, head))[0]
  return joinedRuns<WrittenRun>([
    ...runsBetween(runs, 0, head),
    { ...like, text: after.slice(head, after.length - tail) },
    ...runsBetween(runs, before.length - tail, before.length),
  ])
}
