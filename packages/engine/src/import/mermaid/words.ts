import { hasLook, joinedRuns, type WrittenRun } from '../../model/run.ts'
import type { Notes } from '../notes.ts'

export interface Words {
  readonly label: string
  /** The label in parts, if they do not all look the same. */
  readonly runs?: readonly WrittenRun[]
}
const named: Readonly<Record<string, string>> = {
  ...{ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hearts: '♥', copy: '©', reg: '®', deg: '°' },
  ...{ euro: '€', pound: '£', yen: '¥', hellip: '…', ndash: '–', mdash: '—', bull: '•', times: '×', check: '✓' },
  ...{ larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔', infin: '∞', ne: '≠', le: '≤', ge: '≥', num: '#' },
}
/** What a letter that is written by its name or number is, as quot or 35. */
export function letterOf(name: string): string | undefined {
  const code = /^\d+$/.test(name)
    ? Number(name)
    : /^x[\da-f]+$/i.test(name)
      ? Number.parseInt(name.slice(1), 16)
      : undefined
  if (code === undefined) return Object.hasOwn(named, name) ? named[name] : undefined
  const isLetter = code >= 32 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
  return isLetter ? String.fromCodePoint(code) : undefined
}
/** Letters written by name or number, as #quot; and &amp;. */
const spelled = (text: string): string =>
  text.replaceAll(/(?:&#?|#)(\w{1,12});/g, (whole, name: string) => letterOf(name) ?? whole)

const looks: Readonly<Record<string, keyof WrittenRun>> = {
  ...{ b: 'bold', strong: 'bold', i: 'italic', em: 'italic', u: 'underline', s: 'strike', del: 'strike' },
  ...{ '**': 'bold', __: 'bold', '*': 'italic' },
}
const tag = String.raw`<\/?(?:b|strong|i|em|u|s|del)\s?>`,
  /** Marks that say something about the look of a text only between backticks. */
  inTicks = new RegExp(String.raw`(${tag}|\*\*|__|\*)`, 'gi'),
  usual = new RegExp(`(${tag})`, 'gi')
/**
 * The words of a step or a line: with line breaks, letters written by name, and bold and slanted parts. Nothing if
 * there are none.
 */
export function wordsOf(written: string, notes: Notes): Words | undefined {
  const trimmed = written.trim(),
    isQuoted = trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"'),
    inside = isQuoted ? trimmed.slice(1, -1) : trimmed,
    isTicked = /^`.*`$/s.test(inside)
  let text = (isTicked ? inside.slice(1, -1) : inside).replaceAll(/<br\s?\/?>|\\n/gi, '\n')
  text = text.replaceAll(
    /<\/?(?:span|font|div|p|center|small|big|code|sub|sup|a|img|ul|li|hr)(?:\s[^<>]{0,500})?\/?>/gi,
    () => {
      notes.add('HTML inside a text')
      return ''
    },
  )
  text = text.replaceAll(/(?<![\w:])(?:fa[bklrs]?|mdi|logos):[\w-]{1,60}/g, () => {
    notes.add('An icon inside a text')
    return ''
  })
  const on = new Set<string>(),
    runs: WrittenRun[] = []
  // Every other part is a mark.
  for (const [i, part] of text.split(isTicked ? inTicks : usual).entries()) {
    const look = i % 2 === 1 ? looks[/[a-z]+/i.exec(part)?.[0].toLowerCase() ?? part] : undefined
    if (look === undefined)
      runs.push({ text: spelled(part), ...Object.fromEntries(Array.from(on, (one) => [one, true])) })
    else if (part.startsWith('</') || (!part.startsWith('<') && on.has(look))) on.delete(look)
    else on.add(look)
  }
  const parts = trimmedRuns(joinedRuns(runs)),
    label = parts.map((run) => run.text).join('')
  if (label === '' && !isQuoted) return undefined
  return parts.some(hasLook) ? { label, runs: parts } : { label }
}
const trimmedRuns = (runs: readonly WrittenRun[]): readonly WrittenRun[] =>
  joinedRuns(
    runs.map(({ text, ...look }, i) => {
      const start = i === 0 ? text.trimStart() : text
      return { ...look, text: i === runs.length - 1 ? start.trimEnd() : start }
    }),
  )
