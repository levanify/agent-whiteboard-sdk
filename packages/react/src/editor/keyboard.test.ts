import { type BoardEdit, scene } from '@agent-whiteboard/engine'
import type { KeyboardEvent } from 'react'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { boardActions, type Doing } from './board-actions.ts'
import { type Chosen, picked } from './chosen.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { pressing } from './keyboard.ts'
import { isKind } from './steps.ts'
import type { Tool } from './tools.ts'

const none = () => {}
class Thing {
  readonly id: string
  constructor(id = 'canvas') {
    this.id = id
  }
  readonly dataset = {}
  readonly tagName = 'DIV'
  readonly isContentEditable = false
  closest() {
    return null
  }
  matches() {
    return false
  }
}
class Field extends Thing {
  readonly value: string
  override readonly dataset = { was: '40' }
  constructor(value: string) {
    super('field')
    this.value = value
  }
  override closest() {
    return this as never
  }
}
beforeAll(() => {
  vi.stubGlobal('HTMLInputElement', Field)
  vi.stubGlobal('HTMLElement', Thing)
  vi.stubGlobal('Element', Thing)
  vi.stubGlobal('SVGElement', class {})
})
afterAll(() => void vi.unstubAllGlobals())

const box = (id: string, x: number, y: number) =>
  ({ edit: 'addFrame', id, x, y, width: 100, height: 100, label: id, clip: true }) satisfies BoardEdit
/** Two frames next to each other, a third below with one inside, and two lines from the first. */
function keyboard(role: 'editor' | 'commenter' = 'editor') {
  const board = new MemoryBoard()
  const send: Controls['send'] = (edits) => board.edit(edits) === undefined
  send(
    [
      box('b_inside', 20, 520),
      box('b_below', 0, 500),
      { edit: 'reparentFrame', id: 'b_inside', parent: 'b_below' },
      box('b_right', 300, 0),
      box('b_left', 0, 0),
      { edit: 'connectFrames', id: 'e_one', from: { id: 'b_left' }, to: { id: 'b_right' } },
      { edit: 'connectFrames', id: 'e_two', from: { id: 'b_left' }, to: { id: 'b_below' } },
    ] satisfies readonly Command[],
    '',
  )
  let chosen: Chosen = new Set(),
    tool: Tool = 'select',
    keepsTool = false
  const asked: string[] = [],
    goTo = ({ id }: { readonly id: string }) => {
      chosen = new Set([id])
    }
  const press = (
    key: string,
    held: Partial<Record<'shiftKey' | 'altKey' | 'ctrlKey', boolean>> = {},
    on: string | Field = 'canvas',
  ) => {
    const view = { ...board.view(), role },
      frames = scene(view.reader),
      edges = [...view.reader.edges.values()],
      chosenNow = picked(chosen, frames, edges)
    const can = (edit: string) => role === 'editor' || edit === 'addComment'
    const actions = boardActions(
      {
        view,
        can: can as Controls['can'],
        send,
        frames,
        edges,
        blocked: new Set(),
        chosen,
        picked: chosenNow,
        tool,
        keepsTool,
        grid: false,
        panel: true,
        showsMap: false,
        adds: false,
      },
      {
        ...(new Proxy({}, { get: () => none }) as Doing),
        copyStyle: undefined,
        pasteStyle: undefined,
        goTo,
        choose: (all: Chosen) => {
          chosen = all
        },
        step: (way: string) => void (way === 'undo' ? board.undo() : board.redo()),
        connect: (from: { readonly id: string }) => void asked.push(`connect ${from.id}`),
        goToLine: (lines: readonly { readonly id: string }[]) => {
          asked.push(lines.map(({ id }) => id).join(' '))
          if (lines[0] !== undefined) goTo(lines[0])
        },
        comment: () => void asked.push('comment'),
        setTool: (next: Tool) => {
          tool = next
        },
        keepTool: (keeps: boolean) => {
          keepsTool = keeps
        },
        add: (kind: string) => void asked.push(`${kind} in the middle`),
        present: () => void asked.push('present'),
      } as Doing,
    )
    let isTaken = false
    pressing({
      canvas: 'canvas',
      actions,
      frames,
      edges,
      one: chosen.size === 1 ? [...chosen][0] : undefined,
      changeable: chosenNow,
      isBusy: false,
      presenting: false,
      can: can as Controls['can'],
      send,
      goTo,
      goToPart: (isBack) => {
        asked.push(isBack ? 'part before' : 'next part')
        return !isBack
      },
      escape: none,
      holdSpace: none,
      placeInMiddle: isKind(tool) ? () => void asked.push(`${tool} in the middle`) : undefined,
    })({
      key,
      code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      ...held,
      target: on instanceof Field ? on : new Thing(on),
      preventDefault: () => {
        isTaken = true
      },
    } as unknown as KeyboardEvent<HTMLElement>)
    return { isTaken, chosen: [...chosen], tool, keepsTool, actions }
  }
  const at = (id: string) => scene(board.view().reader).find((frame) => frame.id === id)
  return { press, asked, at }
}

test('Tab goes to each frame as one reads them, then to each line, and then out of the board', () => {
  const { press } = keyboard(),
    seen = Array.from({ length: 6 }, () => press('Tab').chosen[0])
  expect(seen).toEqual(['b_left', 'b_right', 'b_below', 'b_inside', 'e_one', 'e_two'])
  expect(press('Tab').isTaken).toBe(false)
  expect(press('Tab', { shiftKey: true }).chosen).toEqual(['e_one'])
})
test('F6 goes to the next part of the editor, and leaves it to the browser where there is none', () => {
  const { press, asked } = keyboard()
  expect(press('F6').isTaken).toBe(true)
  expect(press('F6', { shiftKey: true }).isTaken).toBe(false)
  expect(asked).toEqual(['next part', 'part before'])
})
test('a frame is moved and made larger with the keys, and each of them can be undone', () => {
  const { press, at } = keyboard()
  press('Tab')
  press('ArrowRight', { shiftKey: true })
  const moved = at('b_left')?.x ?? 0
  expect(moved).toBeGreaterThan(0)
  press('ArrowRight', { shiftKey: true, altKey: true })
  expect(at('b_left')).toMatchObject({ width: 120, height: 100 })
  press('ArrowUp', { shiftKey: true, altKey: true })
  expect(at('b_left')).toMatchObject({ width: 120, height: 80 })
  press('z', { ctrlKey: true })
  press('z', { ctrlKey: true })
  expect(at('b_left')).toMatchObject({ x: moved, width: 100, height: 100 })
})
test('several frames are lined up with the arrow keys', () => {
  const { press, at } = keyboard(),
    places = () => ['b_left', 'b_right', 'b_below'].map((id) => [at(id)?.x, at(id)?.y])
  press('a', { ctrlKey: true })
  press('ArrowLeft', { ctrlKey: true, shiftKey: true })
  expect(places()).toEqual([
    [0, 0],
    [0, 0],
    [0, 500],
  ])
  press('ArrowUp', { ctrlKey: true, shiftKey: true })
  expect(places()).toEqual([
    [0, 0],
    [0, 0],
    [0, 0],
  ])
})
test('from a frame one goes to its lines, and along a line to the frame at its other end', () => {
  const { press, asked } = keyboard()
  press('Tab')
  expect(press('g').chosen).toEqual(['e_one'])
  expect(asked).toEqual(['e_one e_two'])
  expect(press('ArrowRight', { altKey: true }).chosen).toEqual(['b_right'])
})
test('a letter takes a tool, Enter puts it in the middle, and the same letter puts it away', () => {
  const { press, asked } = keyboard()
  for (const [key, tool] of [
    ['n', 'note'],
    ['t', 'text'],
    ['r', 'box'],
    ['o', 'ellipse'],
    ['d', 'diamond'],
    ['f', 'section'],
  ] as const) {
    expect(press(key).tool).toBe(tool)
    expect(press('Enter').isTaken).toBe(true)
    expect(asked.pop()).toBe(`${tool} in the middle`)
    expect(press(key).tool).toBe('select')
  }
  press('n')
  expect(press('o').tool).toBe('ellipse')
  expect(press('q').keepsTool).toBe(true)
  expect(press('q').keepsTool).toBe(false)
})
test('whoever finds a thing to add by its name gets it at once', () => {
  const { press, asked } = keyboard(),
    { actions } = press('F6')
  asked.length = 0
  for (const id of ['note', 'newChart', 'add rounded'] as const) actions.find((one) => one.id === id)?.atOnce?.()
  expect(asked).toEqual(['note in the middle', 'chart in the middle', 'rounded in the middle'])
})
test('a frame is connected and commented on from the keyboard', () => {
  const { press, asked } = keyboard()
  press('Tab')
  press('l', { shiftKey: true })
  press('c')
  expect(asked).toEqual(['connect b_left', 'comment'])
})
test('Enter presses the button that has the focus, and with Ctrl it presents from there too', () => {
  const { press, asked } = keyboard()
  expect(press('Enter', {}, 'a button').isTaken).toBe(false)
  expect(press(' ', {}, 'a button').isTaken).toBe(false)
  expect(press('Enter', { ctrlKey: true }, 'a button').isTaken).toBe(true)
  expect(asked).toEqual(['present'])
})
test('undo in a field of the panel is for the board until something is written there', () => {
  const { press, at } = keyboard()
  press('Tab')
  press('ArrowRight')
  const moved = at('b_left')?.x
  expect(press('z', { ctrlKey: true }, new Field('41')).isTaken).toBe(false)
  expect(press('a', { ctrlKey: true }, new Field('40')).isTaken).toBe(false)
  expect(at('b_left')?.x).toBe(moved)
  expect(press('z', { ctrlKey: true }, new Field('40')).isTaken).toBe(true)
  expect(at('b_left')?.x).toBe(0)
})
test('whoever may only comment can comment but not connect or resize', () => {
  const { press, asked, at } = keyboard('commenter')
  press('Tab')
  press('l', { shiftKey: true })
  press('ArrowRight', { shiftKey: true, altKey: true })
  press('c')
  expect(asked).toEqual(['comment'])
  expect(at('b_left')).toMatchObject({ width: 100 })
})
