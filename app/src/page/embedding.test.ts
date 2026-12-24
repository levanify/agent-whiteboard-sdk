import { readFile } from 'node:fs/promises'
import { type BoardEdit, isRefusal, loadFonts } from '@agent-whiteboard/engine'
import { type BoardChange, type BoardHandle, MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { beforeAll, expect, test } from 'vitest'
import { lettering } from '../../../packages/react/src/editor/changes.ts'
import { others } from '../../../packages/react/src/editor/chosen.ts'
import { type SmallElement, smallPage } from './small-page.ts'

const folder = new URL('../../../packages/engine/fonts/', import.meta.url),
  fonts = await loadFonts(async (file) => new Uint8Array(await readFile(new URL(file, folder))))
const box = (id: string, x: number): BoardEdit => ({
  ...{ edit: 'addFrame', id: `b_${id}`, x, y: 0, width: 100, height: 60, label: id },
})
const settle = () => new Promise((done) => setTimeout(done, 20))
let root: SmallElement
/** The editor on a page of somebody else, with what that page asks of it. */
async function shown(asked: object = {}) {
  const { BoardEditor } = await import('@agent-whiteboard/react'),
    { createRoot } = await import('react-dom/client'),
    { flushSync } = await import('react-dom')
  const host = new MemoryBoard()
  expect(host.edit([box('a', 0), box('b', 200), box('c', 400)])).toBeUndefined()
  while (root.firstChild !== null) root.removeChild(root.firstChild)
  const place = root.ownerDocument as { readonly createElement: (tag: string) => SmallElement },
    under = place.createElement('div')
  root.appendChild(under)
  const page: { handle: BoardHandle | null } = { handle: null }
  const handle = (next: BoardHandle | null) => {
    page.handle = next
  }
  const view = createRoot(under as unknown as Element)
  flushSync(() => view.render(createElement(BoardEditor, { host, fonts, handle, ...asked })))
  await settle()
  return {
    ...{ host, under, view, flush: flushSync },
    handle: () => page.handle ?? expect.fail('The page got no handle'),
    names: () => under.all('button').map((one) => one.getAttribute('aria-label') ?? textOf(one)),
  }
}
function textOf(node: SmallElement): string {
  return [...node.childNodes]
    .map((child) => ('data' in child ? String(child.data) : textOf(child as SmallElement)))
    .join('')
}
beforeAll(() => {
  root = smallPage()
})

test('a page goes to a frame, chooses, zooms, takes a tool and gets a picture', async () => {
  const heard: string[][] = [],
    { handle, flush, under, view } = await shown({ onChosen: (ids: readonly string[]) => heard.push([...ids]) })
  flush(() => expect(handle().goTo('b_b')).toBe(true))
  expect(handle().chosen()).toEqual(['b_b'])
  expect(handle().goTo('b_none')).toBe(false)
  flush(() => handle().choose(['b_a', 'b_c', 'b_none']))
  expect(handle().chosen()).toEqual(['b_a', 'b_c'])
  expect(heard).toEqual([['b_b'], ['b_a', 'b_c']])
  flush(() => handle().zoom(2))
  const zoomed = () => under.all('button').some((one) => one.getAttribute('aria-label') === 'Zoom to 100%. Now 200%')
  expect(zoomed()).toBe(true)
  flush(() => handle().zoom('all'))
  expect(zoomed()).toBe(false)
  flush(() => handle().pick('hand'))
  expect(under.all('.ao-board-canvas')[0]?.getAttribute('data-pans')).toBe('yes')
  const picture = await handle().picture(['b_a'])
  expect(picture.type).toBe('image/svg+xml')
  expect(await picture.text()).toContain('<svg')
  await expect(handle().picture(['b_none'])).rejects.toThrow(/b_none|frame/)
  flush(() => view.unmount())
})

test('a page hears what is added, changed and deleted, and by nothing that is only looked at', async () => {
  const heard: BoardChange[] = [],
    { host, handle, flush, view } = await shown({ onChange: (change: BoardChange) => heard.push(change) })
  flush(() => handle().choose(['b_a']))
  expect(heard).toEqual([])
  flush(() => {
    host.edit([box('d', 600), { edit: 'moveFrame', id: 'b_a', x: 5, y: 5 }, { edit: 'deleteFrame', id: 'b_b' }])
  })
  expect(heard).toMatchObject([{ added: ['b_d'], changed: ['b_a'], deleted: ['b_b'] }])
  flush(() => view.unmount())
  host.edit([box('e', 800)])
  expect(heard.length).toBe(1)
})

test('a page can leave out tools and add buttons of its own', async () => {
  let pressed = 0
  const buttons = [{ id: 'save', says: 'Save to our files', run: () => pressed++ }],
    { names, under, view, flush } = await shown({ without: ['note', 'draw', 'present', 'panel'], buttons })
  expect(names()).toContain('Save to our files')
  expect(names()).toContain('Add text')
  for (const gone of ['Add a note', 'Draw with a pen', 'Present', 'Properties and comments'])
    expect(names()).not.toContain(gone)
  expect(under.all('button').some((one) => textOf(one) === 'Save to our files')).toBe(true)
  expect(pressed).toBe(0)
  flush(() => view.unmount())
})

test('a board for reading only has no tools that change it, and refuses changes, while its page can still make them', async () => {
  const { host, names, under, view, flush } = await shown({ isReadOnly: true, colours: 'dark' })
  expect(names()).not.toContain('Add text')
  expect(names()).toContain('Find')
  expect(under.all('.ao-board')[0]?.style['colorScheme']).toBe('dark')
  flush(() => {
    host.edit([box('d', 600)])
  })
  await settle()
  expect(under.all('[data-frame]').map((one) => one.getAttribute('data-frame'))).toContain('b_d')
  const { onlyReading } = await import('../../../packages/react/src/editor/board-handle.ts'),
    seen = onlyReading(host)
  expect(seen).toBe(onlyReading(host))
  expect(seen.view()).toBe(seen.view())
  expect(seen.edit([box('x', 0)], 'No')).toMatchObject({ refusal: { refused: 'not_allowed' } })
  flush(() => view.unmount())
})

test('the others are what is not chosen, and letters go up and down in steps', () => {
  const host = new MemoryBoard(),
    add = (...edits: readonly BoardEdit[]) => expect(host.edit(edits)).toBeUndefined()
  add(box('a', 0), box('b', 200), { edit: 'reparentFrame', id: 'b_b', parent: 'b_a' }, box('c', 400))
  const frames = [...host.view().reader.frames.values()].map((frame) => ({ ...frame, paint: null })),
    [a, , c] = frames
  type Frames = Parameters<typeof others>[1]
  const all = frames as unknown as Frames
  expect([...others(new Set(['b_c']), all, [])]).toEqual(['b_a'])
  // The one that holds what is chosen would choose it again.
  expect([...others(new Set(['b_b']), all, [])]).toEqual(['b_c'])
  if (a === undefined || c === undefined) throw new Error('Missing frames')
  for (const edit of lettering([a, c] as unknown as Frames, 1)) add(edit as BoardEdit)
  expect(host.view().reader.frames.get(c.id)?.style?.size).toBe(16)
  expect(isRefusal(host.view().reader)).toBe(false)
  expect(lettering([{ ...c, style: { size: 6 } }] as unknown as Frames, -1)).toEqual([])
})
