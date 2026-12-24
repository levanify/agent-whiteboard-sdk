import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { type BoardEdit, board, boards, interact, scene, vector, viewport } from '../index.ts'
import { OpenArtifact } from '../kernel/changes/open-artifact.ts'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { textOfBytes } from '../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function host() {
  let id = 0
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
}
const box = { edit: 'addFrame', label: 'Box', x: 0, y: 0, width: 10, height: 10, clip: false } satisfies BoardEdit
const turned = {
  edit: 'styleFrame',
  id: 'b_2',
  preset: 'rect',
  fill: '#eeee00',
  colour: '#000000',
  size: 8,
  bold: false,
  italic: false,
  degrees: 90,
} satisfies BoardEdit
const align = { edit: 'arrangeFrames', axis: 'x', mode: 'start', ids: ['b_1', 'b_3'] } satisfies BoardEdit

function example() {
  expect(board.listed('arrangeFrames')?.role).toBe('editor')
  const session = boards.create('Teams', host())
  value(
    session.edit([
      box,
      { ...box, x: 10, height: 50 },
      { ...box, x: 100 },
      { ...box, x: 120, y: 10, width: 40 },
      { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' },
      { edit: 'reparentFrame', id: 'b_4', parent: 'b_3' },
      turned,
      { ...turned, id: 'b_4', degrees: -90 },
    ]),
  )
  return session
}

test('aligns aggregate rotated bounds and preserves local member offsets across undo and reopen', () => {
  const session = example()
  const before = session.save()
  expect(scene(session.reader).at(1)?.paint).toEqual({ left: -10, top: 20, right: 40, bottom: 30 })
  value(session.edit([align]))
  const after = value(session.save())
  expect(scene(value(boards.open(after, host())).reader)).toMatchObject([
    { x: 0 },
    { x: 10 },
    { x: -10 },
    { x: 10, paint: { left: 25, top: -5, right: 35, bottom: 35 } },
  ])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(session.save()).toEqual(after)
})

test('distributes unequal widths by visible gaps in spatial order', () => {
  expect(board.listed('arrangeFrames')?.role).toBe('editor')
  const session = boards.create('Three', host())
  value(session.edit([box, { ...box, x: 110 }, { ...box, x: 30, width: 20 }]))
  const before = session.save()
  value(session.edit([{ ...align, mode: 'distribute', ids: ['b_2', 'b_1', 'b_3'] }]))
  expect(scene(session.reader).map((item) => item.x)).toEqual([0, 110, 50])
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(scene(session.reader).at(2)?.x).toBe(50)
})

test('refuses overlapping roots, locked members, duplicate IDs and invalid turns atomically', () => {
  const session = example(),
    before = session.save()
  expect(session.edit([{ ...align, ids: ['b_1', 'b_2'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ ...align, ids: ['b_1', 'b_1'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'lockFrame', id: 'b_4', locked: true }, align])).toMatchObject({ refused: 'locked' })
  expect(session.edit([align, { ...turned, degrees: Infinity }])).toMatchObject({ refused: 'invalid' })
  expect(session.save()).toEqual(before)
})

test('tracks descendant geometry and refuses alignment after a child moved', () => {
  const bytes = value(example().save())
  const a = new OpenArtifact(board, bytes),
    b = new OpenArtifact(board, bytes)
  const move = a.request([{ edit: 'moveFrame', id: 'b_2', x: 20, y: 0 }], host().context(), undefined)
  const batch = b.request([align], host().context(), undefined)
  if ('refusal' in move || 'refusal' in batch) throw new Error('Expected two valid edits')
  expect(a.clashes(move.touched, batch.touched)).toBe(true)
  expect(a.accept(batch.edits, undefined)).toMatchObject({ refusal: { refused: 'changed_since' } })
})

test('exports the same rotated face that pointer selection targets', async () => {
  const session = example()
  const camera = value(viewport({ center: { x: 50, y: 50 }, width: 100, height: 100, zoom: 1 }))
  const view = interact(session, camera, 'local')
  expect(view.drag({ space: 'pixel', x: 35, y: 25 })).toMatchObject({ id: 'b_2' })
  expect(view.drag({ space: 'pixel', x: 15, y: 40 })).toMatchObject({ refused: 'deleted' })
  const fonts = await loadFonts((file) => readFile(new URL('../../fonts/' + file, import.meta.url)))
  const svg = value(vector(session.reader, { x: 0, y: 0, width: 100, height: 100 }, fonts))
  expect(textOfBytes(svg.bytes)).toContain('rotate(90 5 25)')
})
