import { joinedRuns, plain, type WrittenRun } from '@agent-whiteboard/engine'
import type { Command, WorldFrame } from './frame-properties.tsx'

/** Between the words of a frame and the field in the page where somebody writes them. */
export type Look = Required<Pick<NonNullable<WorldFrame['style']>, 'bold' | 'italic'>> & {
  readonly underline: boolean
  readonly strike: boolean
}
export const lookOf = ({ style = plain }: Pick<WorldFrame, 'style'>): Look => ({
  bold: style.bold,
  italic: style.italic,
  underline: style.underline ?? false,
  strike: style.strike ?? false,
})
export const hasLooks = (runs: readonly WrittenRun[]): boolean =>
  runs.some(({ text: _text, ...parts }) => Object.keys(parts).length > 0)
/** The change that puts these words on the frame, or on a new note if it is gone. */
export function editFor(frame: WorldFrame, runs: readonly WrittenRun[], label: string, isGone: boolean): Command {
  if (isGone) return { edit: 'insertNotes', notes: [label], x: frame.x, y: frame.y }
  if (!hasLooks(runs) && frame.runs === undefined) return { edit: 'renameFrame', id: frame.id, label }
  return { edit: 'writeFrame', id: frame.id, runs: [...runs] }
}

/** One run as an element. Lines under and through a text cannot be taken off by a part of it, so each part has its own. */
export function partOf(run: WrittenRun, look: Look): HTMLElement {
  const part = document.createElement(run.link === undefined ? 'span' : 'a')
  if (run.link !== undefined) part.setAttribute('href', run.link)
  if (run.bold !== undefined) part.style.fontWeight = run.bold ? '700' : '400'
  if (run.italic !== undefined) part.style.fontStyle = run.italic ? 'italic' : 'normal'
  if (run.colour !== undefined) part.style.color = run.colour
  const lines = [
    (run.underline ?? look.underline) ? 'underline' : '',
    (run.strike ?? look.strike) ? 'line-through' : '',
  ].filter((line) => line !== '')
  if (lines.length > 0) part.style.textDecoration = lines.join(' ')
  part.textContent = run.text
  return part
}
const hexOf = (colour: string): string | undefined => {
  const numbers = colour.match(/\d+(?:\.\d+)?/g)?.slice(0, 3)
  if (/^#[0-9a-f]{6}$/i.test(colour)) return colour.toLowerCase()
  return numbers?.length === 3
    ? `#${numbers.map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')}`
    : undefined
}
/** What stands in the field, as runs that say only what differs from the style of the frame. */
export function runsIn(field: HTMLElement, look: Look): readonly WrittenRun[] {
  const runs: WrittenRun[] = []
  const walk = (node: Node): void => {
    if (node instanceof Text) {
      const parent = node.parentElement ?? field,
        css = getComputedStyle(parent)
      let link: string | undefined,
        colour: string | undefined,
        lines = ''
      for (let at: HTMLElement | null = parent; at !== null && at !== field; at = at.parentElement) {
        link ??= at.getAttribute('href') ?? undefined
        colour ??= hexOf(at.style.color)
        lines += ` ${at.style.textDecorationLine} ${at.tagName === 'U' ? 'underline' : ''} ${/^(?:S|STRIKE)$/.test(at.tagName) ? 'line-through' : ''}`
      }
      const bold = Number(css.fontWeight) >= 600,
        italic = css.fontStyle === 'italic',
        underline = lines.includes('underline'),
        strike = lines.includes('line-through')
      runs.push({
        text: node.data,
        ...(bold === look.bold ? {} : { bold }),
        ...(italic === look.italic ? {} : { italic }),
        // A link has a line under it anyway.
        ...(underline === look.underline || link !== undefined ? {} : { underline }),
        ...(strike === look.strike ? {} : { strike }),
        ...(colour === undefined ? {} : { colour }),
        ...(link === undefined ? {} : { link }),
      })
      return
    }
    if (node.nodeName === 'BR') runs.push({ text: '\n' })
    else {
      if (/^(?:DIV|P)$/.test(node.nodeName) && runs.length > 0 && !(runs.at(-1)?.text.endsWith('\n') ?? false))
        runs.push({ text: '\n' })
      for (const child of node.childNodes) walk(child)
    }
  }
  for (const child of field.childNodes) walk(child)
  let last: Node | null = field
  while (last?.lastChild != null) last = last.lastChild
  // The browser ends a text with a line break that only holds the cursor.
  if (last?.nodeName === 'BR') runs.pop()
  return joinedRuns(runs)
}
