import { type BoardEdit, boards, isRefusal, scene, viewport } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { CommentPins, CommentsPanel } from '../../../packages/react/src/editor/comments.tsx'
import { Properties } from '../../../packages/react/src/editor/properties.tsx'
import { ScheduleEditor } from '../../../packages/react/src/editor/schedule-editor.tsx'
import { telling } from '../../../packages/react/src/editor/telling.ts'

const nothing = () => {}
const box = (id: string, x: number) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 100, height: 100, label: id, clip: true }) satisfies BoardEdit
function panel(
  chosen: string | undefined,
  tab: 'properties' | 'comments' = 'properties',
  role: 'owner' | 'viewer' = 'owner',
): string {
  const host = new MemoryBoard()
  host.edit([
    box('b_a', 0),
    box('b_b', 300),
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_a' }, to: { id: 'b_b' }, label: 'then' },
    { edit: 'addComment', at: 'b_a', text: 'Mine' },
  ])
  const view = { ...host.view(), role },
    frames = scene(view.reader),
    edges = [...view.reader.edges.values()],
    pins = boards.discussions(view.reader),
    all = new Set(chosen === undefined ? [] : [chosen])
  const props: ComponentProps<typeof Properties> = {
    ...{ host, view, frames, edges, all, chosen, count: all.size, tab, actions: [], pins: isRefusal(pins) ? [] : pins },
    ...{
      active: undefined,
      blocked: new Set(),
      styled: { frames: [], edges: [] },
      movable: { roots: [], lines: [] },
    },
    ...{
      tell: telling(frames, edges),
      touches: false,
      close: undefined,
      can: () => role === 'owner',
      send: () => true,
    },
    ...{ toggle: nothing, show: nothing, select: nothing, choose: nothing, remove: nothing, duplicate: nothing },
    ...{
      commenting: { place: { at: 'board/0/0', says: 'the board' }, written: nothing, nameOf: () => '', visit: nothing },
      crop: undefined,
      startCrop: nothing,
      branch: undefined,
      pickBranch: nothing,
      shut: nothing,
      issue: nothing,
      say: nothing,
      reacting: { react: nothing, me: undefined } as never,
    },
  }
  return renderToStaticMarkup(createElement(Properties, props))
}

test('a comment says when it was written without seconds, as every other date in the app', () => {
  const when = /<time[^>]*dateTime="([^"]*)"[^>]*>([^<]*)</.exec(panel(undefined, 'comments'))
  expect(when?.[2]).toBe(
    new Date(when?.[1] ?? '').toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
  )
})

test('two discussions about the same frame have their marks side by side, so that neither hides the other', () => {
  const host = new MemoryBoard()
  host.edit([
    box('b_a', 0),
    { edit: 'addComment', at: 'b_a', text: 'First' },
    { edit: 'addComment', at: 'b_a', text: 'Second' },
  ])
  const pins = boards.discussions(host.view().reader),
    view = viewport({ width: 800, height: 600, zoom: 1, center: { x: 0, y: 0 } })
  if (isRefusal(pins) || isRefusal(view)) throw new Error('No marks')
  const page = renderToStaticMarkup(
    createElement(CommentPins, {
      pins,
      nameOf: () => 'b_a',
      isNew: () => false,
      draft: undefined,
      viewport: view,
      open: nothing,
    }),
  )
  const places = [...page.matchAll(/translate\(([-\d.]+)px, ?([-\d.]+)px\)/g)].map(([, x, y]) => [Number(x), Number(y)])
  expect(places).toHaveLength(2)
  expect(Math.abs((places[0]?.[0] ?? 0) - (places[1]?.[0] ?? 0))).toBeGreaterThanOrEqual(24)
  expect(places[0]?.[1]).toBe(places[1]?.[1])
})

test('the panel offers the look of the whole board while nothing is chosen, and only the line when a line is', () => {
  expect(panel(undefined)).toContain('Theme')
  const line = panel('e_1')
  expect(line).toContain('Delete connector')
  expect(line).not.toContain('Theme')
})

test('who can only look is told how to read a frame, and never sees an empty panel', () => {
  const page = panel(undefined, 'properties', 'viewer')
  expect(page).toContain('Click a frame to read about it here.')
  expect(page).not.toContain('Theme')
})

test('a schedule offers the row of each task and the free days between two that wait', () => {
  const host = new MemoryBoard(),
    task = { edit: 'addTask', id: 'b_a', start: '2027-01-04', end: '2027-01-06' } as const
  host.edit([
    box('b_a', 0),
    { ...task, task: 'r_1', label: 'Design' },
    { ...task, task: 'r_2', label: 'Build' },
    { edit: 'linkTasks', id: 'b_a', from: 'r_1', to: 'r_2', lag: 3 },
  ])
  const [frame] = scene(host.view().reader)
  if (frame?.calendar === undefined) throw new Error('No schedule')
  const plan = renderToStaticMarkup(
    createElement(ScheduleEditor, { frame, plan: frame.calendar, can: () => true, send: () => true }),
  )
  const numbers = (plan.match(/<input[^>]*type="number"[^>]*>/g) ?? []).map(
    (one) => `${/aria-label="([^"]*)"/.exec(one)?.[1]}: ${/value="([^"]*)"/.exec(one)?.[1]}`,
  )
  expect(numbers).toEqual(['Row of Design: 1', 'Row of Build: 2', 'Free days between Design and Build: 3'])
})

test('whoever wrote a comment can edit it', () => {
  const comments = panel(undefined, 'comments')
  expect(comments).toContain('<p>Mine</p>')
  expect(comments).toMatch(/aria-label="Edit what [^"]+ wrote"/)
})

test('the comments say where they are, what is new to this person and what people think of them', () => {
  const host = new MemoryBoard()
  host.edit([
    { edit: 'addComment', at: 'board/10/20', text: 'Here' },
    { edit: 'addComment', at: 'board/50/60', text: 'There' },
  ])
  const [first] = host.view().reader.margin.comments
  host.edit([{ edit: 'reactToComment', comment: first?.id ?? '', emoji: '👍', on: true }])
  const pins = boards.discussions(host.view().reader)
  if (isRefusal(pins)) throw new Error(pins.message)
  const shown = (seen: ReadonlySet<string> | undefined, me = { id: 'u_other', name: 'Other' }) =>
    renderToStaticMarkup(
      createElement(CommentsPanel, {
        ...{ host: { ...host, edit: host.edit, markSeen: nothing } as never, pins, visit: nothing, issue: nothing },
        ...{ view: { ...host.view(), me, seen }, say: nothing, written: nothing, nameOf: () => 'the board' },
        place: { at: 'board/0/0', says: 'the board' },
      }),
    )
  const fresh = shown(new Set())
  expect(fresh).toContain('New (2)')
  expect(fresh).toContain('Mark all as read')
  expect(fresh).toContain('Comment on the board')
  expect(fresh).toMatch(/👍 from [^"]+/u)
  expect(shown(new Set([String(first?.id)]))).toContain('New (1)')
  const read = shown(new Set(pins.map(({ comment }) => String(comment.id))))
  expect(read).not.toContain('Mark all as read')
  // Where nothing keeps what a person has seen, nothing is called new.
  expect(shown(undefined)).not.toContain('New')
})
