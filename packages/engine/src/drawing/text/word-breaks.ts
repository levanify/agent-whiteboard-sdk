import { americanEnglish } from './english-patterns.data.ts'
import type { Paragraph } from './paragraph.ts'
import type { ShapedText } from './shape-paragraph.ts'

function weights(pattern: string): readonly [string, readonly number[]] {
  let letters = ''
  const values = [0]
  for (const c of pattern) {
    if (c >= '0' && c <= '9') values[letters.length] = Number(c)
    else {
      letters += c
      values.push(0)
    }
  }
  return [letters, values]
}
const patterns: ReadonlyMap<string, readonly number[]> = new Map(americanEnglish.patterns.split(' ').map(weights))
function exception(value: string): readonly [string, readonly number[]] {
  const parts = value.toLowerCase().split('-')
  let at = 0
  const positions = parts.slice(0, -1).map((part) => {
    at += part.length
    return at
  })
  return [parts.join(''), positions]
}
const standard: ReadonlyMap<string, readonly number[]> = new Map(americanEnglish.exceptions.split(' ').map(exception))

function candidates(word: string): readonly number[] {
  const override = standard.get(word)
  if (override !== undefined) return override
  const padded = '.' + word + '.',
    scores = new Uint8Array(padded.length + 1)
  for (let i = 0; i < padded.length; i++) {
    for (let j = i + 1; j <= Math.min(i + 9, padded.length); j++) {
      const found = patterns.get(padded.slice(i, j))
      if (found !== undefined)
        found.forEach((weight, offset) => {
          scores[i + offset] = Math.max(scores[i + offset] ?? 0, weight)
        })
    }
  }
  const result: number[] = []
  for (let i = 2; i <= word.length - 3; i++) if ((scores[i + 1] ?? 0) % 2 === 1) result.push(i)
  return result
}

export function wordBreaks(
  shaped: ShapedText,
  settings: NonNullable<Paragraph['hyphenation']>,
): ReadonlyMap<number, number> {
  const overrides = new Map(settings.exceptions.map(exception)),
    result = new Map<number, number>()
  const { text, items, widths } = shaped
  let first = 0
  for (const token of text.matchAll(/[\p{L}\p{M}\p{N}_\u00ad]+/gu)) {
    const word = token[0]
    if (!/^[A-Za-z]{5,}$/.test(word)) continue
    const start = token.index,
      end = start + word.length
    while (first < items.length && (items[first]?.to ?? 0) <= start) first++
    let eligible = true
    for (let index = first; index < items.length; index++) {
      const item = items[index]
      if (item === undefined || item.from >= end) break
      const language = item.run.language
      if (
        item.level % 2 !== 0 ||
        item.run.box !== undefined ||
        (language !== undefined && language.toLowerCase() !== settings.language.toLowerCase())
      ) {
        eligible = false
        break
      }
    }
    if (!eligible) continue
    const key = word.toLowerCase()
    let index = first
    for (const position of overrides.get(key) ?? candidates(key)) {
      const offset = start + position
      if (position < 2 || end - offset < 3 || (widths[offset] ?? 0) === 0) continue
      while (index < items.length && (items[index]?.to ?? 0) < offset) index++
      const item = items[index]
      if (item !== undefined && item.from < offset)
        result.set(offset, item.face.advanceOf(item.face.glyphOf(45)) * item.size)
    }
  }
  return result
}
