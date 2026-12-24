const same = (character: string, changed: string): string => (changed.length === character.length ? changed : character)
const each = (text: string, change: (character: string) => string): string => {
  let out = ''
  for (const character of text) out += same(character, change(character))
  return out
}
export const upper = (text: string): string => each(text, (c) => c.toUpperCase())
export const lower = (text: string): string => each(text, (c) => c.toLowerCase())
export function proper(text: string): string {
  let out = '',
    inWord = false
  for (const c of text) {
    const letter = /\p{L}/u.test(c)
    out += letter ? same(c, inWord ? c.toLowerCase() : c.toUpperCase()) : c
    inWord = letter
  }
  return out
}

const marks = ' !"#$%&()*,./:;?@[\\]^_`{|}~+<=>'
const joined: ReadonlyMap<string, string> = new Map([
  ['ß', 'ss'],
  ['æ', 'ae'],
  ['œ', 'oe'],
  ['ø', 'o'],
  ['đ', 'd'],
  ['ł', 'l'],
  ['þ', 'th'],
])
interface Weights {
  readonly main: readonly number[]
  readonly accents: string
  readonly folded: string
}

function weigh(text: string): Weights {
  const folded = lower(text),
    main: number[] = []
  let accents = ''
  for (const whole of folded) {
    for (const c of (joined.get(whole) ?? whole).normalize('NFD')) {
      const code = c.codePointAt(0) ?? 0
      if (code >= 0x300 && code <= 0x36f) {
        accents += `${main.length}:${c}`
        continue
      }
      if (c === "'" || c === '-') continue
      const mark = marks.indexOf(c)
      main.push(
        mark >= 0
          ? mark
          : code >= 48 && code <= 57
            ? 100 + code
            : code >= 97 && code <= 122
              ? 1000 + code
              : 10_000 + code,
      )
    }
  }
  return { main, accents, folded }
}
export function compareText(a: string, b: string): number {
  if (a === b) return 0
  const x = weigh(a),
    y = weigh(b)
  for (let i = 0; i < Math.min(x.main.length, y.main.length); i++) {
    const gap = (x.main[i] ?? 0) - (y.main[i] ?? 0)
    if (gap !== 0) return Math.sign(gap)
  }
  if (x.main.length !== y.main.length) return Math.sign(x.main.length - y.main.length)
  if (x.accents !== y.accents) return x.accents < y.accents ? -1 : 1
  if (x.folded === y.folded) return 0
  if (x.folded.length !== y.folded.length) return Math.sign(x.folded.length - y.folded.length)
  return x.folded < y.folded ? -1 : 1
}
export const sameText = (a: string, b: string): boolean => a === b || lower(a) === lower(b)
