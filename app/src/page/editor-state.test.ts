import type { BoardEdit } from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { failures, settle, shownEditor, smallBox, textOf } from './small-editor.testing.ts'
import type { SmallElement } from './small-page.ts'

const ctrl = { ctrlKey: true },
  shift = { shiftKey: true }
type Shown = Awaited<ReturnType<typeof shownEditor>>
const isOut = ({ named }: Shown, tool: string): boolean => named(tool)?.getAttribute('aria-pressed') === 'true'
const tab = ({ under }: Shown): string | undefined =>
  under
    .all('button')
    .filter((one) => one.getAttribute('role') === 'tab' && one.getAttribute('aria-selected') === 'true')
    .map(textOf)[0]
const count = ({ under }: Shown, selector: string): number => under.all(selector).length
const frames = ({ host }: Shown): number => host.view().reader.frames.size
/** Writes in the field on the board, as a browser would. */
function writes(shown: Shown, words: string): SmallElement {
  const field = shown.one('.ao-board-writing')
  while (field.firstChild !== null) field.removeChild(field.firstChild)
  const page = field.ownerDocument as { readonly createTextNode: (text: string) => SmallElement }
  field.append(page.createTextNode(words))
  return field
}
const table: BoardEdit[] = [
  smallBox('t', 0, { width: 200, height: 120 }),
  {
    ...{ edit: 'setBoardTable', id: 'b_t', columns: [{ id: 'c_1', label: 'A', width: 200 }] },
    rows: [{ id: 'r_1', height: 28, cells: ['one'] }],
  },
  smallBox('a', 400),
]
afterEach(() => {
  expect(failures()).toEqual([])
})

test('Escape leaves one thing at a time: a presentation, finding, a tool, and then the choice', async () => {
  const editor = await shownEditor()
  editor.flush(() => editor.handle().choose(['b_a']))
  editor.press('n')
  editor.press('f', ctrl)
  // Finding puts the tool away.
  expect([count(editor, '.ao-find'), isOut(editor, 'Add a note')]).toEqual([1, false])
  editor.press('n')
  editor.press('Escape')
  expect([count(editor, '.ao-find'), isOut(editor, 'Add a note')]).toEqual([0, true])
  editor.press('Escape')
  expect([isOut(editor, 'Add a note'), isOut(editor, 'Select')]).toEqual([false, true])
  expect(editor.handle().chosen()).toEqual(['b_a'])
  editor.press('Escape')
  expect(editor.handle().chosen()).toEqual([])
  editor.close()
})
test('presenting puts the choice, the tool and what is open away, and Escape comes back to the board', async () => {
  const editor = await shownEditor()
  editor.flush(() => editor.handle().choose(['b_a']))
  editor.press('f', ctrl)
  editor.press('n')
  editor.press('Enter', ctrl)
  expect(editor.handle().chosen()).toEqual([])
  expect([count(editor, '.ao-find'), count(editor, '.ao-panel'), count(editor, '.ao-line-pad')]).toEqual([0, 0, 0])
  // Letters take no tool while somebody presents.
  editor.press('n')
  editor.press('Escape')
  expect([count(editor, '.ao-panel'), isOut(editor, 'Select')]).toEqual([1, true])
  editor.close()
})
test('a tool goes away once it was used, unless tools stay', async () => {
  const editor = await shownEditor()
  editor.press('r')
  expect(count(editor, '.ao-line-pad')).toBe(1)
  editor.press('Enter')
  expect([frames(editor), isOut(editor, 'Select'), count(editor, '.ao-board-writing')]).toEqual([4, true, 1])
  editor.press('Escape', {}, editor.one('.ao-board-writing'))
  expect(count(editor, '.ao-board-writing')).toBe(0)
  editor.press('q')
  editor.press('r')
  editor.press('Enter')
  editor.press('Escape', {}, editor.one('.ao-board-writing'))
  expect([frames(editor), isOut(editor, 'Add a box')]).toEqual([5, true])
  editor.press('Enter')
  expect(frames(editor)).toBe(6)
  editor.close()
})
test('what was just added is chosen, shown in the panel and written on', async () => {
  const editor = await shownEditor()
  editor.click('Comments')
  expect(tab(editor)).toBe('Comments')
  editor.press('r')
  editor.press('Enter')
  const [id] = editor.handle().chosen()
  expect([tab(editor), frames(editor), editor.handle().chosen().length]).toEqual(['Properties', 4, 1])
  editor.press('Enter', {}, writes(editor, 'Its words'))
  expect(editor.host.view().reader.frames.get(id as never)?.label).toBe('Its words')
  // A table is not written on as a whole.
  editor.click('Table')
  editor.press('Enter')
  expect([frames(editor), count(editor, '.ao-board-writing')]).toEqual([5, 0])
  editor.close()
})
test('with a finger the board comes near enough to read what is written, also from far away', async () => {
  const { matchMedia } = globalThis
  Object.assign(globalThis, {
    matchMedia: (asked: string) => ({ ...matchMedia(asked), matches: asked === '(pointer: coarse)' }),
  })
  try {
    const editor = await shownEditor(),
      percent = () =>
        editor.under
          .all('button')
          .map(textOf)
          .find((text) => /^\d+%$/.test(text))
    for (const tool of ['t', 'r']) {
      editor.flush(() => editor.handle().zoom(0.2))
      expect(percent()).toBe('20%')
      editor.press(tool)
      editor.press('Enter')
      // The letters are 16 pixels large, and the board comes no nearer than that.
      expect([tool, percent()]).toEqual([tool, tool === 't' ? '89%' : '114%'])
      editor.press('Escape', {}, editor.one('.ao-board-writing'))
    }
    editor.close()
  } finally {
    Object.assign(globalThis, { matchMedia })
  }
})
test('a new text is on the board only once it has words', async () => {
  const editor = await shownEditor()
  editor.press('t')
  editor.press('Enter')
  expect([frames(editor), count(editor, '.ao-board-writing'), editor.handle().chosen().length]).toEqual([3, 1, 0])
  editor.press('Escape', {}, editor.one('.ao-board-writing'))
  expect([frames(editor), count(editor, '.ao-board-writing')]).toEqual([3, 0])
  editor.press('t')
  editor.press('Enter')
  editor.press('Enter', {}, writes(editor, 'Now with words'))
  expect([frames(editor), editor.handle().chosen().length]).toEqual([4, 1])
  editor.close()
})
test('words stay when somebody else deletes what they are written on, and go on a new note', async () => {
  const editor = await shownEditor()
  editor.fire('pointerdown', editor.frame('b_a'))
  editor.fire('pointerup', editor.canvas())
  editor.press('Enter')
  expect(count(editor, '.ao-board-writing')).toBe(1)
  const field = writes(editor, 'Mine')
  editor.flush(() => {
    editor.host.edit([{ edit: 'deleteFrame', id: 'b_a' }])
  })
  expect(editor.one('.ao-board-writing')).toBe(field)
  editor.press('Enter', {}, field)
  expect(editor.alert()).toContain('Somebody else deleted this')
  editor.press('Enter', {}, field)
  expect(count(editor, '.ao-board-writing')).toBe(0)
  expect([...editor.host.view().reader.frames.values()].map(({ label }) => label)).toEqual(['b', 'c', 'Mine'])
  editor.close()
})
test('the same refusal twice is told twice, and the next choice or change takes it away', async () => {
  const editor = await shownEditor()
  const { edit } = editor.host
  const failure = { refusal: { refused: 'locked', message: 'It is locked', id: 'b_a' } }
  const refuses = (is: boolean) => Object.assign(editor.host, { edit: is ? () => failure : edit })
  editor.flush(() => editor.handle().choose(['b_a']))
  refuses(true)
  editor.press('Delete')
  const first = editor.one('.ao-wrong')
  editor.press('Delete')
  const second = editor.one('.ao-wrong')
  expect(second).not.toBe(first)
  expect([textOf(second), editor.handle().chosen()]).toEqual([textOf(first), ['b_a']])
  editor.flush(() => editor.handle().choose(['b_b']))
  expect(editor.alert()).toBeUndefined()
  editor.press('Delete')
  expect(editor.alert()).toBe(textOf(first))
  refuses(false)
  editor.press('Delete')
  expect([editor.alert(), editor.handle().chosen(), frames(editor)]).toEqual([undefined, [], 2])
  editor.close()
})
test('the panel opens where it is asked for, and the outline closes with the key that opened it', async () => {
  const editor = await shownEditor()
  expect(tab(editor)).toBe('Properties')
  editor.press('o', shift)
  expect(tab(editor)).toBe('Outline')
  editor.press('o', shift)
  expect(count(editor, '.ao-panel')).toBe(0)
  editor.press('c')
  expect(tab(editor)).toBe('Comments')
  editor.press('o', shift)
  expect(tab(editor)).toBe('Outline')
  editor.click('Properties and comments')
  expect(count(editor, '.ao-panel')).toBe(0)
  editor.click('Properties and comments')
  expect(tab(editor)).toBe('Outline')
  editor.close()
})
test('the menu is for what is under the pointer, and leaves a larger choice as it is', async () => {
  const editor = await shownEditor()
  const opens = (target: SmallElement, clientX: number, pointerType = 'mouse') =>
    editor.fire('contextmenu', target, { clientX, clientY: 20, pointerType })
  // The list of what can be inserted is a menu too.
  const before = count(editor, '.ao-board-menu')
  expect(opens(editor.frame('b_a'), 10)).toBe(true)
  expect([editor.handle().chosen(), count(editor, '.ao-board-menu')]).toEqual([['b_a'], before + 1])
  editor.flush(() => editor.handle().choose(['b_a', 'b_b']))
  opens(editor.frame('b_b'), 20)
  expect(editor.handle().chosen()).toEqual(['b_a', 'b_b'])
  opens(editor.frame('b_c'), 30)
  expect(editor.handle().chosen()).toEqual(['b_c'])
  // The menu key opens it for what is chosen.
  opens(editor.canvas(), 0, '')
  expect(editor.handle().chosen()).toEqual(['b_c'])
  opens(editor.canvas(), 40)
  expect([editor.handle().chosen(), count(editor, '.ao-board-menu')]).toEqual([[], before + 1])
  editor.close()
})
test('a comment from the menu gets a pin where the menu was opened, and one from the keys gets none', async () => {
  const editor = await shownEditor()
  const pin = () => editor.under.all('.ao-board-pin').filter((one) => one.getAttribute('data-draft') === 'yes').length
  editor.fire('contextmenu', editor.canvas(), { clientX: 300, clientY: 200 })
  const here = editor.under.all('button').find((one) => textOf(one).startsWith('Comment here'))
  editor.fire('click', here ?? expect.fail('The menu has no comment'))
  expect([tab(editor), pin()]).toEqual(['Comments', 1])
  editor.press('c')
  expect(pin()).toBe(0)
  editor.close()
})
test('a double click on the board adds a note there, and one on a frame writes on it', async () => {
  const editor = await shownEditor()
  editor.fire('pointerdown', editor.canvas(), { clientX: 5, clientY: 5 })
  editor.fire('pointerup', editor.canvas(), { clientX: 5, clientY: 5 })
  editor.fire('dblclick', editor.canvas(), { clientX: 5, clientY: 5 })
  expect([frames(editor), count(editor, '.ao-board-writing')]).toEqual([4, 1])
  editor.press('Escape', {}, editor.one('.ao-board-writing'))
  editor.fire('pointerdown', editor.frame('b_b'))
  editor.fire('pointerup', editor.canvas())
  editor.fire('dblclick', editor.frame('b_b'))
  expect([frames(editor), editor.handle().chosen(), count(editor, '.ao-board-writing')]).toEqual([4, ['b_b'], 1])
  editor.close()
})
test('the cells of a table are chosen only while the table is', async () => {
  const editor = await shownEditor({}, table)
  editor.flush(() => editor.handle().choose(['b_t']))
  expect(count(editor, '.ao-table-field')).toBe(0)
  editor.press('Enter')
  expect(count(editor, '.ao-table-field')).toBe(1)
  editor.flush(() => editor.handle().choose(['b_t', 'b_a']))
  editor.flush(() => editor.handle().choose(['b_t']))
  expect(count(editor, '.ao-table-field')).toBe(1)
  editor.flush(() => editor.handle().choose(['b_a']))
  editor.flush(() => editor.handle().choose(['b_t']))
  expect(count(editor, '.ao-table-field')).toBe(0)
  editor.close()
})
test('the board moves by hand while the space bar is down, and stops when the editor loses the keys', async () => {
  const editor = await shownEditor(),
    pans = () => editor.canvas().getAttribute('data-pans')
  editor.press(' ')
  expect(pans()).toBe('yes')
  editor.fire('keyup', editor.canvas(), { key: ' ' })
  expect(pans()).toBe('no')
  editor.press(' ')
  editor.fire('focusout', editor.canvas())
  expect(pans()).toBe('no')
  editor.close()
})
test('a link to something that is gone says so, and the next link starts from the beginning', async () => {
  const editor = await shownEditor(),
    { host } = editor,
    { reader } = host.view(),
    here = host.view.bind(host)
  const follow = (place: string, turn: number) => {
    let was = here(),
      seen = { ...was, goTo: { place, turn } }
    const view = () => {
      if (here() !== was) {
        was = here()
        seen = { ...was, goTo: { place, turn } }
      }
      return seen
    }
    Object.assign(host, { view })
    editor.flush(() => {
      host.edit([{ edit: 'renameFrame', id: 'b_c', label: `c ${turn}` }])
    })
  }
  editor.press('n')
  follow('b_gone', 1)
  expect(editor.alert()).toBe('What this link leads to is no longer on the board')
  expect([isOut(editor, 'Add a note'), reader.frames.size]).toEqual([false, 3])
  editor.press('n')
  follow('b_b', 2)
  expect([editor.alert(), editor.handle().chosen(), isOut(editor, 'Add a note')]).toEqual([undefined, ['b_b'], false])
  editor.close()
})
test('two editors on one page have a tool, a choice and a panel each, and keep them when the page draws them again', async () => {
  const [one, other] = [await shownEditor(), await shownEditor()]
  one.press('n')
  one.flush(() => one.handle().choose(['b_a']))
  other.press('o', shift)
  expect([isOut(one, 'Add a note'), isOut(other, 'Add a note')]).toEqual([true, false])
  expect([one.handle().chosen(), other.handle().chosen()]).toEqual([['b_a'], []])
  expect([tab(one), tab(other)]).toEqual(['Properties', 'Outline'])
  one.show({ colours: 'dark' })
  await settle()
  expect([isOut(one, 'Add a note'), one.handle().chosen()]).toEqual([true, ['b_a']])
  one.close()
  expect(tab(other)).toBe('Outline')
  other.close()
})
test('the grid, the map, the shortcuts and the list of actions open and close', async () => {
  const editor = await shownEditor(),
    first = count(editor, '.ao-board')
  expect(first).toBe(1)
  const grid = () => editor.named('Snap to the grid')?.getAttribute('aria-pressed')
  expect(grid()).toBe('false')
  editor.press("'", ctrl)
  expect(grid()).toBe('true')
  const map = () => editor.one('.ao-board').hasAttribute('data-map')
  const was = map()
  editor.press('m')
  expect(map()).toBe(!was)
  editor.press('k', ctrl)
  expect(count(editor, 'dialog')).toBe(1)
  editor.fire('close', editor.one('dialog'))
  expect(count(editor, 'dialog')).toBe(0)
  editor.press('?', shift)
  expect(count(editor, 'dialog')).toBe(1)
  editor.close()
})
