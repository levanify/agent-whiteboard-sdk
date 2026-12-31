import { readFile } from 'node:fs/promises'
import { type BoardHandle, loadBoardFonts, MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { expect, test, vi } from 'vitest'
import { smallPage } from './small-page.ts'

const box = (id: string, x: number) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 200, height: 100, label: id, clip: true }) as const

test('the program of docs/developers.md, as version 0.8.0 had it, shows a board and moves the editor', async () => {
  const page = smallPage(),
    folder = new URL('../../../packages/engine/', import.meta.url)
  Object.assign(document, { fonts: { add: () => undefined } })
  vi.stubGlobal('FontFace', class {})
  vi.stubGlobal('fetch', async (path: string) => new Response(await readFile(new URL(`.${path}`, folder))))
  const { BoardEditor } = await import('@agent-whiteboard/react'),
    { createRoot } = await import('react-dom/client'),
    { flushSync } = await import('react-dom')
  const loading = loadBoardFonts()
  expect(loading).toBeInstanceOf(Promise)
  const fonts = await loading,
    host = new MemoryBoard(),
    under = (page.ownerDocument as { createElement: (tag: string) => typeof page }).createElement('div')
  page.appendChild(under)
  expect(host.edit([box('b_plan', 0), box('b_ship', 400)])).toBeUndefined()
  const board: { current: BoardHandle | null } = { current: null },
    view = createRoot(under as unknown as Element)
  flushSync(() => view.render(createElement(BoardEditor, { host, fonts, handle: board })))
  flushSync(() => expect(board.current?.goTo('b_plan')).toBe(true))
  flushSync(() => board.current?.choose(['b_plan', 'b_ship']))
  flushSync(() => board.current?.zoom('all'))
  flushSync(() => board.current?.pick('note'))
  expect(board.current?.chosen()).toEqual(['b_plan', 'b_ship'])
  const picture = board.current?.picture()
  expect(picture).toBeInstanceOf(Promise)
  expect(await (await picture)?.text()).toContain('<svg')
  flushSync(() => view.unmount())
  vi.unstubAllGlobals()
})
