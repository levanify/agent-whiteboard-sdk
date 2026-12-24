import { type Attempt, type BoardEdit, scene } from '@agent-whiteboard/engine'
import { expect, test, vi } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { boardActions } from './board-actions.ts'
import {
  deleting,
  grouping,
  locking,
  moving,
  ordering,
  resized,
  resizedAsTurned,
  resizing,
  scaled,
  stretched,
  stretching,
  tidying,
  type Way,
} from './changes.ts'
import {
  addedTo,
  allIn,
  around,
  boxArea,
  type Chosen,
  drawn as drawnLines,
  everything,
  outermost,
  picked,
  present,
  pressed,
  toggled,
  within,
} from './chosen.ts'
import { packed, unpacked } from './clipboard.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { isPressed } from './keys.ts'
import { layoutActions } from './lay-out.tsx'
import { splitNote } from './notes-form.tsx'
import { pasting } from './pasting.ts'
import { snapCorner, snapMove } from './snapping.ts'

const box = { edit: 'addFrame', x: 0, y: 0, width: 100, height: 100, label: '', clip: true } satisfies BoardEdit
const yellow = (id: string) =>
  ({
    edit: 'styleFrame',
    id,
    preset: 'note',
    fill: '#ffe27a',
    colour: '#192738',
    size: 14,
    bold: false,
    italic: false,
  }) satisfies BoardEdit
const ink = {
  edit: 'drawStroke',
  colour: '#102040',
  width: 4,
  samples: [
    { x: 502, y: 2, pressure: 1 },
    { x: 598, y: 48, pressure: 1 },
  ],
} satisfies BoardEdit
/** a holds b. c stands beside them, and an arrow goes from b to c. */
function drawn() {
  const board = new MemoryBoard()
  const edit = (edits: readonly Command[]) => {
    const failure: Attempt | undefined = board.edit(edits)
    if (failure !== undefined) throw new Error(failure.refusal.message)
  }
  edit([
    { ...box, id: 'b_a', width: 300, height: 200, label: 'A' },
    { ...box, id: 'b_b', x: 20, y: 40, label: 'B' },
    { ...box, id: 'b_c', x: 400, y: 0, label: 'C <&> "c"' },
    { edit: 'reparentFrame', id: 'b_b', parent: 'b_a' },
    { edit: 'connectFrames', from: { id: 'b_b', side: 'right' }, to: { id: 'b_c', side: 'left' }, label: 'then' },
  ])
  const frames = () => scene(board.view().reader),
    edges = () => [...board.view().reader.edges.values()]
  const places = () => Object.fromEntries(frames().map(({ id, x, y }) => [id, [x, y]]))
  return { board, edit, frames, edges, places, of: (...ids: string[]) => outermost(new Set(ids), frames()) }
}
const list = (chosen: Chosen) => [...chosen].sort()

test('a child inside a chosen parent moves once, and one undo brings all back', async () => {
  const { board, edit, places, of } = drawn(),
    before = places()
  const roots = of('b_a', 'b_b', 'b_c')
  expect(roots.map((frame) => frame.id)).toEqual(['b_a', 'b_c'])
  edit(moving({ roots, lines: [] }, { x: 10, y: -5 }))
  expect(places()).toEqual({ b_a: [10, -5], b_b: [30, 35], b_c: [410, -5] })
  await board.undo()
  expect(places()).toEqual(before)
})

test('a box chooses what it touches, but a frame with others in it only when all of it is inside', () => {
  const { edit, frames, edges, of } = drawn()
  const area = (x: number, y: number, width: number, height: number, fixed = new Set<string>()) =>
    list(within(boxArea({ x, y, width, height }), frames(), edges(), fixed))
  expect(area(10, 30, 50, 50)).toEqual(['b_b'])
  expect(area(-10, -10, 320, 220)).toContain('b_a')
  expect(area(-10, -10, 320, 220)).not.toContain('b_b')
  expect(area(380, -10, 50, 50)).toEqual(['b_c'])
  expect(area(310, -20, 80, 300)).toEqual([edges()[0]?.id])
  edit(locking(of('b_c'), true))
  expect(area(395, -10, 200, 200)).not.toContain('b_c')
  expect(list(everything(frames(), edges()))).toEqual(['b_a', edges()[0]?.id])
})

test('a member stands for its group, until one looks inside', () => {
  const { edit, frames, of } = drawn()
  edit(grouping(of('b_a', 'b_c')))
  const [a, , c] = frames()
  if (a === undefined || c === undefined) throw new Error('Missing')
  expect(pressed(a, new Set(), frames())).toEqual(['b_a', 'b_c'])
  expect(pressed(c, new Set(['b_a', 'b_c']), frames())).toEqual(['b_a', 'b_c'])
  expect(pressed(c, new Set(['b_a']), frames())).toEqual(['b_c'])
  expect(list(toggled(new Set(['b_a', 'b_b']), ['b_a', 'b_c']))).toEqual(['b_a', 'b_b', 'b_c'])
  expect(list(toggled(new Set(['b_a', 'b_b', 'b_c']), ['b_a', 'b_c']))).toEqual(['b_b'])
  expect(list(present(new Set(['b_a', 'b_gone', 'e_gone']), new Map([['b_a', a]]), []))).toEqual(['b_a'])
})

test('several frames grow around the opposite corner, and a drawing among them keeps its shape', async () => {
  const { board, edit, frames, places } = drawn()
  edit([ink])
  const before = scene(board.view().reader)
  const roots = frames().filter((frame) => frame.label.startsWith('C') || frame.artwork !== undefined),
    from = around(roots)
  if (from === undefined) throw new Error('Missing')
  expect(from).toEqual({ x: 400, y: 0, width: 200, height: 100 })
  const to = resized(from, 'nw', { x: -200, y: 0 }, { keepsShape: true, fromMiddle: false })
  expect(to).toEqual({ x: 200, y: -100, width: 400, height: 200 })
  edit(resizing(roots, scaled(roots, from, to)))
  const [c, drawing] = frames().slice(2)
  expect(c).toMatchObject({ x: 200, y: -100, width: 200, height: 200 })
  expect(drawing).toMatchObject({ x: 400, y: -100, width: 200, height: 100, artwork: { width: 8 } })
  expect(places()).toMatchObject({ b_a: [0, 0] })
  await board.undo()
  expect(frames()).toEqual(before)
})

test('a corner never turns a box inside out, and can work from the middle', () => {
  const from = { x: 100, y: 100, width: 100, height: 50 },
    freely = { keepsShape: false, fromMiddle: false }
  expect(resized(from, 'se', { x: 20, y: 30 }, freely)).toEqual({ ...from, width: 120, height: 80 })
  expect(resized(from, 'nw', { x: 500, y: 500 }, freely)).toEqual({ x: 184, y: 134, width: 16, height: 16 })
  expect(resized(from, 'se', { x: 10, y: 5 }, { keepsShape: false, fromMiddle: true })).toEqual({
    x: 90,
    y: 95,
    width: 120,
    height: 60,
  })
})

test('layers: to the top, one step past what covers it, and never past a locked one', () => {
  const { edit, frames, edges, board, of } = drawn()
  edit(deleting(board.view().reader, of('b_a', 'b_c'), edges(), new Set()))
  edit([
    { ...box, id: 'b_1' },
    { ...box, id: 'b_2', x: 1000 },
    { ...box, id: 'b_3', x: 50 },
    { ...box, id: 'b_4', x: 60 },
  ])
  const order = (way: Way, ...ids: string[]) => {
    edit(ordering(of(...ids), frames(), way))
    return frames().map((frame) => frame.id)
  }
  expect(order('forward', 'b_1')).toEqual(['b_2', 'b_3', 'b_1', 'b_4'])
  expect(order('front', 'b_2', 'b_3')).toEqual(['b_1', 'b_4', 'b_2', 'b_3'])
  expect(order('back', 'b_4', 'b_3')).toEqual(['b_4', 'b_3', 'b_1', 'b_2'])
  edit(locking(of('b_4'), true))
  expect(ordering(of('b_3'), frames(), 'back')).toEqual([])
})

test('tidying puts frames in rows and columns with the same space between them', () => {
  const { edit, places, of } = drawn()
  edit([
    { ...box, id: 'b_1', x: 1000, y: 7 },
    { ...box, id: 'b_2', x: 1130, y: -9, width: 60 },
    { ...box, id: 'b_3', x: 1010, y: 160 },
    { ...box, id: 'b_4', x: 1177, y: 170 },
  ])
  edit(tidying(of('b_1', 'b_2', 'b_3', 'b_4')))
  expect(places()).toMatchObject({ b_1: [1000, -9], b_2: [1120, -9], b_3: [1000, 111], b_4: [1120, 111] })
})

test('deleting takes frames, chosen connectors and what is attached to them, once each', async () => {
  const { board, edit, frames, edges, of } = drawn(),
    id = edges()[0]?.id ?? ''
  edit(deleting(board.view().reader, [], edges(), new Set([id])))
  expect(edges()).toEqual([])
  await board.undo()
  // Its comments go with it, and come back with it.
  edit([{ edit: 'addComment', at: `${id}/0.5`, text: 'Why?' }])
  edit(deleting(board.view().reader, [], edges(), new Set([id])))
  expect([edges(), board.view().reader.margin.comments]).toEqual([[], []])
  await board.undo()
  expect([edges(), board.view().reader.margin.comments]).toMatchObject([[{ id }], [{ text: 'Why?' }]])
  edit(deleting(board.view().reader, of('b_a'), edges(), new Set([id, 'b_a'])))
  expect(frames().map((frame) => frame.id)).toEqual(['b_c'])
  await board.undo()
  expect(frames()).toHaveLength(3)
  expect(edges()).toHaveLength(1)
})

test('a moving box stops at edges, middles and equal spaces, each with a line to show why', () => {
  const others = [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 150, y: 0, width: 100, height: 100 },
  ]
  const rules = { others, reach: 6, grid: false },
    moving = { x: 304, y: 3, width: 80, height: 40 }
  const snapped = snapMove(moving, ['x', 'y'], rules)
  expect(snapped).toMatchObject({ x: -4, y: -3 })
  expect(snapped.guides.map((guide) => guide.kind)).toEqual(['gap', 'gap', 'line'])
  expect(snapMove(moving, ['y'], rules)).toMatchObject({ x: 0, y: -3 })
  expect(snapMove({ ...moving, x: 900, y: 900 }, ['x', 'y'], rules)).toEqual({ x: 0, y: 0, guides: [] })
  expect(snapMove({ ...moving, x: 907, y: 912 }, ['x', 'y'], { ...rules, grid: true })).toMatchObject({ x: -7, y: 8 })
  expect(snapCorner({ x: 253, y: 47 }, rules)).toMatchObject({ x: -3, y: 3 })
})

/** The editor over a board, as far as copying goes. */
function editor(board: MemoryBoard) {
  let chosen: Chosen = new Set(),
    wrong: string | undefined
  const send: Controls['send'] = (edits) => {
    wrong = board.edit(edits)?.refusal.message
    return wrong === undefined
  }
  const actions = pasting({
    host: board,
    send,
    choose: (next) => {
      chosen = next
    },
    issue: (message) => {
      wrong = message
    },
  })
  return { ...actions, chosen: () => chosen, wrong: () => wrong }
}

test('a copy goes to another board with its children, connectors and look, under new IDs', async () => {
  const from = drawn(),
    to = new MemoryBoard(),
    there = editor(to)
  from.edit([yellow('b_c'), ...grouping(from.of('b_a', 'b_c'))])
  const copied = editor(from.board).copy({ roots: from.of('b_a', 'b_c'), lines: [] })
  if (copied === undefined) throw new Error('Nothing copied')
  expect(copied.text).toBe('A\nB\nC <&> "c"')
  expect(copied.html).toContain('C &lt;&amp;&gt; &quot;c&quot;')
  await there.paste({ ...copied, files: [] }, { x: 250, y: 100 })
  const frames = scene(to.view().reader)
  expect(frames.map(({ label, x, y }) => [label, x, y])).toEqual([
    ['A', 0, 0],
    ['B', 20, 40],
    ['C <&> "c"', 400, 0],
  ])
  expect(frames.some((frame) => from.frames().some((old) => old.id === frame.id))).toBe(false)
  expect(frames[2]?.style?.fill).toBe('#ffe27a')
  expect(frames[2]?.group).toBe(frames[0]?.group)
  expect(frames[2]?.group).not.toBe(from.frames()[2]?.group)
  expect([...to.view().reader.edges.values()]).toMatchObject([{ from: { id: frames[1]?.id }, label: 'then' }])
  expect(list(there.chosen())).toEqual([frames[0]?.id, frames[2]?.id].sort())
  await there.paste({ ...copied, files: [] }, { x: 250, y: 100 })
  expect(scene(to.view().reader)[3]).toMatchObject({ x: 20, y: 20 })
  await to.undo()
  await to.undo()
  expect(scene(to.view().reader)).toEqual([])
})

test('a duplicate stays in the frame that the original is in, as one step', async () => {
  const { board, frames, of } = drawn(),
    here = editor(board)
  here.duplicate({ roots: of('b_b'), lines: [] }, { x: 20, y: 20 })
  expect(frames()).toHaveLength(4)
  const copy = frames().find((frame) => here.chosen().has(frame.id))
  expect(copy).toMatchObject({ label: 'B', parent: 'b_a', x: 40, y: 60 })
  await board.undo()
  expect(frames()).toHaveLength(3)
  // Dragged off the section that the original is in, a copy does not stay in it.
  here.duplicate({ roots: of('b_b'), lines: [] }, { x: 500, y: 20 }, () => [])
  expect(frames().at(-1)).toMatchObject({ label: 'B', parent: null, x: 520, y: 60 })
})

test('loose lines move, grow, copy and go together with the frames beside them', async () => {
  const { board, edit, frames, edges, places, of } = drawn(),
    here = editor(board)
  edit([
    {
      edit: 'connectFrames',
      id: 'e_free',
      from: { x: 600, y: 0 },
      to: { x: 700, y: 100 },
      bends: [{ x: 640, y: 20 }],
      line: 'straight',
    },
    { edit: 'connectFrames', id: 'e_half', from: { id: 'b_c' }, to: { x: 450, y: 300 } },
  ])
  const line = (id: string) => drawnLines(edges(), frames()).find(({ edge }) => edge.id === id),
    ends = (id: string) => [line(id)?.edge.from, ...(line(id)?.path.bends ?? []), line(id)?.edge.to]
  const chosen = new Set(['b_c', 'e_free', 'e_half', edges()[0]?.id ?? '']),
    now = picked(chosen, frames(), edges())
  expect(now.lines.map((edge) => edge.id)).toEqual(['e_free', 'e_half'])
  const before = [places(), ends('e_free'), ends('e_half')]
  edit(moving(now, { x: 10, y: 20 }))
  expect(places()).toMatchObject({ b_a: [0, 0], b_c: [410, 20] })
  expect(ends('e_free')).toEqual([
    { x: 610, y: 20 },
    { x: 650, y: 40 },
    { x: 710, y: 120 },
  ])
  expect(ends('e_half')[1]).toEqual({ x: 460, y: 320 })
  await board.undo()
  expect([places(), ends('e_free'), ends('e_half')]).toEqual(before)

  const { edge, path } = line('e_free') ?? {}
  if (edge === undefined || path === undefined) throw new Error('Missing')
  const whole = { x: 600, y: 0, width: 100, height: 100 }
  edit(stretching(edge.id, stretched(edge, path, whole, { ...whole, width: 200, height: 50 })))
  expect(ends('e_free')).toEqual([
    { x: 600, y: 0 },
    { x: 680, y: 10 },
    { x: 800, y: 50 },
  ])
  await board.undo()

  const copied = here.copy({ roots: [], lines: [edge] }),
    there = new MemoryBoard(),
    other = editor(there)
  if (copied === undefined) throw new Error('Nothing copied')
  await other.paste({ ...copied, files: [] }, { x: 50, y: 50 })
  await other.paste({ ...copied, files: [] }, { x: 50, y: 50 })
  expect([...there.view().reader.edges.values()]).toMatchObject([
    { from: { x: 0, y: 0 }, to: { x: 100, y: 100 } },
    { from: { x: 20, y: 20 }, to: { x: 120, y: 120 } },
  ])
  expect(other.chosen().size).toBe(1)
  here.duplicate({ roots: of('b_c'), lines: [edge] }, { x: 20, y: 20 })
  expect(edges()).toHaveLength(5)
  expect(edges().at(-2)).toMatchObject({ from: { x: 620, y: 20 } })
  await board.undo()
  edit(deleting(board.view().reader, [], edges(), new Set(['e_free'])))
  expect(edges()).toHaveLength(2)
})

test('what is on the clipboard is checked before it is used', async () => {
  const { board, frames, of } = drawn(),
    here = editor(board)
  const copied = here.copy({ roots: of('b_a'), lines: [] })
  if (copied === undefined) throw new Error('Nothing copied')
  const content = unpacked(copied.html) as { frames: { [field: string]: unknown }[]; connectors: unknown[] }
  const bad: readonly object[] = [
    { frames: [], connectors: [] },
    { frames: [{ ...content.frames[0], onclick: 'x' }], connectors: [] },
    { frames: [{ ...content.frames[0], style: { fill: 'url(//evil.example)' } }], connectors: [] },
    { frames: [{ ...content.frames[0], x: null }], connectors: [] },
    { frames: [content.frames[0], content.frames[0]], connectors: [] },
    { nothing: true },
  ]
  for (const wrong of bad) {
    await here.paste({ ...packed({ frames: [] }), html: packedAs(wrong), files: [] }, { x: 0, y: 0 })
    expect(here.wrong()).toBeTypeOf('string')
    expect(frames()).toHaveLength(3)
  }
  expect(unpacked('<div data-agent-whiteboard="%7Bnot json">')).toBeUndefined()
  expect(unpacked('<div data-agent-whiteboard="%E0%A4%A">')).toBeUndefined()
  expect(unpacked('<p>Words</p>')).toBeUndefined()
})
const packedAs = (content: object) =>
  `<meta charset="utf-8"><div data-agent-whiteboard="${encodeURIComponent(JSON.stringify(content))}"></div>`

test('a list becomes one note, and one press later a note for each line, which undo takes back', async () => {
  const board = new MemoryBoard()
  let pasted: string | undefined
  const actions = pasting({
    host: board,
    send: (edits) => board.edit(edits) === undefined,
    choose: () => {},
    issue: () => {},
    wrote: (id) => {
      pasted = id
    },
  })
  const text = '- Faster search\n- Dark mode\n\n- Fewer clicks\n'
  await actions.paste({ html: '<ul><li>Faster search</li></ul>', text, files: [] }, { x: 90, y: 90 })
  const labels = () => scene(board.view().reader).map(({ label }) => label)
  expect(labels()).toEqual([text.trim()])
  const note = scene(board.view().reader).find(({ id }) => id === pasted),
    step = note && splitNote(note, scene(board.view().reader))
  if (step === undefined) throw new Error('Nothing to split')
  expect(actions.insert(step.edits, 'Split')).toBe(true)
  expect(labels()).toEqual(['Faster search', 'Dark mode', 'Fewer clicks'])
  expect(scene(board.view().reader)[0]).toMatchObject({ x: note?.x, y: note?.y, style: { preset: 'note' } })
  await board.undo()
  expect(labels()).toEqual([text.trim()])
  expect(splitNote({ ...(note as NonNullable<typeof note>), label: 'One line' as never }, [])).toBeUndefined()
})
test('cells that were copied in a spreadsheet become a table, and undo takes it back', async () => {
  const board = new MemoryBoard(),
    here = editor(board)
  const html = '<table><tr><td>City</td><td>Sum</td></tr></table>',
    text = 'City\tSum\r\n"Oslo\nWest"\t12.5\r\nRome\t\r\n'
  await here.paste({ html, text, files: [new File(['a picture of it'], 'x.png')] }, { x: 90, y: 90 })
  const [table, ...others] = scene(board.view().reader)
  expect(others).toEqual([])
  expect(table?.matrix?.columns.map(({ label }) => label)).toEqual(['City', 'Sum'])
  expect(table?.matrix?.rows.map(({ cells }) => cells)).toEqual([
    ['Oslo\nWest', 12.5],
    ['Rome', null],
  ])
  expect(Math.round(table?.x ?? 0)).toBe(Math.round(90 - (table?.width ?? 0) / 2))
  expect([...here.chosen()]).toEqual([table?.id])
  await board.undo()
  expect(scene(board.view().reader)).toEqual([])

  const wide = [1, 2].map((row) => Array.from({ length: 40 }, (_, at) => row + at).join('\t')).join('\n')
  await here.paste({ html: '', text: wide, files: [] }, { x: 0, y: 0 })
  expect(here.wrong()).toMatch(/Only the first 32 of 40 columns/)
})
test.each([
  ['a program with tabs', 'if (a)\n\tb()\nelse\n\tc()'],
  ['lines that all start with a tab', '\tone\n\ttwo'],
  ['one line', 'City\tSum'],
  ['an address in a sentence', 'See https://example.com/plan'],
  ['a file name', 'plan.md'],
])('%s is no table and no link, but a note', async (_what, text) => {
  const board = new MemoryBoard()
  await editor(board).paste({ html: '', text, files: [] }, { x: 0, y: 0 })
  expect(scene(board.view().reader)).toMatchObject([{ label: text.trim(), style: { preset: 'note' } }])
})
test('shapes that were copied in Excalidraw come as shapes', async () => {
  const board = new MemoryBoard(),
    here = editor(board)
  const box = { id: 'a', type: 'rectangle', x: 500, y: 500, width: 100, height: 60, backgroundColor: '#ffc9c9' }
  const text = JSON.stringify({ type: 'excalidraw/clipboard', elements: [box, { ...box, id: 'b', x: 700 }], files: {} })
  await here.paste({ html: '', text, files: [] }, { x: 90, y: 90 })
  expect(scene(board.view().reader)).toMatchObject([
    { x: -60, y: 60, style: { preset: 'rect', fill: '#ffc9c9' } },
    { x: 140, y: 60 },
  ])
  expect(here.chosen().size).toBe(2)
  await here.paste({ html: '', text: '{"type":"excalidraw/clipboard","elements":[]}', files: [] }, { x: 0, y: 0 })
  expect(here.wrong()).toBe('There is nothing in this drawing that a board can show')
})
test('a web address becomes a link card', async () => {
  const board = new MemoryBoard(),
    here = editor(board)
  const address = 'https://example.com/plan?a=1#top'
  await here.paste({ html: '', text: ` ${address}\n`, files: [] }, { x: 90, y: 90 })
  const [card] = scene(board.view().reader)
  expect(card).toMatchObject({ label: '', artwork: { kind: 'link', address } })
  expect((card?.x ?? 0) + (card?.width ?? 0) / 2).toBeCloseTo(90, 0)
  expect([...here.chosen()]).toEqual([card?.id])
  await here.paste({ html: '', text: address, files: [] }, { x: 90, y: 90 })
  expect(scene(board.view().reader)).toMatchObject([{ x: card?.x }, { label: '', x: (card?.x ?? 0) + 20 }])
  await board.undo()
  await board.undo()
  expect(scene(board.view().reader)).toEqual([])
})
test('words become a note, and a picture file becomes a picture', async () => {
  const board = new MemoryBoard(),
    here = editor(board)
  await here.paste({ html: '<b>Buy milk</b>', text: ' Buy milk\n', files: [] }, { x: 90, y: 90 })
  expect(scene(board.view().reader)).toMatchObject([{ label: 'Buy milk', x: 0, y: 0, style: { preset: 'note' } }])
  const dot = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const file = new File([dot], 'dot.png', { type: 'image/png' })
  await here.paste({ html: '', text: 'dot.png', files: [file, file] }, { x: 500, y: 500 })
  expect(scene(board.view().reader).slice(1)).toMatchObject([
    { label: 'dot.png', x: 248, y: 380, artwork: { kind: 'picture' } },
    { x: 512, y: 380 },
  ])
  expect(here.chosen().size).toBe(2)
  await board.undo()
  expect(scene(board.view().reader)).toHaveLength(1)
  // A browser that cannot show the file.
  vi.stubGlobal(
    'FileReader',
    class {
      onload = () => {}
      readAsDataURL = () => this.onload()
    },
  )
  vi.stubGlobal(
    'Image',
    class {
      decode = () => Promise.reject(new Error('Not a picture'))
    },
  )
  await here.paste({ html: '', text: '', files: [new File(['no'], 'x.png')] }, { x: 0, y: 0 })
  vi.unstubAllGlobals()
  expect(here.wrong()).toBe('x.png is not a picture that this browser can show.')
})

test('the frames added by a change are told apart from what was there', () => {
  const { board, edit } = drawn(),
    before = allIn(board.view().reader)
  edit([
    { ...box, id: 'b_new' },
    { ...box, id: 'b_in' },
    { edit: 'reparentFrame', id: 'b_in', parent: 'b_new' },
  ])
  expect(list(addedTo(board.view().reader, before))).toEqual(['b_new'])
})

test('keys are told by what is typed, and by their place on another keyboard', () => {
  const none = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }
  expect(isPressed('V', { ...none, key: 'v', code: 'KeyV' })).toBe(true)
  expect(isPressed('V', { ...none, key: 'м', code: 'KeyV' })).toBe(true)
  expect(isPressed('V', { ...none, key: 'v', code: 'KeyV', metaKey: true })).toBe(false)
  expect(isPressed('K', { ...none, key: 't', code: 'KeyK' })).toBe(false)
  expect(isPressed('Mod+G', { ...none, key: 'G', code: 'KeyG', ctrlKey: true, shiftKey: true })).toBe(false)
  expect(isPressed('Mod+Shift+G', { ...none, key: 'G', code: 'KeyG', ctrlKey: true, shiftKey: true })).toBe(true)
  expect(isPressed('Mod+Shift+]', { ...none, key: '}', code: 'BracketRight', metaKey: true, shiftKey: true })).toBe(
    true,
  )
  expect(isPressed('Mod+]', { ...none, key: '}', code: 'BracketRight', metaKey: true, shiftKey: true })).toBe(false)
  expect(isPressed('Shift+1', { ...none, key: '!', code: 'Digit1', shiftKey: true })).toBe(true)
  expect(isPressed('?', { ...none, key: '?', code: 'Slash', shiftKey: true })).toBe(true)
  expect(isPressed('Mod++', { ...none, key: '+', code: 'Equal', metaKey: true, shiftKey: true })).toBe(true)
  expect(isPressed('Mod+Alt+C', { ...none, key: 'ç', code: 'KeyC', metaKey: true, altKey: true })).toBe(true)
  expect(isPressed('Mod+C', { ...none, key: 'ç', code: 'KeyC', metaKey: true, altKey: true })).toBe(false)
  expect(isPressed('Delete', { ...none, key: 'Delete', code: 'Delete' })).toBe(true)
})

test('chosen frames are laid out from the list of actions, in one step back', async () => {
  const { board, frames, places, of } = drawn(),
    before = places()
  const controls = { can: () => true, send: (edits: readonly Command[]) => board.edit(edits) === undefined } as Controls
  const [flow, down] = layoutActions(of('b_a', 'b_c'), frames(), controls)
  expect(flow).toMatchObject({ says: 'Lay out as a flow', off: false })
  down?.run()
  const { b_a: a = [], b_c: c = [] } = places()
  expect(c[1]).toBeGreaterThanOrEqual((a[1] ?? 0) + 200)
  await board.undo()
  expect(places()).toEqual(before)

  expect(layoutActions(of('b_c'), frames(), controls).every((action) => action.off)).toBe(true)
  expect(layoutActions(frames(), frames(), { ...controls, can: () => false })).toEqual([])
})

test('an editor can do all that a reader can and more, and no two actions have one key', () => {
  const { board, frames, edges, of } = drawn(),
    none = () => {}
  const actionsFor = (may: boolean) =>
    boardActions(
      {
        view: board.view(),
        can: () => may,
        send: () => true,
        frames: frames(),
        edges: edges(),
        blocked: new Set(),
        chosen: new Set(['b_a']),
        picked: { roots: of('b_a'), lines: [] },
        tool: 'select',
        keepsTool: false,
        grid: false,
        panel: true,
        showsMap: true,
        adds: false,
      },
      {
        choose: none,
        setTool: none,
        add: none,
        clipboard: none,
        fullScreen: undefined,
        copyStyle: undefined,
        pasteStyle: undefined,
        duplicate: none,
        remove: none,
        write: none,
        crop: none,
        addLabel: none,
        turnLine: none,
        connect: none,
        goToLine: none,
        comment: none,
        step: none,
        scale: none,
        resetZoom: none,
        fit: none,
        zoomToChosen: none,
        setGrid: none,
        showShortcuts: none,
        showPalette: none,
        present: none,
        togglePanel: none,
        openForm: none,
        addPicture: none,
        grow: none,
        goTo: none,
        copyLink: none,
        find: none,
        openTemplates: none,
        showOutline: none,
        showThemes: none,
        turnMap: none,
        chooseMore: none,
        keepTool: none,
      },
    )
  const all = actionsFor(true).map((action) => action.id),
    keys = actionsFor(true).flatMap((action) => action.keys ?? [])
  const reading = actionsFor(false).map((action) => action.id)
  expect(reading).toEqual([
    'select',
    'lasso',
    'hand',
    'copy',
    'selectAll',
    'invert',
    'chooseMore',
    'copyLink',
    'walk left',
    'walk right',
    'walk top',
    'walk bottom',
    'linesHere',
    'comment',
    'zoomIn',
    'zoomOut',
    'zoomReset',
    'fit',
    'fullScreen',
    'zoomToSelection',
    'find',
    'outline',
    'map',
    'present',
    'panel',
    'palette',
    'shortcuts',
  ])
  expect(all).toEqual(expect.arrayContaining(reading))
  expect(new Set(all).size).toBe(all.length)
  expect(new Set(keys).size).toBe(keys.length)
})

test('a file that is not a picture goes to the page with its place, and nothing is added yet', async () => {
  const board = new MemoryBoard(),
    given: unknown[] = []
  const actions = pasting({
    host: board,
    send: (edits) => board.edit(edits) === undefined,
    choose: () => {},
    issue: () => {},
    onFiles: (files, at) => given.push([files.map(({ name }) => name), at]),
  })
  const plan = new File(['PK'], 'plan.pptx')
  await actions.paste({ html: '', text: 'plan.pptx', files: [plan] }, { x: 40, y: 50 })
  expect(given).toEqual([[['plan.pptx'], { x: 40, y: 50 }]])
  expect(scene(board.view().reader)).toEqual([])
})

test('a turned frame grows along its own sides, and the corner across stays where it is', () => {
  const from = { x: 100, y: 100, width: 200, height: 100 },
    freely = { keepsShape: false, fromMiddle: false }
  // Turned a quarter, its south east corner is at the bottom left, so pulling that down makes it wider.
  expect(resizedAsTurned(from, 'se', { x: 0, y: 40 }, { ...freely, degrees: 90 })).toEqual({
    x: 80,
    y: 120,
    width: 240,
    height: 100,
  })
  expect(resizedAsTurned(from, 'se', { x: 20, y: 30 }, { ...freely, degrees: 0 })).toEqual({
    ...from,
    width: 220,
    height: 130,
  })
  // A side changes one measure, and the opposite side stays.
  expect(resizedAsTurned(from, 'w', { x: -20, y: 30 }, { ...freely, degrees: 0 })).toEqual({
    ...from,
    x: 80,
    width: 220,
  })
  expect(resizedAsTurned(from, 'n', { x: 20, y: 30 }, { ...freely, degrees: 0 })).toEqual({
    ...from,
    y: 130,
    height: 70,
  })
  const slanted = resizedAsTurned(from, 'nw', { x: -37, y: 21 }, { ...freely, degrees: 30 })
  const across = (box: typeof from) => {
    const angle = Math.PI / 6,
      [x, y] = [box.width / 2, box.height / 2]
    return [
      box.x + x + x * Math.cos(angle) - y * Math.sin(angle),
      box.y + y + x * Math.sin(angle) + y * Math.cos(angle),
    ].map((one) => Math.round(one * 100) / 100)
  }
  expect(across(slanted)).toEqual(across(from))
})
