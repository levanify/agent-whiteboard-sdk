import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { expect, test } from 'vitest'
import { boards, copyBoard, type BoardEdit } from '../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw Error(result.message)
  return result
}
function host(start = 0) {
  let id = start
  return {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-04-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  }
}
const frame = {
  edit: 'addFrame',
  label: 'Roadmap',
  x: 10,
  y: 20,
  width: 300,
  height: 200,
  clip: true,
} satisfies BoardEdit

test('preserves read-only Board template metadata but never comments or editable checkpoints', () => {
  const original = boards.create('Private', host())
  value(original.edit([frame, { edit: 'addComment', at: 'b_1', text: 'Only here' }]))
  const before = value(original.save())
  expect(new TextDecoder().decode(before)).toContain('Only here')
  const template = value(copyBoard(before, 'Plan', () => '10', { tags: ['Weekly'] }))
  expect(new TextDecoder().decode(template)).not.toContain('Only here')
  const opened = value(boards.open(template, host(20)))
  expect(opened.reader?.template).toEqual({ tags: ['Weekly'] })
  expect(opened.edit([frame])).toMatchObject({ refused: 'locked' })
  expect(opened.edit([{ edit: 'addComment', at: 'b_10', text: 'New' }])).toMatchObject({ refused: 'locked' })
  expect(opened.save()).toEqual(template)
  const access = () => ({ artifact: 'a_1', subject: 'u_1', role: 'editor' })
  expect(boards.offline(template, 0, host(50), access)).toMatchObject({ refused: 'not_allowed' })
  const personal = value(boards.offline(before, 0, host(60), access))
  expect(personal.reload(template, 1, [])).toMatchObject({ refused: 'not_allowed' })
  expect(personal.pending()).toEqual([])
  const copy = value(boards.duplicate(template, 'Month', host(30)))
  expect(copy.reader?.template).toBeUndefined()
  value(copy.edit([frame]))
  expect(copy.reader?.frames.size).toBe(2)
  expect(original.save()).toEqual(before)
})

test('refuses malformed template tags, dangling parents and embedded source references in published Board bytes', () => {
  const box = { id: 'b_1', parent: null, locked: false, clip: true, label: 'Region', x: 0, y: 0, width: 32, height: 32 }
  const snapshot = { version: 1, title: 'Plan', template: { tags: ['Weekly'] }, frames: [box] }
  for (const invalid of [
    { ...snapshot, template: { tags: [' '] } },
    { ...snapshot, template: { tags: [], owner: 'u_1' } },
    { ...snapshot, frames: [{ ...box, parent: 'b_missing' }] },
    { ...snapshot, frames: [{ ...box, sheet: { source: 'a_1', range: 'private' } }] },
  ]) {
    const bytes = new TextEncoder().encode(JSON.stringify(invalid))
    expect(boards.open(bytes, host())).toMatchObject({ refused: 'invalid' })
    expect(boards.duplicate(bytes, 'Copy', host(10))).toMatchObject({ refused: 'invalid' })
    expect(boards.library().publish({ key: 'test', title: 'Bad', tags: [] }, bytes)).toMatchObject({
      refused: 'invalid',
    })
  }
})
