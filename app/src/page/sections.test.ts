import { type BoardEdit, scene } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { SectionControls, sectionActions } from '../../../packages/react/src/editor/sections.tsx'

/** What the panel shows for one frame after these edits. */
function panel(id: string, edits: readonly BoardEdit[]): string {
  const board = new MemoryBoard(),
    controls = { can: () => true, send: () => true }
  const wrong = board.edit(edits)?.refusal.message
  if (wrong !== undefined) throw new Error(wrong)
  const { reader } = board.view(),
    frames = scene(reader),
    frame = frames.find((one) => one.id === id)
  if (frame === undefined) throw new Error('No such frame')
  const actions = sectionActions({
    ...{ reader, frames, free: [frame], holdsLocked: false, seated: new Set<string>(), choose: () => {} },
    ...controls,
  })
  return renderToStaticMarkup(createElement(SectionControls, { frame, actions, ...controls }))
}

test('the panel shows the proportions of a section and whether it grows, and nothing for other frames', () => {
  const edits: readonly BoardEdit[] = [
    { edit: 'addFrame', id: 'b_a', x: 0, y: 0, width: 100, height: 60, label: 'A' },
    { edit: 'wrapFrames', id: 'b_s', ids: ['b_a'] },
  ]
  expect(panel('b_a', edits)).toBe('')
  const fresh = panel('b_s', edits)
  expect(fresh).toContain('<option value="" disabled="" selected="">Any</option>')
  expect(fresh).toContain('Fit to its contents')
  expect(fresh).not.toContain('checked')
  const set = panel('b_s', [
    ...edits,
    { edit: 'resizeFrame', id: 'b_s', proportions: '16:9' },
    { edit: 'growFrame', id: 'b_s', grows: true },
  ])
  expect(set).toContain('<option value="16:9" selected="">16:9</option>')
  expect(set).toContain('checked=""')
})
