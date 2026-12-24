import { type BoardEdit, isRefusal, scene, viewport } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { Tabs } from '../../../packages/react/src/controls/tabs.tsx'
import { ConnectorLayer } from '../../../packages/react/src/editor/connectors.tsx'
import { Outline } from '../../../packages/react/src/editor/outline.tsx'
import { Palette } from '../../../packages/react/src/editor/palette.tsx'
import { telling } from '../../../packages/react/src/editor/telling.ts'

const nothing = () => {}
/** Everything with one role, as its name and what else a screen reader hears of it. */
function withRole(role: string, page: ReactElement): readonly Readonly<Record<string, string>>[] {
  return [...renderToStaticMarkup(page).matchAll(/<\w+((?: [\w-]+="[^"]*")*)[^>]*>([^<]*)/g)]
    .map(
      ([, all = '', words = '']): Record<string, string> => ({
        words,
        ...Object.fromEntries([...all.matchAll(/ ([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
      }),
    )
    .filter((one) => one['role'] === role)
}
function board() {
  const host = new MemoryBoard()
  const box = (id: string, label: string, x: number) =>
    ({ edit: 'addFrame', id, x, y: 0, width: 100, height: 100, label, clip: true }) satisfies BoardEdit
  host.edit([
    box('b_a', 'Plan', 0),
    box('b_b', 'Build', 300),
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_a' }, to: { id: 'b_b' }, label: 'then' },
    { edit: 'connectFrames', id: 'e_2', from: { x: 0, y: 300 }, to: { x: 90, y: 300 } },
  ])
  const { reader } = host.view(),
    frames = scene(reader),
    edges = [...reader.edges.values()]
  return { frames, edges, tell: telling(frames, edges) }
}

/** The lines of that board, where only this one is chosen. */
function linesWith(chosen: string) {
  const { frames, edges, tell } = board(),
    view = viewport({ width: 800, height: 600, zoom: 1, center: { x: 200, y: 100 } })
  if (isRefusal(view)) throw new Error(view.message)
  return createElement(ConnectorLayer, {
    frames,
    edges,
    viewport: view,
    revision: 0,
    chosen: new Set([chosen]),
    blocked: new Set<string>(),
    omitted: new Set<string>(),
    begin: () => false,
    nameOf: tell.line,
    select: nothing,
    writing: undefined,
    write: nothing,
    can: () => true,
    send: () => true,
  })
}
test('a line is a button that is called by what it runs between, and says whether it is chosen', () => {
  const lines = withRole('button', linesWith('e_2'))
  expect(lines.map((line) => [line['aria-label'], line['aria-pressed'], line['tabindex']])).toEqual([
    ['then, line from Plan to Build', 'false', '0'],
    ['Line from an empty place to an empty place', 'true', '0'],
  ])
})
test('the label of the chosen line can be held where another line lies over it', () => {
  const overAllLines = (chosen: string) =>
    renderToStaticMarkup(linesWith(chosen)).split('data-line="e_2"')[1]?.includes('data-grip="label"')
  expect(overAllLines('e_1')).toBe(true)
  expect(overAllLines('e_2')).toBe(false)
})
test('the outline says what each row is, which one of how many, and what hangs on it', () => {
  const { frames, edges, tell } = board()
  const rows = withRole(
    'treeitem',
    createElement(Outline, {
      frames,
      edges,
      tell,
      blocked: new Set<string>(),
      chosen: 'b_b',
      all: new Set(['b_b']),
      select: nothing,
      toggle: nothing,
      can: () => true,
      send: () => true,
      tab: 'outline',
      show: nothing,
    }),
  )
  expect(rows.map((row) => [row['aria-label'], row['aria-description'], row['aria-selected']])).toEqual([
    ['Plan, frame', '1 line: to Build (then)', 'false'],
    ['Build, frame', '1 line: from Plan (then)', 'true'],
    ['Line from an empty place to an empty place', undefined, 'false'],
  ])
  expect(rows.map((row) => `${row['aria-posinset']} of ${row['aria-setsize']}`)).toEqual(['1 of 3', '2 of 3', '3 of 3'])
})
test('of several tabs only the open one is a stop for the Tab key', () => {
  const tabs = createElement(Tabs<'all' | 'mine'>, {
    says: 'What to show',
    panel: 'list',
    tabs: [
      ['all', 'All'],
      ['mine', 'Mine'],
    ],
    on: 'mine',
    show: nothing,
  })
  expect(withRole('tablist', tabs)).toMatchObject([{ 'aria-label': 'What to show' }])
  expect(withRole('tab', tabs)).toMatchObject([
    { words: 'All', 'aria-selected': 'false', tabindex: '-1', 'aria-controls': 'list' },
    { words: 'Mine', 'aria-selected': 'true', tabindex: '0', 'aria-controls': 'list' },
  ])
})
test('a list to find something in points at the choice that Enter takes, and says when there is none', () => {
  const palette = (choices: readonly { readonly id: string; readonly says: string; readonly run: () => void }[]) =>
    createElement(Palette, {
      asks: 'Connect it to',
      list: 'Frames',
      none: 'No other frame has this name.',
      choices,
      close: nothing,
    })
  const page = palette([{ id: 'b_a', says: 'Plan, frame', run: nothing }]),
    [option] = withRole('option', page)
  expect(option).toMatchObject({ 'aria-selected': 'true' })
  expect(withRole('combobox', page)).toMatchObject([
    { 'aria-label': 'Connect it to', 'aria-activedescendant': option?.['id'] },
  ])
  expect(withRole('status', palette([]))).toMatchObject([{ words: 'No other frame has this name.' }])
})
