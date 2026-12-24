import { type BoardEdit, scene } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { MapLook } from '../../../packages/react/src/editor/map-look.tsx'

/** What the panel shows for a mind map of Plan with Price under it, and Later. */
function panel(branch: string | undefined, ...more: readonly BoardEdit[]): string {
  const board = new MemoryBoard(),
    add = (id: string, parent: string | null, position: number) =>
      ({ edit: 'addBranch', id: 'b_1', branch: `n_${id}`, parent, position, label: id }) as const
  const wrong = board.edit([
    { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 160, height: 60, label: 'Map' },
    ...[add('Plan', null, 0), add('Price', 'n_Plan', 0), add('Later', null, 1)],
    ...more,
  ])
  if (wrong !== undefined) throw new Error(wrong.refusal.message)
  const [frame] = scene(board.view().reader)
  if (frame === undefined) throw new Error('No map')
  return renderToStaticMarkup(
    createElement(MapLook, { frame, branch, pick: () => {}, shut: () => {}, can: () => true, send: () => true }),
  )
}
const folds = (html: string) => html.match(/(?:Fold|Unfold)(?: all)?(?=<)/g) ?? []

test('the panel offers the way a mind map grows, its lines, and folding all of it', () => {
  const fresh = panel(undefined)
  expect(fresh).toContain('<option value="right" selected="">To the right</option>')
  expect(fresh).toContain('<option value="elbow" selected="">With elbows</option>')
  expect(folds(fresh)).toEqual(['Fold all'])
  const set = panel(
    undefined,
    { edit: 'setMindMap', id: 'b_1', layout: 'both', line: 'curved' },
    { edit: 'styleBranch', id: 'b_1', collapsed: true, bold: true },
  )
  expect(set).toContain('<option value="both" selected="">To both sides</option>')
  expect(set).toContain('<option value="curved" selected="">Curved</option>')
  expect(set).toContain('checked=""')
  expect(folds(set)).toEqual(['Unfold all'])
})

test('for one branch it changes that one, and one that nothing hangs on cannot be folded', () => {
  const plan = panel('n_Plan', { edit: 'styleBranch', id: 'b_1', branch: 'n_Plan', colour: '#c22f2f' })
  expect(folds(plan)).toEqual(['Fold'])
  expect(plan).toContain('Usual colour')
  const later = panel('n_Later')
  expect(folds(later)).toEqual([])
  expect(later).not.toContain('Usual colour')
})
