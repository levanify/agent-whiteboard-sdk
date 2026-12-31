import { readFile } from 'node:fs/promises'
import { type BoardEdit, loadFonts } from '@agent-whiteboard/engine'
import { type BoardHandle, MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { expect } from 'vitest'
import { type SmallElement, smallPage } from './small-page.ts'

const folder = new URL('../../../packages/engine/fonts/', import.meta.url),
  fonts = await loadFonts(async (file) => new Uint8Array(await readFile(new URL(file, folder))))
export const smallBox = (id: string, x: number, more: object = {}): BoardEdit => ({
  ...{ edit: 'addFrame', id: `b_${id}`, x, y: 0, width: 100, height: 60, label: id },
  ...more,
})
export const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 20))
export function textOf(node: SmallElement): string {
  return [...node.childNodes]
    .map((child) => ('data' in child ? String(child.data) : textOf(child as SmallElement)))
    .join('')
}
const failed: unknown[] = []
/** What went wrong in the editor since the last time somebody asked. */
export const failures = (): readonly unknown[] => failed.splice(0)
const root = smallPage()
Object.assign(globalThis, { reportError: (error: unknown) => failed.push(error) })
const place = root.ownerDocument as { readonly createElement: (tag: string) => SmallElement }

/** The editor in a small page, with a board of its own, and what a person and the page around it can do with it. */
export async function shownEditor(
  asked: object = {},
  edits: readonly BoardEdit[] = [smallBox('a', 0), smallBox('b', 200), smallBox('c', 400)],
) {
  const { BoardEditor } = await import('@agent-whiteboard/react'),
    { createRoot } = await import('react-dom/client'),
    { flushSync } = await import('react-dom')
  const host = new MemoryBoard()
  if (edits.length > 0) expect(host.edit(edits)).toBeUndefined()
  const under = place.createElement('div')
  root.appendChild(under)
  const page: { handle: BoardHandle | null } = { handle: null }
  const handle = (next: BoardHandle | null) => {
    page.handle = next
  }
  const view = createRoot(under as unknown as Element, {
    onUncaughtError: (error) => {
      failed.push(error)
    },
  })
  const show = (more: object = {}) =>
    flushSync(() => view.render(createElement(BoardEditor, { host, fonts, handle, ...asked, ...more })))
  show()
  await settle()
  const one = (selector: string): SmallElement => under.all(selector)[0] ?? expect.fail(`Nothing here is ${selector}`)
  const canvas = () => one('.ao-board-canvas')
  /** What React hears of an event. It listens at the root. */
  const fire = (type: string, target: SmallElement, more: object = {}): boolean => {
    let isPrevented = false
    const event = {
      ...{ type, target, timeStamp: performance.now(), detail: 1, button: 0, pointerId: 1 },
      ...{ pointerType: 'mouse', isPrimary: true, isTrusted: true, clientX: 0, clientY: 0 },
      preventDefault: () => {
        isPrevented = true
      },
      stopPropagation: () => undefined,
      ...more,
    }
    flushSync(() => {
      for (const phase of ['/capture', '']) for (const go of under.listeners.get(type + phase) ?? []) go(event)
      // Some events do not rise, so React listens to them where they happen.
      for (const go of target.listeners.get(type) ?? []) go(event)
    })
    return isPrevented
  }
  const named = (name: string): SmallElement | undefined =>
    under.all('button').find((button) => (button.getAttribute('aria-label') ?? textOf(button)) === name)
  return {
    ...{ host, under, view, show, flush: flushSync, one, canvas, fire, named },
    handle: () => page.handle ?? expect.fail(`The editor is gone: ${failed.join()}`),
    names: () => under.all('button').map((button) => button.getAttribute('aria-label') ?? textOf(button)),
    press: (key: string, more: object = {}, target = canvas()) =>
      fire('keydown', target, {
        ...{ key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false },
        ...more,
      }),
    click: (name: string) => fire('click', named(name) ?? expect.fail(`No button is called ${name}`)),
    alert: () => under.all('.ao-wrong').map(textOf)[0],
    frame: (id: string) =>
      under.all('[data-frame]').find((one) => one.getAttribute('data-frame') === id) ??
      expect.fail(`${id} is not drawn`),
    close: () => flushSync(() => view.unmount()),
  }
}
