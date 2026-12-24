import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  boards,
  checkBoard,
  copyBoard,
  describeBoard,
  differences,
  find,
  vector,
  wordsOn,
} from '../../index.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { dot } from '../../pairs/kinds.ts'
import { accept, ask, opened as openedFile } from '../../pairs/walk.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

const fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
const plain = { parent: null, y: 0, width: 160, height: 80, clip: false, locked: false }
const file = (...more: readonly object[]) =>
  bytesOfText(
    JSON.stringify({
      version: 1,
      title: 'Shop',
      frames: [
        { ...plain, id: 'b_1', x: 0, label: 'Orders' },
        { ...plain, id: 'b_2', x: 300, width: 80, label: 'photo.png', artwork: dot },
        ...more,
      ],
    }),
  )
function opened(bytes = file()) {
  let id = 0
  return value(
    boards.open(bytes, {
      context: () => ({
        ids: { next: () => `new${++id}` },
        author: 'u_1',
        now: '2026-01-01T00:00:00Z',
        upload: () => undefined,
      }),
    }),
  )
}
const readerOf = (session: ReturnType<typeof opened>) => value(session.reader)
const text = (session: ReturnType<typeof opened>) => textOfBytes(value(session.save()))
const said = (session: ReturnType<typeof opened>, id: string) =>
  describeBoard(readerOf(session)).frames.find((frame) => frame.id === id) as Record<string, unknown> | undefined

const both: readonly BoardEdit[] = [
  { edit: 'describeFrame', id: 'b_1', alt: ' Orders go to the store ' },
  { edit: 'describeFrame', id: 'b_2', alt: 'The shop front' },
]

test('a description is read back, found and replaced, and undo gives the board as it was', () => {
  const session = opened(),
    before = text(session)
  value(session.edit(both))
  expect(said(session, 'b_1')).toMatchObject({ alt: 'Orders go to the store' })
  expect(said(session, 'b_2')).toMatchObject({ picture: { alt: 'The shop front' } })
  expect(describeBoard(readerOf(session), { text: 'the STORE' }).frames.map(({ id }) => id)).toEqual(['b_1'])
  expect(wordsOn(readerOf(session))).toEqual(expect.arrayContaining(['Orders go to the store', 'The shop front']))
  expect(find(readerOf(session), { text: 'store' })).toMatchObject([{ key: 'b_1/alt', kind: 'alt' }])
  value(session.edit([{ edit: 'replaceText', find: 'store', by: 'depot' }]))
  expect(said(session, 'b_1')).toMatchObject({ alt: 'Orders go to the depot' })
  value(session.undo())
  value(session.undo())
  expect(text(session)).toBe(before)
  value(session.redo())
  value(session.edit([{ edit: 'describeFrame', id: 'b_1', alt: null }]))
  expect(said(session, 'b_1')).not.toHaveProperty('alt')
})

test('values of programs are set one by one, read back by name, and undone', () => {
  const session = opened(),
    before = text(session)
  value(session.edit([{ edit: 'setFrameData', id: 'b_1', data: { ticket: 'SHOP-1', owner: 'ops' } }]))
  value(session.edit([{ edit: 'setFrameData', id: 'b_1', data: { owner: null, 'crm:id': '7' } }]))
  expect(said(session, 'b_1')).toMatchObject({ data: { ticket: 'SHOP-1', 'crm:id': '7' } })
  expect(describeBoard(readerOf(session), { text: 'shop-1' }).frames.map(({ id }) => id)).toEqual(['b_1'])
  value(session.undo())
  value(session.undo())
  expect(text(session)).toBe(before)
})

test.each([
  [{ edit: 'setFrameData', id: 'b_1', data: { 'no spaces': 'x' } }, 'Choose another name than "no spaces"'],
  [{ edit: 'setFrameData', id: 'b_1', data: {} }, 'has these values already'],
  [
    { edit: 'setFrameData', id: 'b_1', data: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`v${i}`, ''])) },
    'at most 20 values',
  ],
  [{ edit: 'describeFrame', id: 'b_9', alt: 'x' }, 'Choose an existing frame'],
] as const)('%j is refused', (edit, says) => {
  const session = opened(),
    before = text(session),
    no = session.edit([edit as BoardEdit])
  expect(isRefusal(no) && no.message).toContain(says)
  expect(text(session)).toBe(before)
})

test('a locked frame keeps its description and its values', () => {
  const session = opened(file({ ...plain, id: 'b_3', x: 600, label: 'Fixed', locked: true }))
  for (const edit of [
    { edit: 'describeFrame', id: 'b_3', alt: 'x' },
    { edit: 'setFrameData', id: 'b_3', data: { a: 'b' } },
  ] as const)
    expect(session.edit([edit])).toMatchObject({ refused: 'locked' })
})

test('two people can set different values and a description at the same time', () => {
  const change = (...edits: readonly RawEdit[]) => {
    const done = ask(openedFile(file()), edits)
    if (isRefusal(done)) throw new Error(done.message)
    return done
  }
  const ann = change({ edit: 'setFrameData', id: 'b_1', data: { ticket: 'SHOP-1' } }),
    bob = change(
      { edit: 'setFrameData', id: 'b_1', data: { owner: 'ops' } },
      { edit: 'describeFrame', id: 'b_1', alt: 'All orders' },
    ),
    same = change({ edit: 'setFrameData', id: 'b_1', data: { ticket: 'SHOP-2' } })
  const server = openedFile(file())
  server.replay(ann)
  expect(accept(server, bob.edits, ann.touched)).toHaveProperty('undo')
  expect(server.reader.frames.values().next().value).toMatchObject({
    alt: 'All orders',
    data: [
      { name: 'owner', value: 'ops' },
      { name: 'ticket', value: 'SHOP-1' },
    ],
  })
  expect(accept(server, same.edits, ann.touched)).toMatchObject({ refused: 'changed_since' })
})

test('copies of a frame and of a board have both, and a comparison names both', () => {
  const session = opened(),
    old = readerOf(opened())
  value(session.edit([...both, { edit: 'setFrameData', id: 'b_1', data: { ticket: 'SHOP-1' } }]))
  const saved = value(session.save())
  expect(differences(old, readerOf(session)).map(({ says }) => says)).toEqual([
    'Described what is on “Orders”, changed the data that programs keep on it',
    'Described what is on “photo.png”',
  ])
  let id = 0
  expect(textOfBytes(value(copyBoard(saved, 'Copy', () => `copy${++id}`)))).toContain('SHOP-1')
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_1'], x: 0, y: 200 }]))
  const copies = [...readerOf(session).frames.values()].filter(({ label }) => label === 'Orders')
  expect(copies.map(({ alt, data }) => [alt, data?.[0]?.value])).toEqual([
    ['Orders go to the store', 'SHOP-1'],
    ['Orders go to the store', 'SHOP-1'],
  ])
})

test('a drawing carries the description', () => {
  const session = opened()
  value(session.edit(both))
  const reader = readerOf(session)
  const svg = textOfBytes(value(vector(reader, { x: -10, y: -10, width: 500, height: 200 }, fonts)).bytes)
  expect(svg).toContain('<title>Orders go to the store</title>')
  expect(svg).toContain('<title>The shop front</title>')
})

test('check_board hints at pictures without a description and sections without a title', () => {
  const session = opened(file({ ...plain, id: 'b_3', x: 0, y: 400, width: 400, height: 300, label: '' }))
  value(
    session.edit([
      {
        edit: 'styleFrame',
        id: 'b_3',
        preset: 'section',
        fill: '#ffffff',
        colour: '#192738',
        size: 16,
        bold: false,
        italic: false,
      },
    ]),
  )
  const hints = () => checkBoard(readerOf(session), fonts).filter(({ fault }) => fault === 'description')
  expect(hints()).toMatchObject([
    { ids: ['b_2'], isHint: true, says: expect.stringContaining('describeFrame') },
    { ids: ['b_3'], isHint: true, says: expect.stringContaining('renameFrame') },
  ])
  value(session.edit([...both, { edit: 'renameFrame', id: 'b_3', label: 'Store' }]))
  expect(hints()).toEqual([])
})
