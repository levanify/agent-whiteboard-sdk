import { type BoardEdit, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { pick } from './actions.ts'
import { type Chosen, outermost, seatedIn } from './chosen.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { sectionActions, type sectionIds } from './sections.tsx'

const box = (id: string, x: number, y: number) =>
  ({ edit: 'addFrame', id, x, y, width: 100, height: 60, label: id, clip: true }) satisfies BoardEdit
function editor(edits: readonly Command[]) {
  const board = new MemoryBoard()
  let chosen: Chosen = new Set()
  const send: Controls['send'] = (edits) => {
    const wrong = board.edit(edits)?.refusal.message
    if (wrong !== undefined) throw new Error(wrong)
    return true
  }
  send(edits, '')
  const frames = () => scene(board.view().reader)
  const actions = (...ids: string[]) => {
    const roots = outermost(new Set(ids), frames()),
      free = roots.filter(({ locked }) => !locked)
    return sectionActions({
      ...{ reader: board.view().reader, frames: frames(), free, holdsLocked: free.length < roots.length },
      ...{ seated: seatedIn(frames()), can: () => true, send, choose: (next) => (chosen = next) },
    })
  }
  const at = (id: string) => {
    const found = frames().find((frame) => frame.id === id)
    if (found === undefined) throw new Error(`No ${id}`)
    return found
  }
  /** What can be done with these now. */
  const offered = (...ids: string[]) =>
    actions(...ids)
      .filter(({ off }) => off !== true)
      .map(({ id }) => id)
  const press = (id: (typeof sectionIds)[number], ...ids: string[]) => {
    const [action] = pick(actions(...ids), id)
    if (action === undefined || action.off === true) throw new Error(`${id} is off`)
    action.run()
  }
  return { board, frames, at, offered, press, actions, send, chosen: () => [...chosen].sort() }
}

test('a section goes around what is chosen, and removing it keeps that, with undo for both', async () => {
  const { board, frames, at, offered, press, chosen } = editor([box('b_a', 0, 0), box('b_b', 300, 100)]),
    before = frames()
  expect(offered('b_a', 'b_b')).toEqual(['wrap'])
  press('wrap', 'b_a', 'b_b')
  const [section = ''] = chosen()
  expect(at(section)).toMatchObject({ x: -32, y: -32, width: 464, height: 224, style: { preset: 'section' } })
  expect(at('b_b')).toMatchObject({ x: 300, y: 100, parent: section })
  expect(offered(section)).toEqual(['wrap', 'fitSection', 'growing', 'dissolve'])
  press('dissolve', section)
  expect(chosen()).toEqual(['b_a', 'b_b'])
  expect(frames()).toEqual(before)
  await board.undo()
  expect(at('b_b').parent).toBe(section)
  await board.undo()
  expect(frames()).toEqual(before)
})
test('removing a section takes the lines to it and the comments on it along, and no others', () => {
  const { board, press, offered, send } = editor([
    ...[box('b_a', 0, 0), box('b_b', 300, 0), box('b_c', 900, 0)],
    { edit: 'wrapFrames', id: 'b_s', ids: ['b_a', 'b_b'] },
    { edit: 'connectFrames', id: 'e_in', from: { id: 'b_a' }, to: { id: 'b_b' } },
    { edit: 'connectFrames', id: 'e_on', from: { id: 'b_s' }, to: { id: 'b_c' } },
    { edit: 'addComment', at: 'b_s', text: 'About all of it' },
    { edit: 'addComment', at: 'b_a', text: 'About this' },
  ])
  press('dissolve', 'b_s')
  const { reader } = board.view()
  expect([...reader.edges.keys()]).toEqual(['e_in'])
  expect(reader.margin.comments.map(({ text }) => text)).toEqual(['About this'])
  send([{ edit: 'wrapFrames', id: 'b_s', ids: ['b_a', 'b_b'] }], '')
  send([{ edit: 'lockFrame', id: 'b_a', locked: true }], '')
  expect(offered('b_s')).not.toContain('dissolve')
  expect(offered('b_a', 'b_c')).toEqual([])
})
test('a card in a kanban and a lane get no section of their own', () => {
  const { offered } = editor([
    { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Work', columns: [{ id: 'b_col', title: 'To do' }] },
    { edit: 'addCard', id: 'b_card', column: 'b_col', title: 'One' },
    { edit: 'addSwimlanes', id: 'b_p', x: 900, y: 0, title: 'Flow', lanes: [{ id: 'b_l', title: 'Sales' }] },
  ])
  expect(offered('b_card')).toEqual([])
  expect(offered('b_l')).toEqual([])
  expect(offered('b_k')).toEqual(['wrap'])
  expect(offered('b_p')).toEqual(['wrap'])
})
test('a section grows once it is told to, and a frame that is no section cannot', () => {
  const { at, offered, press, send } = editor([box('b_a', 0, 0), { edit: 'wrapFrames', id: 'b_s', ids: ['b_a'] }])
  expect(offered('b_a')).not.toContain('growing')
  press('growing', 'b_s')
  expect(at('b_s').grows).toBe(true)
  send([{ edit: 'moveFrame', id: 'b_a', x: 500, y: 0 }], '')
  expect(at('b_s').width).toBeGreaterThan(600)
  press('growing', 'b_s')
  expect(at('b_s').grows).toBeUndefined()
})
