import type { LiteElement } from 'mathjax-full/js/adaptors/lite/Element.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js'
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js'
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { type Six, times, transformIn } from './transform.ts'

/**
 * Sets LaTeX as plain outlines. Only formula.ts loads this, as it is large.
 *
 * What people write here may be hostile. The packages for links, HTML, styles, new macros and loading more are not
 * there, a formula has at most 2,000 letters and little nesting, and of what comes out only the outlines are read.
 */
type Step = readonly [letter: 'M' | 'L' | 'Q' | 'C' | 'Z', ...at: number[]]
export type Piece =
  | { readonly steps: readonly Step[] }
  /** A letter that the typesetter has no outline of, in the font of the program that shows it. */
  | { readonly text: string; readonly x: number; readonly y: number; readonly size: number; readonly italic: boolean }
/** In ems, from the top left. */
export interface Typeset {
  readonly width: number
  readonly height: number
  readonly pieces: readonly Piece[]
}
export interface Fault {
  readonly problem: string
}

const deepest = 40,
  largest = 1000,
  /** The width of a line in a table and the length of a dash in it, in thousandths of an em. */
  ruled = 70,
  dash = 140
const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const typesetter = mathjax.document('', {
  InputJax: new TeX({
    packages: ['base', 'ams', 'boldsymbol', 'braket', 'cancel'],
    maxMacros: 200,
    formatError: (_: unknown, error: Error) => {
      throw error
    },
  }),
  OutputJax: new SVG({ fontCache: 'none' }),
})

const refused: Readonly<Record<string, string>> = {
  tag: 'Write the number of a formula beside it. \\tag does not work here',
  label: 'Each formula stands alone here, so \\label does not work',
  ref: 'Each formula stands alone here, so \\ref does not work',
  eqref: 'Each formula stands alone here, so \\eqref does not work',
  mmlToken: '\\mmlToken does not work here',
}
function badSource(source: string): string | undefined {
  let depth = 0
  for (const [, command, sign] of source.matchAll(/\\([a-zA-Z]+|[^a-zA-Z])|([{}])/g)) {
    const isRefused = command !== undefined && Object.hasOwn(refused, command)
    if (isRefused) return refused[command]
    if (sign === '{' || command === 'left' || command === 'begin') depth++
    if (sign === '}' || command === 'right' || command === 'end') depth--
    if (depth > deepest) return 'This formula has too many parts inside each other. Split it into several'
  }
  return undefined
}
/** In words for somebody who does not know the typesetter. */
function said(message: string): string {
  const command = /^Undefined control sequence (\\.+)$/.exec(message)?.[1],
    block = /^Unknown environment '(.+)'$/.exec(message)?.[1]
  if (command !== undefined) return `${command.slice(0, 40)} is not a command that formulas know here`
  if (block !== undefined) return `\\begin{${block.slice(0, 40)}} is not a block that formulas know here`
  return message.slice(0, 200)
}

/** Lines at the outside of a formula go below each other, as they do in other programs. */
function inLines(source: string): string {
  if (!/\\\\/.test(source) || source.includes('\\begin')) return source
  const block = /(?<!\\)&/.test(source) ? 'aligned' : 'gathered'
  return `\\begin{${block}}${source}\\end{${block}}`
}
const known = new Map<string, Typeset | Fault>()
export function typeset(source: string): Typeset | Fault {
  const before = known.get(source)
  if (before !== undefined) return before
  const made = set(source)
  if (known.size >= 200) known.clear()
  known.set(source, made)
  return made
}
function set(source: string): Typeset | Fault {
  const problem = badSource(source)
  if (problem !== undefined) return { problem }
  let svg: LiteElement | undefined
  try {
    // The typesetter has accents and letters, but no letters with accents.
    svg = elements(
      typesetter.convert(
        inLines(source).replace(/\p{Script=Latin}/gu, (letter) => letter.normalize('NFD')),
        { display: true },
      ) as LiteElement,
    )[0]
  } catch (error) {
    // The typesetter throws both what is wrong in the source and, for one that is too deep, that the stack is full.
    return {
      problem:
        error instanceof RangeError
          ? 'This formula has too many parts inside each other. Split it into several'
          : said(String((error as { readonly message?: unknown } | null)?.message ?? error)),
    }
  }
  const [left = 0, top = 0, width = 0, height = 0] = numbers(svg?.attributes['viewBox'])
  if (svg === undefined || !(width > 0 && height > 0)) return { problem: 'This formula shows nothing' }
  if (width > largest * 1000 || height > largest * 1000) return { problem: 'This formula is too large' }
  const pieces: Piece[] = []
  for (const one of elements(svg)) draw(one, [0.001, 0, 0, 0.001, -left / 1000, -top / 1000], pieces, undefined)
  return pieces.length === 0
    ? { problem: 'This formula shows nothing' }
    : { width: width / 1000, height: height / 1000, pieces }
}

interface Cut {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
type Point = readonly [x: number, y: number]
const elements = (one: LiteElement): readonly LiteElement[] =>
  one.children.filter((child): child is LiteElement => 'children' in child)
const numbers = (value: unknown): readonly number[] =>
  (String(value ?? '').match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
const put = ([a, b, c, d, e, f]: Six, x: number, y: number): Point => [a * x + c * y + e, b * x + d * y + f]

function draw(one: LiteElement, from: Six, pieces: Piece[], cut: Cut | undefined): void {
  const { kind, attributes } = one,
    n = (name: string): number => Number(attributes[name] ?? 0),
    own = transformIn(attributes['transform'] as string | undefined),
    at = own === undefined ? from : times(from, own)
  const fill = (corners: readonly Point[]): void => {
    const [first, ...others] = corners.map(([x, y]) => put(at, x, y))
    if (first !== undefined) pieces.push({ steps: [['M', ...first], ...others.map((to): Step => ['L', ...to]), ['Z']] })
  }
  const bar = (x: number, y: number, width: number, height: number): void =>
    fill([
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ])
  if (kind === 'path') {
    const steps = stepsOf(String(attributes['d'] ?? '')),
      shown = cut === undefined ? moved(steps, at) : inside(moved(steps, at), cut)
    if (shown.length > 0) pieces.push({ steps: shown })
  } else if (kind === 'rect') {
    const { x, y, width, height } = { x: n('x'), y: n('y'), width: n('width'), height: n('height') },
      isFrame = attributes['data-frame'] !== undefined,
      wide = isFrame ? ruled : n('stroke-width')
    if (!isFrame && attributes['fill'] !== 'none') bar(x, y, width, height)
    else if (wide > 0) {
      const half = wide / 2
      bar(x - half, y - half, width + wide, wide)
      bar(x - half, y + height - half, width + wide, wide)
      bar(x - half, y + half, wide, height - wide)
      bar(x + width - half, y + half, wide, height - wide)
    }
  } else if (kind === 'line') {
    const [x1, y1, x2, y2] = [n('x1'), n('y1'), n('x2'), n('y2')],
      wide = n('stroke-width') || ruled,
      long = Math.hypot(x2 - x1, y2 - y1) || 1,
      isDashed = attributes['class'] === 'mjx-dashed',
      count = isDashed ? Math.max(1, Math.min(200, Math.round((long / dash + 1) / 2))) : 1,
      part = 1 / (2 * count - 1),
      x = (((y2 - y1) / long) * wide) / 2,
      y = (((x2 - x1) / long) * wide) / 2
    const along = (share: number): Point => [x1 + (x2 - x1) * share, y1 + (y2 - y1) * share]
    for (let i = 0; i < count; i++) {
      const [ax, ay] = along(2 * i * part),
        [bx, by] = along((2 * i + 1) * part)
      fill([
        [ax + x, ay - y],
        [bx + x, by - y],
        [bx - x, by + y],
        [ax - x, ay + y],
      ])
    }
  } else if (kind === 'text') {
    const text = one.children.map((child) => ('value' in child ? String(child.value) : '')).join(''),
      [x, y] = put(at, n('x'), n('y'))
    // Such letters stand upright whatever is around them.
    const size = Math.abs(at[3]) * (Number.parseFloat(String(attributes['font-size'] ?? '')) || 1000)
    if (text.trim() !== '') pieces.push({ text, x, y, size, italic: attributes['font-style'] === 'italic' })
  } else if (kind === 'svg') {
    // A window on a sign that is made longer, such as the middle of a tall bracket.
    const [left = 0, top = 0, width = 0, height = 0] = numbers(attributes['viewBox']),
      here = times(at, [1, 0, 0, 1, n('x') - left, n('y') - top]),
      a = put(here, left, top),
      b = put(here, left + width, top + height)
    const window = {
      left: Math.min(a[0], b[0]),
      top: Math.min(a[1], b[1]),
      right: Math.max(a[0], b[0]),
      bottom: Math.max(a[1], b[1]),
    }
    for (const child of elements(one)) draw(child, here, pieces, window)
  } else for (const child of elements(one)) draw(child, at, pieces, cut)
}

const sizes: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6 }
/** The outline of a letter without short forms. */
function stepsOf(d: string): readonly Step[] {
  const steps: Step[] = []
  let x = 0,
    y = 0,
    bend: Point | undefined
  for (const [, letter = '', rest] of d.matchAll(/([MLHVQTCZ])([^MLHVQTCZ]*)/g)) {
    if (letter === 'Z') steps.push(['Z'])
    const all = numbers(rest),
      size = sizes[letter] ?? 0
    for (let i = 0; size > 0 && i + size <= all.length; i += size) {
      const at = all.slice(i, i + size),
        [a = 0, b = 0] = at
      // A smooth curve goes on as the one before it ended.
      const turn: Point = letter === 'T' && bend !== undefined ? [2 * x - bend[0], 2 * y - bend[1]] : [x, y]
      const step: Step =
        letter === 'H'
          ? ['L', a, y]
          : letter === 'V'
            ? ['L', x, a]
            : letter === 'T'
              ? ['Q', ...turn, a, b]
              : [letter as 'M' | 'L' | 'Q' | 'C', ...at]
      bend = step[0] === 'Q' ? [step[1] ?? 0, step[2] ?? 0] : undefined
      x = step.at(-2) as number
      y = step.at(-1) as number
      steps.push(step)
    }
  }
  return steps
}
const moved = (steps: readonly Step[], at: Six): readonly Step[] =>
  steps.map(([letter, ...all]): Step => {
    const points = Array.from({ length: all.length / 2 }, (_, i) => put(at, all[2 * i] ?? 0, all[2 * i + 1] ?? 0))
    return [letter, ...points.flat()]
  })

/** What of an outline is in a window. Only signs that are made longer are cut, and those are straight there. */
function inside(steps: readonly Step[], cut: Cut): readonly Step[] {
  const parts: Point[][] = []
  for (const [letter, ...at] of steps) {
    const to: Point = [at.at(-2) ?? 0, at.at(-1) ?? 0],
      part = parts.at(-1)
    if (letter === 'M') parts.push([to])
    else if (letter === 'Q' && part !== undefined) {
      const [x, y] = part.at(-1) ?? to,
        [a = 0, b = 0] = at
      for (let i = 1; i <= 8; i++) {
        const t = i / 8,
          u = 1 - t
        part.push([u * u * x + 2 * u * t * a + t * t * to[0], u * u * y + 2 * u * t * b + t * t * to[1]])
      }
    } else if (letter !== 'Z') part?.push(to)
  }
  const sides: readonly (readonly [axis: 0 | 1, limit: number, sign: 1 | -1])[] = [
    [0, cut.left, 1],
    [0, cut.right, -1],
    [1, cut.top, 1],
    [1, cut.bottom, -1],
  ]
  return parts.flatMap((part): readonly Step[] => {
    let left: readonly Point[] = part
    for (const [axis, limit, sign] of sides)
      left = left.flatMap((to, i, all) => {
        const from = all.at(i - 1) ?? to,
          isIn = (point: Point): boolean => (point[axis] - limit) * sign >= 0
        if (isIn(from) === isIn(to)) return isIn(to) ? [to] : []
        const share = (limit - from[axis]) / (to[axis] - from[axis]),
          edge: Point = [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]
        return isIn(to) ? [edge, to] : [edge]
      })
    const [first, ...others] = left
    return first === undefined || others.length < 2
      ? []
      : [['M', ...first], ...others.map((to): Step => ['L', ...to]), ['Z']]
  })
}
