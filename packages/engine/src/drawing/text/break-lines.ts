import { LineBreaker } from 'linebreak'
import type { Paragraph, TabStop } from './paragraph.ts'
import type { ShapedText } from './shape-paragraph.ts'
import { wordBreaks } from './word-breaks.ts'

export interface LineRange {
  readonly from: number
  readonly to: number
  readonly shownTo: number
  readonly start: number
  readonly width: number
  readonly tabs: ReadonlyMap<number, Tab>
  readonly ended: boolean
  readonly hyphen?: number
}
export interface Tab {
  readonly width: number
  readonly leader: string | undefined
}

const blank = (code: number): boolean =>
  code === 32 || code === 9 || code === 10 || code === 11 || code === 13 || code === 0x3000
const noTabs: ReadonlyMap<number, Tab> = new Map<number, Tab>()

export function breakLines(
  shaped: ShapedText,
  paragraph: Paragraph,
  width: number,
  firstStart: number,
): readonly LineRange[] {
  const { text, widths } = shaped,
    limit = width - paragraph.right,
    narrowest = paragraph.align === 'justify' ? (paragraph.justify?.narrowestSpace ?? 1) : 1,
    hasTabs = text.includes('\t'),
    several = /[\n\v\r]/.test(text)
  const lines: LineRange[] = []
  let from = 0,
    start = firstStart
  const measure = (to: number): LineRange => {
    let shownTo = to
    while (shownTo > from && blank(text.charCodeAt(shownTo - 1)) && text.charCodeAt(shownTo - 1) !== 9) shownTo--
    const tabs = hasTabs ? tabsIn(shaped, paragraph, from, shownTo, start, limit) : noTabs
    let sum = 0
    for (let i = from; i < shownTo; i++) sum += widths[i] ?? 0
    for (const tab of tabs.values()) sum += tab.width
    return { from, to, shownTo, start, width: sum, tabs, ended: false }
  }
  const fits = (line: LineRange): boolean => {
    const over = line.start + line.width - limit - 0.001
    if (over <= 0 || narrowest >= 1 || line.tabs.size > 0) return over <= 0
    let spaces = 0
    for (let i = line.from; i < line.shownTo; i++) if (text.charCodeAt(i) === 32) spaces += widths[i] ?? 0
    return over <= spaces * (1 - narrowest)
  }
  const put = (line: LineRange, ended: boolean): void => {
    lines.push(ended ? { ...line, ended } : line)
    from = line.to
    start = paragraph.left
  }
  const whole = several ? undefined : measure(text.length)
  if (whole !== undefined && (fits(whole) || text === '')) return [{ ...whole, ended: true }]
  const soft = text.includes('\u00ad')
    ? new Map(
        shaped.items.flatMap(({ from, face, size }) => {
          if (
            text[from] !== '\u00ad' ||
            !/[\p{L}\p{M}]/u.test(text.charAt(from - 1)) ||
            !/[\p{L}]/u.test(text.charAt(from + 1))
          )
            return []
          return [[from + 1, face.advanceOf(face.glyphOf(45)) * size] as const]
        }),
      )
    : undefined
  const automatic = paragraph.hyphenation === undefined ? undefined : wordBreaks(shaped, paragraph.hyphenation)
  let last: LineRange | undefined
  for (const at of openings(shaped)) {
    if (soft !== undefined && text[at.position - 1] === '\u00ad' && at.position < text.length) continue
    for (;;) {
      const line = measure(at.position)
      if (fits(line)) {
        last = line
        break
      }
      const part =
        soft === undefined && automatic === undefined && last !== undefined
          ? from
          : longest(shaped, from, at.position, limit - start)
      if (soft !== undefined || automatic !== undefined) {
        const withinZone =
          last !== undefined && limit - last.start - last.width <= (paragraph.hyphenation?.zone ?? 0) + 0.001
        const earliest = Math.max(from + 1, last?.to ?? from)
        for (let end = part; end > earliest; end--) {
          const hyphen = soft?.get(end) ?? (withinZone ? undefined : automatic?.get(end))
          if (hyphen === undefined) continue
          const head = measure(end)
          const split = { ...head, width: head.width + hyphen, hyphen }
          if (fits(split)) {
            last = split
            break
          }
        }
      }
      if (last !== undefined) {
        put(last, false)
        last = undefined
        continue
      }
      if (part >= at.position) {
        last = line
        break
      }
      put(measure(part), false)
    }
    if (at.required) {
      put(last, true)
      last = undefined
    }
  }
  if (last !== undefined) put(last, true)
  if (from < text.length) put(measure(text.length), true)
  if (/[\n\v\r]$/.test(text)) put(measure(text.length), true)
  return lines.length === 0 ? [{ ...measure(text.length), ended: true }] : lines
}
/** Thai, Burmese and Khmer have no spaces between words, and a line may end after any syllable sign. */
const unspaced = /[\u0e00-\u0e7f\u1000-\u109f\u1780-\u17ff]/
function* openings({ text, widths }: ShapedText): Generator<{ readonly position: number; readonly required: boolean }> {
  const breaker = new LineBreaker(text)
  let from = 0
  for (let next = breaker.nextBreak(); next !== null; next = breaker.nextBreak()) {
    const { position } = next,
      required = next.required && /[\n\v\r]/.test(text.charAt(position - 1))
    const more = Array.from(
      text.slice(from, position).matchAll(/[\p{L}\p{N}]-(?=\d)/gu),
      (found) => from + found.index + found[0].length,
    )
    if (unspaced.test(text.slice(from, position)))
      for (let i = from + 1; i < position; i++)
        if ((widths[i] ?? 0) > 0 && unspaced.test(text.charAt(i)) && unspaced.test(text.charAt(i - 1))) more.push(i)
    for (const at of more.sort((a, b) => a - b)) yield { position: at, required: false }
    from = position
    if (!required && position < text.length && text.charAt(position - 1) === '/') continue
    yield { position, required }
  }
}
function longest(shaped: ShapedText, from: number, to: number, room: number): number {
  let sum = 0,
    at = from
  for (let i = from; i < to; i++) {
    const width = shaped.widths[i] ?? 0
    if (width > 0 && sum + width > room + 0.001 && at > from) return at
    sum += width
    at = i + 1
    while (at < to && (shaped.widths[at] ?? 0) === 0) at++
    i = at - 1
  }
  return to
}
function tabsIn(
  shaped: ShapedText,
  paragraph: Paragraph,
  from: number,
  to: number,
  start: number,
  limit: number,
): ReadonlyMap<number, Tab> {
  const out = new Map<number, Tab>(),
    { text, widths } = shaped
  let x = start
  for (let i = from; i < to; i++) {
    if (text.charCodeAt(i) !== 9) {
      x += widths[i] ?? 0
      continue
    }
    const pinned = paragraph.marginTabs?.get(i),
      stop =
        pinned === undefined
          ? stopAfter(paragraph, x, limit)
          : {
              ...pinned,
              at: pinned.align === 'left' ? 0 : (limit + paragraph.right) / (pinned.align === 'center' ? 2 : 1),
            }
    let next = stop.at - x
    if (stop.align !== 'left') {
      let after = 0,
        beforePoint = 0,
        point = false
      for (let j = i + 1; j < to && text.charCodeAt(j) !== 9; j++) {
        after += widths[j] ?? 0
        if (
          /[.,]/.test(text.charAt(j)) &&
          stop.align === 'decimal' &&
          /\d/.test(text.charAt(j + 1)) &&
          text.charAt(j) === '.'
        )
          point = true
        if (!point) beforePoint += widths[j] ?? 0
      }
      next -= stop.align === 'right' ? after : stop.align === 'center' ? after / 2 : beforePoint
    }
    next = Math.max(0, next)
    out.set(i, { width: next, leader: stop.leader })
    x += next
  }
  return out
}
function stopAfter(paragraph: Paragraph, x: number, limit: number): TabStop {
  const own = paragraph.tabs.find((t) => t.at > x + 0.01),
    hanging = paragraph.left > x + 0.01 && paragraph.first < 0 ? paragraph.left : undefined
  if (own !== undefined && (hanging === undefined || own.at <= hanging)) return own
  if (hanging !== undefined) return { at: hanging, align: 'left' }
  const every = paragraph.tabEvery > 0 ? paragraph.tabEvery : 36,
    at = (Math.floor((x + 0.01) / every) + 1) * every
  return { at: at > limit && x < limit ? limit : at, align: 'left' }
}
