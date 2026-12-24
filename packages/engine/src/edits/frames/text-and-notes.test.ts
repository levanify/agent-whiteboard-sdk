import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { type FontBook, loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  board,
  boards,
  copyBoard,
  describeBoard,
  frameExtras,
  LocalCopy,
  labelMarks,
  reactionPills,
  scene,
  tagsOf,
  vector,
} from '../../index.ts'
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
const context = (author = 'u_1', authorName = 'Ann') => {
  let id = 0
  return {
    ids: { next: () => `${author}${++id}`.replace('_', '') },
    author,
    authorName,
    now: '2026-04-01T00:00:00Z',
    upload: () => undefined,
  }
}
const add = (id: string, x: number, label: string, width = 180) =>
  ({ edit: 'addFrame', id, x, y: 0, width, height: 180, label, clip: true }) satisfies BoardEdit
const note = (id: string) =>
  ({
    edit: 'styleFrame',
    id,
    preset: 'note',
    fill: '#ffe27a',
    colour: '#192738',
    size: 16,
    bold: false,
    italic: false,
  }) satisfies BoardEdit
function setup(...edits: readonly BoardEdit[]) {
  const one = context()
  const session = boards.create('Notes', { context: () => one })
  value(session.edit([add('b_a', 0, 'One two three'), add('b_b', 300, 'Second'), ...edits]))
  return session
}
type Session = ReturnType<typeof setup>
const reader = (session: Session) => {
  if (session.reader === undefined) throw new Error('The board is gone')
  return session.reader
}
const frame = (session: Session, id = 'b_a') => {
  const found = [...reader(session).frames.values()].find((one) => one.id === id)
  if (found === undefined) throw new Error(`No ${id}`)
  return found
}
/** Undo gives back the very bytes from before, and redo the ones from after. */
function comesBack(session: Session, ...edits: readonly BoardEdit[]) {
  const before = value(session.save())
  value(session.edit(edits))
  const after = value(session.save())
  value(session.undo())
  expect(textOfBytes(value(session.save()))).toBe(textOfBytes(before))
  value(session.redo())
  expect(textOfBytes(value(session.save()))).toBe(textOfBytes(after))
}
const svg = (session: Session, height = 240) =>
  textOfBytes(value(vector(session.reader, { x: -20, y: -40, width: 560, height }, fonts)).bytes)
const words = (session: Session, id = 'b_a') => labelMarks(frame(session, id), fonts).marks
const plainWords = (text: string | undefined) => text?.replaceAll('\u00a0', ' ')

const oldBoard = JSON.stringify({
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
      label: 'As it was',
      clip: true,
      locked: false,
      style: { preset: 'note', fill: '#ffdd66', colour: '#102040', size: 16, bold: false, italic: false },
    },
  ],
})
test('an older board opens unchanged, and an edit that was stored before still replays', () => {
  const one = context()
  const session = value(boards.open(bytesOfText(oldBoard), { context: () => one }))
  expect(textOfBytes(value(session.save()))).toBe(oldBoard)
  expect(Object.keys(frame(session, 'b_1'))).not.toEqual(
    expect.arrayContaining(['tags', 'reactions', 'runs', 'language']),
  )
  const copy = new LocalCopy(board, bytesOfText(oldBoard), 1)
  copy.take({
    id: 'h_1',
    changeId: 'change-1',
    revision: 2,
    by: 'u_1',
    byName: 'Ann',
    when: '2026-04-01T00:00:00Z',
    says: 'Rename',
    recorded: {
      edits: [
        {
          edit: 'renameFrame',
          version: 1,
          recorded: { kind: 'label', id: 'b_1', before: 'As it was', after: 'As it is' },
        },
      ],
      undo: [],
    },
  } as unknown as Parameters<typeof copy.take>[0])
  expect([...copy.reader.frames.values()][0]?.label).toBe('As it is')
})

test('tags go on several frames as one change, keep the colour that the board knows, and come off again', () => {
  const session = setup()
  comesBack(session, {
    edit: 'tagFrames',
    ids: ['b_a', 'b_b'],
    add: [{ name: 'Risk', colour: '#ffc9b0' }, { name: 'Q3' }],
  })
  expect(frame(session).tags?.map(({ name }) => name)).toEqual(['Q3', 'Risk'])
  expect(new Set(frame(session).tags?.map(({ colour }) => colour)).size).toBe(2)
  value(session.edit([{ edit: 'tagFrames', ids: ['b_a'], remove: ['q3'] }]))
  value(session.edit([add('b_c', 600, 'Third'), { edit: 'tagFrames', ids: ['b_c'], add: [{ name: ' risk ' }] }]))
  expect(frame(session, 'b_c').tags).toEqual([{ name: 'Risk', colour: '#ffc9b0' }])
  expect(tagsOf(reader(session)).map(({ name, ids }) => [name, ids.length])).toEqual([
    ['Q3', 1],
    ['Risk', 3],
  ])
  const found = describeBoard(reader(session), { tag: 'q3' })
  expect(found.frames.map(({ id }) => id)).toEqual(['b_b'])
  expect(found.tags).toContainEqual({ name: 'Risk', colour: '#ffc9b0', frames: 3 })
  expect(describeBoard(reader(session), { text: 'risk' }).frames).toHaveLength(3)
  comesBack(session, { edit: 'tagFrames', ids: ['b_a'], remove: ['Risk'] })
  expect('tags' in frame(session)).toBe(false)
  expect(session.edit([{ edit: 'tagFrames', ids: ['b_a'], remove: ['Risk'] }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'a\nb' }] }])).toMatchObject({
    refused: 'invalid',
  })
  value(session.edit([{ edit: 'lockFrame', id: 'b_a', locked: true }]))
  expect(session.edit([{ edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'New' }] }])).toMatchObject({
    refused: 'locked',
  })
})

test('two people put different tags on one note, and the same tag only once', () => {
  const start = value(setup().save())
  const asked = (author: string, name: string, changeId: string) => {
    const copy = new LocalCopy(board, start, 1)
    const waiting = copy.edit(
      [{ edit: 'tagFrames', ids: ['b_a'], add: [{ name, colour: '#c4dcfb' }] }],
      context(author),
      changeId,
      'Tag',
    )
    if ('refusal' in waiting) throw new Error(waiting.refusal.message)
    return { copy, waiting }
  }
  const first = asked('u_1', 'One', 'change-1'),
    second = asked('u_2', 'Two', 'change-2'),
    same = asked('u_3', 'One', 'change-3')
  const change = (from: typeof first, revision: number) =>
    ({
      id: `h_${revision}`,
      changeId: from.waiting.changeId,
      revision,
      by: 'u_1',
      byName: 'Ann',
      when: '2026-04-01T00:00:00Z',
      says: 'Tag',
      recorded: from.waiting.recorded,
    }) as unknown as Parameters<typeof first.copy.take>[0]
  second.copy.take(change(first, 2))
  expect([...second.copy.reader.frames.values()][0]?.tags?.map(({ name }) => name)).toEqual(['One', 'Two'])
  same.copy.take(change(first, 2))
  expect([...same.copy.reader.frames.values()][0]?.tags).toHaveLength(1)
})

test('one of each emoji for each person, and taking one back leaves the others', () => {
  let who = context('u_1', 'Ann')
  const session = boards.create('Reactions', { context: () => who })
  value(session.edit([add('b_a', 0, 'Idea')]))
  const react = (emoji: '👍' | '🎉', on = true) => ({ edit: 'reactToFrame', id: 'b_a', emoji, on }) satisfies BoardEdit
  comesBack(session, react('👍'))
  expect(session.edit([react('👍')])).toMatchObject({ refused: 'invalid' })
  who = context('u_2', 'Bob')
  value(session.edit([react('👍'), react('🎉')]))
  expect(session.edit([react('🎉'), react('🎉')])).toMatchObject({ refused: 'invalid' })
  comesBack(session, react('👍', false))
  expect(frame(session).reactions?.map(({ emoji, byName }) => [emoji, byName])).toEqual([
    ['🎉', 'Bob'],
    ['👍', 'Ann'],
  ])
  expect(reactionPills(frame(session), fonts).map(({ emoji, by }) => [emoji, by.length])).toEqual([
    ['🎉', 1],
    ['👍', 1],
  ])
  expect(
    session.edit([{ edit: 'reactToFrame', id: 'b_a', emoji: 'x', on: true } as unknown as BoardEdit]),
  ).toMatchObject({ refused: 'invalid' })
})

test('copies and templates carry tags and styled text along, and no reactions', () => {
  const session = setup(
    { edit: 'tagFrames', ids: ['b_a'], add: [{ name: 'Risk' }] },
    { edit: 'reactToFrame', id: 'b_a', emoji: '👍', on: true },
    { edit: 'writeFrame', id: 'b_a', runs: [{ text: 'One ' }, { text: 'two', bold: true }] },
  )
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_a'], x: 0, y: 500 }]))
  const twin = [...reader(session).frames.values()].find(({ y }) => y === 500)
  expect(twin).toMatchObject({ tags: [{ name: 'Risk' }], runs: [{ text: 'One ' }, { text: 'two', bold: true }] })
  expect(twin?.reactions).toBeUndefined()
  let id = 0
  const copy = value(copyBoard(value(session.save()), 'Copy', () => String(++id)))
  expect(textOfBytes(copy)).toContain('"bold":true')
  expect(textOfBytes(copy)).not.toContain('reactions')
})

test('many notes come at once in rows, and go with one undo', () => {
  const session = setup()
  comesBack(session, { edit: 'insertNotes', notes: ['a', 'b', 'c', 'd', 'x'.repeat(300)], x: 1000, y: 50 })
  const notes = [...reader(session).frames.values()].slice(2)
  expect(notes.map(({ label, x, y }) => [label.slice(0, 1), x, y])).toEqual([
    ['a', 1000, 50],
    ['b', 1200, 50],
    ['c', 1400, 50],
    ['d', 1000, 250],
    ['x', 1200, 250],
  ])
  expect(notes[0]?.style).toMatchObject({ preset: 'note', size: 16 })
  expect(notes[4]?.style?.size).toBeLessThan(16)
  value(session.edit([{ edit: 'insertNotes', notes: ['e', 'f'], x: 0, y: 900, columns: 1, fill: '#c4dcfb' }]))
  expect([...reader(session).frames.values()].slice(-2).map(({ x, y }) => [x, y])).toEqual([
    [0, 900],
    [0, 1100],
  ])
  expect(session.edit([{ edit: 'insertNotes', notes: ['a'], x: 0, y: 0, fill: 'red' }])).toMatchObject({
    refused: 'invalid',
  })
})

test('part of a label gets its own look, and the drawing, the lines and the export agree', () => {
  const session = setup(note('b_a'))
  comesBack(session, {
    edit: 'writeFrame',
    id: 'b_a',
    runs: [
      { text: 'One ' },
      { text: 'two', bold: true, colour: '#c22f2f' },
      { text: ' and ' },
      { text: 'the plan', link: 'https://example.com/plan' },
    ],
  })
  expect(frame(session).label).toBe('One two and the plan')
  const { marks, links } = labelMarks(frame(session), fonts)
  expect(marks.map(({ text }) => plainWords(text)).join('')).toContain('One two and ')
  expect(marks.find(({ text }) => text === 'two')?.at).toMatchObject({ 'font-weight': 'bold', fill: '#c22f2f' })
  expect(new Set(links.map(({ link }) => link))).toEqual(new Set(['https://example.com/plan']))
  const line = marks.filter(({ at }) => at['y'] === marks[0]?.at['y'])
  for (const [i, { at }] of line.entries()) if (i > 0) expect(at['x']).toBeGreaterThan(Number(line[i - 1]?.at['x']))
  const drawn = svg(session)
  expect(drawn).toContain('<a href="https://example.com/plan"')
  for (const { at } of marks) expect(drawn).toContain(`x="${at['x']}"`)
  expect(
    session.edit([{ edit: 'writeFrame', id: 'b_a', runs: [{ text: 'x', link: 'javascript:alert(1)' }] }]),
  ).toMatchObject({ refused: 'invalid' })
})

test('new words keep the looks around them, and a text without looks is stored as before', () => {
  const session = setup({
    edit: 'writeFrame',
    id: 'b_a',
    runs: [{ text: 'One ' }, { text: 'two', bold: true }, { text: ' three' }],
  })
  const runsAfter = (label: string) => {
    value(session.edit([{ edit: 'renameFrame', id: 'b_a', label }]))
    const { runs } = frame(session)
    value(session.undo())
    return runs?.map(({ text, bold }) => [text, bold === true])
  }
  expect(runsAfter('One twofold three')).toEqual([
    ['One ', false],
    ['twofold', true],
    [' three', false],
  ])
  expect(runsAfter('Zero, One two three')).toEqual([
    ['Zero, One ', false],
    ['two', true],
    [' three', false],
  ])
  expect(runsAfter('One two two three')).toEqual([
    ['One ', false],
    ['two', true],
    [' two three', false],
  ])
  expect(runsAfter('')).toBeUndefined()
  comesBack(session, { edit: 'renameFrame', id: 'b_a', label: 'One three' })
  expect('runs' in frame(session)).toBe(false)
  value(session.edit([{ edit: 'writeFrame', id: 'b_a', runs: [{ text: '👍', bold: true }, { text: '👎' }] }]))
  value(session.edit([{ edit: 'renameFrame', id: 'b_a', label: '👍👏' }]))
  expect(frame(session).runs?.every(({ text }) => text.isWellFormed())).toBe(true)
})

test('two people who write in one text do not mix it up: the later one is told', () => {
  const start = value(
    setup({ edit: 'writeFrame', id: 'b_a', runs: [{ text: 'One ' }, { text: 'two', bold: true }] }).save(),
  )
  const mine = new LocalCopy(board, start, 1),
    theirs = new LocalCopy(board, start, 1)
  const wrote = mine.edit([{ edit: 'renameFrame', id: 'b_a', label: 'One two!' }], context(), 'change-1', 'Write')
  if ('refusal' in wrote) throw new Error(wrote.refusal.message)
  theirs.edit(
    [{ edit: 'writeFrame', id: 'b_a', runs: [{ text: 'Other', italic: true }] }],
    context('u_2'),
    'change-2',
    'Write',
  )
  theirs.take({
    id: 'h_2',
    changeId: 'change-1',
    revision: 2,
    by: 'u_1',
    byName: 'Ann',
    when: '2026-04-01T00:00:00Z',
    says: 'Write',
    recorded: wrote.recorded,
  } as unknown as Parameters<typeof theirs.take>[0])
  expect([...theirs.reader.frames.values()][0]).toMatchObject({
    label: 'One two!',
    runs: [{ text: 'One ' }, { text: 'two!', bold: true }],
  })
})

test('code keeps its spaces and tabs in fixed-width letters, and shows its language', () => {
  const code = 'def f(x):\n\treturn x  # hi\n'
  const session = setup({ edit: 'renameFrame', id: 'b_a', label: code })
  comesBack(session, {
    edit: 'restyleFrames',
    ids: ['b_a'],
    set: { preset: 'code', fill: '#f5f7fa', language: 'python' },
  })
  expect(frame(session).label).toBe(code)
  const marks = words(session)
  expect(marks.map(({ text }) => text)).toContain('python')
  const first = marks.find(({ text }) => text === 'def'),
    second = marks.find(({ text }) => text?.endsWith('return') === true)
  expect(first?.at['font-family']).toContain('Liberation Mono')
  expect(second?.at['fill']).toBe(first?.at['fill'])
  const indent = marks.find(({ text }) => /^\u00a0{4}$/.test(text ?? ''))
  const letter = 13 * 0.6
  expect(Number(second?.at['x']) - Number(indent?.at['x'])).toBeCloseTo(4 * letter, 0)
  expect(marks.map(({ text }) => text)).toContain('# hi')
  expect(svg(session)).toContain('\u00a0')
  value(session.edit([{ edit: 'restyleFrames', ids: ['b_a'], set: { language: null } }]))
  expect(new Set(words(session).map(({ at }) => at['fill'])).size).toBe(1)
})

test('several spaces in a label are drawn as they are measured', () => {
  const session = setup({ edit: 'renameFrame', id: 'b_a', label: 'a   b' })
  expect(words(session).map(({ text }) => text)).toEqual(['a \u00a0\u00a0b'])
})

test('tags and reactions are drawn on every kind of frame, inside what the board says it paints', () => {
  const session = setup(
    note('b_a'),
    add('b_t', 600, 'Table', 240),
    {
      edit: 'setBoardTable',
      id: 'b_t',
      columns: [{ id: 'c_1', label: 'Name', width: 240 }],
      rows: [{ id: 'r_1', height: 40, cells: ['x'] }],
    },
    { edit: 'tagFrames', ids: ['b_a', 'b_b', 'b_t'], add: [{ name: 'Risk', colour: '#192738' }] },
    { edit: 'reactToFrame', id: 'b_a', emoji: '👍', on: true },
    { edit: 'reactToFrame', id: 'b_t', emoji: '👍', on: true },
  )
  for (const item of scene(reader(session))) {
    const marks = frameExtras(item, fonts)
    expect(marks.map(({ text }) => text)).toContain('Risk')
    for (const { tag, at } of marks)
      if (tag === 'rect') {
        expect(item.y + Number(at['y']) + Number(at['height'])).toBeLessThanOrEqual(item.paint?.bottom ?? 0)
        expect(Number(at['x']) + Number(at['width'])).toBeLessThanOrEqual(item.width)
      }
  }
  // The label makes room for the tags in a note, and does not in a table, where they hang below.
  const chip = (id: string) => frameExtras(frame(session, id), fonts).find(({ tag }) => tag === 'rect')?.at['y']
  expect(Number(chip('b_a'))).toBeLessThan(180)
  expect(Number(chip('b_t'))).toBeGreaterThan(180)
  expect(Math.max(...words(session).map(({ at }) => Number(at['y'])))).toBeLessThan(Number(chip('b_a')))
  expect(svg(session)).toContain('>Risk<')
  value(
    session.edit([
      { edit: 'tagFrames', ids: ['b_a'], add: Array.from({ length: 19 }, (_, i) => ({ name: `A long tag ${i}` })) },
    ]),
  )
  expect(frameExtras(frame(session), fonts).some(({ text }) => /^\+\d+$/.test(text ?? ''))).toBe(true)
})
