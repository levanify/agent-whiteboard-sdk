import { mapNodes, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { afterDeleting, drafted, foldsAbove, landing, moveTo, towards } from './branch-steps.ts'

const add = (branch: string, parent: string | null, position: number) =>
  ({ edit: 'addBranch', id: 'b_1', branch, parent, position, label: branch }) as const
/** A, with C and D under it, and B. */
function map() {
  const board = new MemoryBoard()
  board.edit([
    { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 160, height: 80, label: 'Plan', clip: false },
    add('n_a', null, 0),
    add('n_b', null, 1),
    add('n_c', 'n_a', 0),
    add('n_d', 'n_a', 1),
  ])
  const now = () => {
    const [frame] = scene(board.view().reader)
    if (frame === undefined) throw new Error('There is no map')
    const nodes = mapNodes(frame),
      node = (id: string) => nodes.find((one) => one.id === id) as (typeof nodes)[number]
    return { frame, nodes, node }
  }
  const order = () => now().nodes.map(({ id, parent }) => `${parent ?? 'root'}>${id}`)
  return { board, now, order }
}

test('the arrow keys walk along the branches, and to the left of the first ones is the frame', () => {
  const { nodes, node } = map().now(),
    way = (from: string, key: string) => towards(nodes, node(from), key)?.id
  expect(way('n_a', 'ArrowRight')).toBe('n_c')
  expect(way('n_c', 'ArrowDown')).toBe('n_d')
  expect(way('n_d', 'ArrowLeft')).toBe('n_a')
  expect(way('n_a', 'ArrowDown')).toBe('n_b')
  expect(towards(nodes, node('n_b'), 'ArrowLeft')).toBeNull()
  expect(way('n_d', 'ArrowDown')).toBeUndefined()
  expect([afterDeleting(nodes, node('n_c'))?.id, afterDeleting(nodes, node('n_b'))?.id]).toEqual(['n_d', 'n_a'])
})

test('a branch goes under the one it is let go on, or beside the next one, and never under itself', async () => {
  const { board, now, order } = map()
  const drop = (id: string, to: (at: ReturnType<typeof now>) => { x: number; y: number }) => {
    const { frame, nodes, node } = now(),
      place = landing(frame, nodes, node(id), to(now()))
    const edits = place === undefined ? [] : moveTo('b_1', nodes, node(id), place)
    if (edits.length > 0) expect(board.edit(edits)).toBeUndefined()
    return edits.length
  }
  expect(drop('n_b', ({ node }) => node('n_c'))).toBe(1)
  expect(order()).toEqual(['root>n_a', 'n_a>n_c', 'n_c>n_b', 'n_a>n_d'])
  expect(drop('n_a', ({ node }) => node('n_b'))).toBe(0)
  expect(drop('n_d', ({ node }) => ({ x: node('n_c').x, y: node('n_c').y - 30 }))).toBe(1)
  expect(order()).toEqual(['root>n_a', 'n_a>n_d', 'n_a>n_c', 'n_c>n_b'])
  expect(drop('n_b', () => ({ x: 80, y: 40 }))).toBe(1)
  expect(order()).toEqual(['root>n_a', 'n_a>n_d', 'n_a>n_c', 'root>n_b'])
  expect(drop('n_b', () => ({ x: 5000, y: 5000 }))).toBe(0)
  await board.undo()
  expect(order()).toEqual(['root>n_a', 'n_a>n_d', 'n_a>n_c', 'n_c>n_b'])
})

test('a new branch has its place on the map before it has a label', () => {
  const { frame } = map().now()
  const branches = drafted(frame.branches, {
    frame: 'b_1',
    branch: 'n_new' as never,
    parent: 'n_a' as never,
    position: 1,
  })
  expect(mapNodes({ ...frame, branches }).map(({ id }) => id)).toEqual(['n_a', 'n_c', 'n_new', 'n_d', 'n_b'])
})

test('in a map that grows to the left or down the arrow keys go the way it is drawn', () => {
  const { board, now } = map(),
    lay = (layout: 'left' | 'down') => board.edit([{ edit: 'setMindMap', id: 'b_1', layout }]),
    way = (from: string, key: string) => {
      const { nodes, node } = now()
      return towards(nodes, node(from), key)?.id
    }
  lay('left')
  expect([way('n_a', 'ArrowLeft'), way('n_c', 'ArrowRight'), way('n_c', 'ArrowDown')]).toEqual(['n_c', 'n_a', 'n_d'])
  lay('down')
  expect([way('n_a', 'ArrowDown'), way('n_c', 'ArrowUp'), way('n_c', 'ArrowRight')]).toEqual(['n_c', 'n_a', 'n_d'])
  const { frame, nodes, node } = now(),
    { x, y } = node('n_c')
  expect(landing(frame, nodes, node('n_d'), { x: x - 90, y })).toMatchObject({
    parent: 'n_a',
    position: 0,
    isLine: true,
  })
})

test('a branch that goes to a folded one comes last there, and a new one there is seen while it is written', () => {
  const { board, now, order } = map()
  board.edit([{ edit: 'styleBranch', id: 'b_1', branch: 'n_a', collapsed: true }])
  expect(order()).toEqual(['root>n_a', 'root>n_b'])
  const { frame, nodes, node } = now(),
    place = landing(frame, nodes, node('n_b'), node('n_a'))
  if (place === undefined) throw new Error('It can go there')
  expect(place).toMatchObject({ parent: 'n_a', position: 2 })
  const draft = { frame: 'b_1', branch: 'n_new' as never, parent: 'n_a' as never, position: 2 }
  expect(mapNodes({ ...frame, branches: drafted(frame.branches, draft) }).map(({ id }) => id)).toContain('n_new')
  expect(board.edit(moveTo('b_1', frame.branches ?? [], node('n_b'), place))).toBeUndefined()
  expect(now().nodes.map(({ hides }) => hides)).toEqual([3])
  expect(foldsAbove(now().frame.branches ?? [], 'n_b')).toEqual(['n_a'])
})
