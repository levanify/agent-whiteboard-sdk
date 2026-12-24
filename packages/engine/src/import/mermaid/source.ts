import { type Refusal, refuse } from '../../kernel/define/refusal.ts'
import type { Notes } from '../notes.ts'
import { letterOf } from './words.ts'

export type No = Refusal<'invalid' | 'unsupported'>
export const mostLetters = 131_072
const short = (line: string): string => {
  const flat = line.replace(/\s+/g, ' ')
  return flat.length > 80 ? `${flat.slice(0, 80)}…` : flat
}
export const strange = (line: string, known: string) =>
  refuse(
    'unsupported',
    `This line is not known: ${short(line)}. ${known}. Leave the line out, and draw what it says on the board afterwards`,
  )
export const wrong = (line: string, why: string) => refuse('invalid', `${why}: ${short(line)}`)
/** For a sentence about one thing: its name in quotation marks. */
export const called = (name: string): string => `“${short(name)}”`

export interface Opened {
  /** The first line, which says what kind of diagram it is. */
  readonly header: string
  readonly body: string
  readonly title: string | undefined
}
const settings = 'The settings at the top of the text, such as its theme'
/** The text without the marks around it: a code fence, the block of settings at the top and the directives. */
export function opened(source: string, notes: Notes): Opened {
  let text = source
      .replace(/^\ufeff/, '')
      .replaceAll(/\r\n?/g, '\n')
      .trim(),
    title: string | undefined
  if (/^(?:```|~~~)/.test(text)) {
    const end = text.lastIndexOf(`\n${text.slice(0, 3)}`)
    text = text.slice(text.indexOf('\n') + 1, end > 0 ? end : undefined).trim()
  }
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 3)
    if (end > 0) {
      for (const line of text.slice(4, end).split('\n')) {
        const named = line.startsWith('title:') ? line.slice(6).trim() : undefined
        if (named !== undefined) title = named.replace(/^(["'])(.*)\1$/, '$2')
        else if (line.trim() !== '') notes.once(settings)
      }
      text = text.slice(end + 4).trim()
    }
  }
  const parts: string[] = []
  for (let at = 0; ; ) {
    const start = text.indexOf('%%{', at),
      end = start < 0 ? -1 : text.indexOf('}%%', start)
    if (end < 0) {
      parts.push(text.slice(at))
      break
    }
    notes.once(settings)
    parts.push(text.slice(at, start))
    at = end + 3
  }
  const lines = parts.join('').split('\n'),
    first = lines.findIndex((line) => line.trim() !== '' && !isComment(line)),
    [header = '', ...rest] = (lines[first] ?? '').split(/;(.*)/s)
  return {
    header: header.trim(),
    body: [rest.join(''), ...lines.slice(first + 1)].join('\n'),
    title: title || undefined,
  }
}
const isComment = (line: string): boolean => line.trimStart().startsWith('%%')
/** The lines with something on them, as they are indented. */
export const linesOf = (body: string): readonly string[] =>
  body.split('\n').filter((line) => line.trim() !== '' && !isComment(line))

/** An entity such as #quot; ends with a semicolon that ends nothing else. */
const isEntity = (text: string, at: number): boolean => {
  const name = /(?:&#?|#)(\w{1,12})$/.exec(text.slice(Math.max(0, at - 14), at))?.[1]
  return name !== undefined && letterOf(name) !== undefined
}
/** The statements: one on each line, or several with semicolons between them. A text in quotes can go on over lines. */
export function statementsOf(body: string): readonly string[] {
  const found: string[] = []
  let start = 0,
    /** What each kind of end can no longer be found for, so that a text full of openings does not take long. */
    lastQuote = Infinity,
    lastBrace = Infinity
  const cut = (at: number) => {
    const one = body.slice(start, at).trim()
    if (one !== '') found.push(one)
    start = at + 1
  }
  for (let at = 0; at < body.length; at++) {
    const letter = body[at]
    if (letter === '\n') cut(at)
    else if (letter === ';') {
      if (!isEntity(body, at) || /^\s*(?:style|classDef|linkStyle)\b/.test(body.slice(start, start + 60))) cut(at)
    } else if (letter === '%' && body[at + 1] === '%' && body.slice(start, at).trim() === '') {
      const end = body.indexOf('\n', at)
      at = (end < 0 ? body.length : end) - 1
      start = at + 1
    } else if (letter === '"' && at < lastQuote) {
      const end = body.indexOf('"', at + 1)
      if (end < 0) lastQuote = at
      // Over several lines only right after a bracket. Else one lost mark would swallow what follows it.
      else if (!body.slice(at, end).includes('\n') || /[[({|>/\\]$/.test(body.slice(at - 1, at))) at = end
    } else if (
      letter === '{' &&
      at < lastBrace &&
      /(?:@|accDescr\s{0,9})$/.test(body.slice(Math.max(start, at - 20), at))
    ) {
      const end = body.indexOf('}', at)
      if (end < 0) lastBrace = at
      else at = end
    }
  }
  cut(body.length)
  return found
}
/** What is said for screen readers has no place on a board. */
export function isSpoken(line: string, notes: Notes): boolean {
  if (!/^acc(?:Title|Descr)\s{0,9}[:{]/.test(line)) return false
  notes.add('A description for screen readers')
  return true
}
