import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import type { Action, ActionId } from '../../../packages/react/src/editor/actions.ts'
import { Toolbar } from '../../../packages/react/src/editor/toolbar.tsx'

const nothing = () => {}
const ids =
  'select lasso hand note text box line arrow draw erase undo redo find grid shortcuts present outline zoomIn zoomOut fit zoomReset selectAll paste map palette templates'
const actions = ids
  .split(' ')
  .map((id): Action => ({ id: id as ActionId, part: 'View', says: `Do ${id}`, icon: 'plus', run: nothing }))

test.each(['wide', 'tablet', 'phone'] as const)('on a %s screen each thing is offered once, whoever looks', (room) => {
  for (const mayEdit of [true, false]) {
    const page = renderToStaticMarkup(
      createElement(Toolbar, {
        tool: 'select',
        ...{ actions, room, form: undefined, zoom: 1, brush: undefined, presenting: false, panel: false },
        ...{ frames: [], revision: 0, center: { x: 0, y: 0 }, can: () => mayEdit, send: () => true },
        ...{ look: nothing, ink: nothing, insert: () => true, add: nothing, addFiles: async () => {}, scale: nothing },
        ...{ resetZoom: nothing, fit: nothing, togglePanel: nothing, setForm: nothing, arm: nothing, aim: nothing },
      }),
    )
    const offered = [...page.matchAll(/Do (\w+)(?: \(|<)/g)].map(([, id]) => id)
    expect(offered).toContain('find')
    expect(offered).toContain('present')
    expect(offered).toEqual([...new Set(offered)])
  }
})
