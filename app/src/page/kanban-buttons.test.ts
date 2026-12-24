import { isRefusal, scene, viewport } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { KanbanButtons } from '../../../packages/react/src/editor/cards.tsx'
import { telling } from '../../../packages/react/src/editor/telling.ts'

test('the buttons on a kanban have the colour of its title, also where the page is dark', () => {
  const host = new MemoryBoard()
  host.edit([
    { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Launch', columns: [{ id: 'b_c', title: 'To do' }] },
    { edit: 'restyleFrames', ids: ['b_c'], set: { fill: '#102040', colour: '#ffeedd' } },
  ])
  const frames = scene(host.view().reader),
    view = viewport({ center: { x: 300, y: 200 }, zoom: 1, width: 1000, height: 800 })
  if (isRefusal(view)) throw new Error(view.message)
  const colourOf = (id: string) => frames.find((frame) => frame.id === id)?.style?.colour
  const page = renderToStaticMarkup(
    createElement(KanbanButtons, {
      ...{ frames, blocked: new Set<string>(), viewport: view, tell: telling(frames, []) },
      ...{ write: () => {}, can: () => true, send: () => true },
    }),
  )
  expect(page).toMatch(new RegExp(`Launch"[^>]*color:${colourOf('b_k')}`))
  expect(page).toMatch(/To do"[^>]*color:#ffeedd/)
})
