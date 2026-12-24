import type { Mark } from '@agent-whiteboard/engine'
import { createElement, type ReactNode } from 'react'
import { onCanvas } from './on-canvas.ts'

const inReact = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
const colours = new Set(['fill', 'stroke'])
/** `onto` is for marks on the canvas itself, with nothing filled under them. */
export function Marks({
  marks,
  onto = false,
}: {
  readonly marks: readonly Mark[]
  readonly onto?: boolean
}): ReactNode {
  const said = (isOnto: boolean, name: string, value: string | number) =>
    isOnto && colours.has(name) && String(value).startsWith('#') ? onCanvas(String(value)) : value
  return marks.map(({ tag, at, text, isOutside = onto }, key) =>
    createElement(
      tag,
      {
        key,
        ...Object.fromEntries(Object.entries(at).map(([name, value]) => [inReact(name), said(isOutside, name, value)])),
      },
      text,
    ),
  )
}
