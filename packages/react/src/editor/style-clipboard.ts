import { plain, type StyleSet } from '@agent-whiteboard/engine'
import { Followers } from '../controls/hooks/use-part.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

/** How a frame looks, without its shape and its turn. */
export function copyStyle({ style = plain }: Pick<WorldFrame, 'style'>): StyleSet {
  const { fill, colour, size, bold, italic } = style
  return {
    fill,
    colour,
    size,
    bold,
    italic,
    underline: style.underline ?? null,
    strike: style.strike ?? null,
    font: style.font ?? null,
    align: style.align ?? null,
    verticalAlign: style.verticalAlign ?? null,
    list: style.list ?? null,
    borderColour: style.borderColour ?? null,
    accent: style.accent ?? null,
    borderWidth: style.borderWidth ?? null,
    dash: style.dash ?? null,
    opacity: style.opacity ?? null,
  }
}
export const pasteStyle = (set: StyleSet, ids: readonly string[]): readonly Command[] =>
  ids.length === 0 ? [] : [{ edit: 'restyleFrames', ids: [...ids], set }]

/** The style that was copied last, for the panel and the shortcuts of every board on this page. */
class StyleClipboard extends Followers {
  #held: StyleSet | undefined
  readonly held = (): StyleSet | undefined => this.#held
  readonly keep = (set: StyleSet): void => {
    this.#held = set
    this.tell('style')
  }
}
export const styleClipboard = new StyleClipboard()
