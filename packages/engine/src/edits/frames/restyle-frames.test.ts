import { readFile } from 'node:fs/promises'
import { Schema } from 'effect'
import { beforeAll, expect, test } from 'vitest'
import { type FontBook, loadFonts } from '../../drawing/fonts/font-book.ts'
import { type BoardEdit, board, boards, describeBoard, LocalCopy, vector } from '../../index.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL('../../../fonts/' + file, import.meta.url)))
})
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const context = () => {
  let id = 0
  return {
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-04-01T00:00:00Z',
    upload: () => undefined,
  }
}
const add = (id: string, x: number, label: string) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 200, height: 100, label, clip: true }) satisfies BoardEdit
function setup(...edits: readonly BoardEdit[]) {
  const one = context()
  const session = boards.create('Styles', { context: () => one })
  value(session.edit([add('b_a', 0, 'One'), add('b_b', 300, 'Two'), ...edits]))
  return session
}
const reader = (session: ReturnType<typeof setup>) => {
  if (session.reader === undefined) throw new Error('The board is gone')
  return session.reader
}
const seen = (session: ReturnType<typeof setup>) => reader(session).frames
const svg = (session: ReturnType<typeof setup>) =>
  textOfBytes(value(vector(session.reader, { x: -20, y: -40, width: 560, height: 200 }, fonts)).bytes)

test('changes one property of many frames, keeps the rest, and takes it back in one step', () => {
  const look = { preset: 'cloud', fill: '#aabbcc', colour: '#112233', size: 20, bold: true, italic: false } as const
  const session = setup({ edit: 'styleFrame', id: 'b_a', ...look })
  const before = value(session.save())
  value(session.edit([{ edit: 'restyleFrames', ids: ['b_a', 'b_b'], set: { fill: '#ffdd66', dash: 'dotted' } }]))
  const [a, b] = [...seen(session).values()]
  expect(a?.style).toEqual({ ...look, fill: '#ffdd66', dash: 'dotted' })
  expect(b?.style).toMatchObject({ preset: 'rect', fill: '#ffdd66', dash: 'dotted', size: 14 })
  value(session.edit([{ edit: 'restyleFrames', ids: ['b_a'], set: { dash: null } }]))
  expect(seen(session).values().next().value?.style).toEqual({ ...look, fill: '#ffdd66' })
  value(session.undo())
  value(session.undo())
  expect(value(session.save())).toEqual(before)
  value(session.redo())
  expect(seen(session).values().next().value?.style?.fill).toBe('#ffdd66')
})

test('refuses what is not a style, and changes nothing if one of the frames is locked', () => {
  const session = setup({ edit: 'lockFrame', id: 'b_b', locked: true })
  const before = value(session.save())
  const restyle = (set: object, ids = ['b_a']) => session.edit([{ edit: 'restyleFrames', ids, set } as BoardEdit])
  expect(restyle({ fill: 'red' })).toMatchObject({ refused: 'invalid' })
  expect(restyle({ opacity: 1.2 })).toMatchObject({ refused: 'invalid' })
  expect(restyle({ fill: null })).toMatchObject({ refused: 'invalid' })
  expect(restyle({})).toMatchObject({ refused: 'invalid' })
  expect(restyle({ fill: '#ffffff' }, ['b_a', 'b_a'])).toMatchObject({ refused: 'invalid' })
  expect(restyle({ fill: '#ffffff' }, ['b_a', 'b_none'])).toMatchObject({ refused: 'deleted' })
  expect(restyle({ fill: '#ffffff' }, ['b_a', 'b_b'])).toMatchObject({ refused: 'locked' })
  expect(value(session.save())).toEqual(before)
})

test('two people can change different properties of one frame at the same time', () => {
  const start = value(setup({ edit: 'styleFrame', id: 'b_a', ...lookOf('note') }).save())
  const ann = new LocalCopy(board, start, 1),
    bob = new LocalCopy(board, start, 1)
  const send = (copy: typeof ann, set: object) => {
    const done = copy.edit([{ edit: 'restyleFrames', ids: ['b_a'], set }], context(), 'q', 'Style')
    if ('refusal' in done) throw new Error(done.refusal.message)
    return copy.waiting.at(-1)
  }
  const annSent = send(ann, { fill: '#aaeeff' })
  send(bob, { align: 'left' })
  const lost = bob.take({
    id: 'h_1',
    revision: 2,
    author: 'u_1',
    authorName: 'Ann',
    connection: 'c',
    changeId: 'other',
    at: '2026-04-01T00:00:00Z',
    says: 'Style',
    recorded: annSent?.recorded,
  } as unknown as Parameters<typeof bob.take>[0])
  expect(lost).toEqual([])
  expect(describeBoard(bob.reader).frames[0]?.style).toMatchObject({ fill: '#aaeeff', align: 'left' })
})
const lookOf = (preset: 'note' | 'rect') =>
  ({ preset, fill: '#ffe27a', colour: '#192738', size: 16, bold: false, italic: false }) as const

test('the export draws the border, the text style, lists and the title of a section', () => {
  const session = setup({ edit: 'renameFrame', id: 'b_a', label: 'Milk\nBread' })
  const set = (set: object) => value(session.edit([{ edit: 'restyleFrames', ids: ['b_a'], set } as BoardEdit]))
  set({ borderColour: '#ff0000', borderWidth: 3, dash: 'dashed', opacity: 0.5, fill: 'none' })
  expect(svg(session)).toMatch(/fill="none" stroke="#ff0000" stroke-width="3"[^>]*stroke-dasharray="12 9"/)
  expect(svg(session)).toContain('opacity="0.5"')
  set({ underline: true, strike: true, font: 'Courier New', align: 'right', verticalAlign: 'top' })
  expect(svg(session)).toMatch(/text-anchor="end"[^>]*Liberation Mono[^>]*text-decoration="underline line-through"/)
  const at = (word: string) => Number(new RegExp(`y="(-?[\\d.]+)"[^>]*>${word}<`).exec(svg(session))?.[1])
  expect(at('Milk')).toBeLessThan(30)
  set({ verticalAlign: 'bottom' })
  expect(at('Bread')).toBeGreaterThan(75)
  set({ list: 'numbers', align: 'left' })
  expect(svg(session)).toMatch(/>1\.<.*>Milk<.*>2\.<.*>Bread</)
  set({ preset: 'section', list: null })
  expect(at('Milk…')).toBeLessThan(0)
  expect(svg(session)).not.toContain('Bread')
  set({ preset: 'text', borderColour: null, borderWidth: null, dash: null })
  expect(svg(session).match(/<path/g)).toHaveLength(1)
})

test('a link takes web and mail addresses only, and agents read it with the style', () => {
  const session = setup({ edit: 'restyleFrames', ids: ['b_a'], set: { align: 'left' } })
  const before = value(session.save())
  const link = (link: string | null) => session.edit([{ edit: 'linkFrame', id: 'b_a', link }])
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,x',
    'example.com',
    'https://',
    ' java\nscript:x',
    'file:///x',
    'https://good.example@evil.example',
    'https://ann:secret@evil.example/plan',
    'https://\\good.example@evil.example',
  ])
    expect(link(bad), bad).toMatchObject({ refused: 'invalid' })
  for (const good of ['HTTP://wiki', 'https://example.com:8080/@ann?to=a@b.example', 'https://example.com?a@b'])
    value(link(good))
  for (let i = 0; i < 3; i++) value(session.undo())
  value(link('https://example.com/plan?a=1&b="2"'))
  expect(svg(session)).toContain('<a href="https://example.com/plan?a=1&amp;b=&quot;2&quot;"')
  const [a, b] = describeBoard(reader(session)).frames
  expect(a).toMatchObject({ link: 'https://example.com/plan?a=1&b="2"', style: { align: 'left' } })
  expect(b).not.toHaveProperty('link')
  value(link('mailto:ann@example.com'))
  value(link(null))
  expect(value(session.save())).toEqual(before)
  value(session.undo())
  expect(seen(session).values().next().value?.link).toBe('mailto:ann@example.com')
  const forged = textOfBytes(value(session.save())).replace('mailto:ann@example.com', 'javascript:alert(1)')
  expect(boards.open(bytesOfText(forged), { context })).toMatchObject({ refused: 'invalid' })
})

test('a board from before these properties opens as it was and can use them', () => {
  const old = {
    version: 1,
    title: 'Old',
    frames: [
      {
        id: 'b_1',
        parent: null,
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        label: 'Go on?',
        clip: true,
        locked: false,
        style: {
          preset: 'diamond',
          fill: '#e3eef7',
          colour: '#192738',
          size: 14,
          degrees: 30,
          bold: false,
          italic: true,
        },
      },
      { id: 'b_2', parent: 'b_1', x: 4, y: 4, width: 20, height: 10, label: '', clip: false, locked: false },
    ],
  }
  const session = value(boards.open(bytesOfText(JSON.stringify(old)), { context }))
  expect(JSON.parse(textOfBytes(value(session.save())))).toEqual(old)
  value(session.edit([{ edit: 'restyleFrames', ids: ['b_1', 'b_2'], set: { opacity: 0.4 } }]))
  value(session.undo())
  expect(JSON.parse(textOfBytes(value(session.save())))).toEqual(old)
  const step = {
    kind: 'style',
    id: 'b_1',
    before: old.frames[0]?.style,
    after: { ...old.frames[0]?.style, fill: '#ffffff' },
  }
  expect(Schema.is(board.listed('styleFrame')?.stored ?? Schema.Never)(step)).toBe(true)
})
