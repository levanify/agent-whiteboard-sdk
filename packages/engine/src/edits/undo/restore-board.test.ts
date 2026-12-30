import { expect, test } from 'vitest'
import {
  type Board,
  type BoardReader,
  board,
  boardSwap,
  differences,
  isRefusal,
  OpenArtifact,
  preview,
  type RawEdit,
  wordsOn,
} from '../../index.ts'

let next = 0
const context = {
  ids: { next: () => String(++next) },
  author: 'u_1',
  authorName: 'Ann',
  isOwner: true,
  now: '2026-01-01T00:00:00Z',
  upload: () => undefined,
}
const settle = { now: context.now, fresh: 'no' } as const
function done<T extends object>(result: T) {
  if ('refusal' in result) throw new Error(JSON.stringify(result.refusal))
  return result as Exclude<T, { refusal: unknown }>
}
const box = (id: string, x: number, label = id) => ({
  edit: 'addFrame',
  id: `b_${id}`,
  x,
  y: 0,
  width: 100,
  height: 60,
  label,
  clip: true,
})
const link = (from: string, to: string) => ({
  edit: 'connectFrames',
  from: { id: `b_${from}`, side: 'right' },
  to: { id: `b_${to}`, side: 'left' },
  label: '',
})
function open(...edits: readonly RawEdit[]) {
  const file = new OpenArtifact(board, board.empty('Plan'))
  const edit = (...more: readonly RawEdit[]) => done(file.request(more, context, settle))
  if (edits.length > 0) edit(...edits)
  return {
    file,
    edit,
    copy: () => new OpenArtifact(board, file.save()),
    text: () => new TextDecoder().decode(file.save()),
  }
}
function restore({ file }: ReturnType<typeof open>, old: OpenArtifact<BoardReader, Board>) {
  const step = boardSwap(file.reader, old.reader)
  if (step === undefined) throw new Error('Nothing differs')
  return done(file.accept([step], settle, {}, 'undo'))
}

test('an old version comes back in one step, layers and all, and undo puts the newer one back', () => {
  const plan = open(box('one', 0), box('two', 200), box('three', 400), link('one', 'two'))
  const old = plan.copy(),
    [edge] = plan.file.reader.edges.keys()
  plan.edit({ edit: 'renameFrame', id: 'b_one', label: 'First' })
  plan.edit({ edit: 'disconnectFrames', id: edge }, { edit: 'deleteFrame', id: 'b_two' })
  plan.edit(box('four', 600), { edit: 'reparentFrame', id: 'b_four', parent: 'b_three' })
  plan.edit({ edit: 'lockFrame', id: 'b_three', locked: true })
  const newer = plan.text()
  const step = restore(plan, old)
  expect(plan.text()).toBe(new TextDecoder().decode(old.save()))
  expect(step.edits).toHaveLength(1)
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(newer)
  expect(boardSwap(plan.file.reader, plan.copy().reader)).toBeUndefined()
})

test('comments stay when a version is restored, unless their frame goes', () => {
  const plan = open(box('one', 0))
  const old = plan.copy()
  plan.edit(box('two', 200), { edit: 'addComment', at: 'b_one', text: 'Keep me' })
  plan.edit({ edit: 'addComment', at: 'b_two', text: 'I go with my frame' })
  const step = restore(plan, old)
  const said = () => plan.file.reader.margin.comments.map((comment) => String(comment.text)).sort()
  expect(said()).toEqual(['Keep me'])
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(said()).toEqual(['I go with my frame', 'Keep me'])
})

test('connectors come back in their order, and reactions stay as they are now', () => {
  const plan = open(box('one', 0), box('two', 200), link('one', 'two'), link('two', 'one'), link('one', 'two'))
  const react = (on: boolean) => ({ edit: 'reactToFrame', id: 'b_one', emoji: '👍', on })
  plan.edit(react(true))
  const old = plan.copy(),
    [lowest] = plan.file.reader.edges.keys(),
    order = () => [...plan.file.reader.edges.keys()],
    before = order()
  plan.edit({ edit: 'disconnectFrames', id: lowest }, react(false), { edit: 'renameFrame', id: 'b_one', label: 'Two' })
  const newer = plan.text()
  const step = restore(plan, old)
  expect(order()).toEqual(before)
  expect(plan.file.reader.frames.get('b_one' as never)).toMatchObject({ label: 'one' })
  expect(plan.file.reader.frames.get('b_one' as never)).not.toHaveProperty('reactions')
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(newer)
})

test('a restore cannot be undone once somebody has built on it', () => {
  const plan = open(box('one', 0))
  const old = plan.copy()
  plan.edit({ edit: 'deleteFrame', id: 'b_one' }, box('two', 0))
  const step = restore(plan, old)
  plan.edit(box('inside', 10), { edit: 'reparentFrame', id: 'b_inside', parent: 'b_one' })
  expect(plan.file.accept(step.undo, settle, {}, 'undo')).toMatchObject({ refusal: { refused: 'changed_since' } })
  expect(plan.file.reader.frames.size).toBe(2)
})

test('what changed is told in plain words, with the place to look at', () => {
  const plan = open(box('login', 0, 'Login'), box('pay', 200, 'Pay'), box('old', 400, 'Old'), link('login', 'pay'))
  const old = plan.copy()
  plan.edit(
    { edit: 'renameFrame', id: 'b_login', label: 'Sign in' },
    { edit: 'moveFrame', id: 'b_login', x: 10, y: 5 },
    { edit: 'resizeFrame', id: 'b_pay', width: 120, height: 60 },
    { edit: 'deleteFrame', id: 'b_old' },
    box('new', 600, 'Receipt'),
    link('pay', 'new'),
    { edit: 'addComment', at: 'b_pay', text: 'Which cards?' },
  )
  const found = differences(old.reader, plan.file.reader)
  expect(found.map((one) => one.says)).toEqual([
    'Changed the text “Login” to “Sign in”, moved it',
    'Resized “Pay”',
    'Added “Receipt”',
    'Removed “Old”',
    'Connected “Pay” to “Receipt”',
    'Added the comment “Which cards?” by Ann on “Pay”',
  ])
  expect(found[3]).toMatchObject({ kind: 'removed', box: { x: 400, y: 0, width: 100, height: 60 } })
  expect(differences(old.reader, old.reader)).toEqual([])
})

test('the words and the small picture of a board come from what is on it', () => {
  const plan = open(box('one', 0, 'Ship\n<today>'), box('two', 200), { ...link('one', 'two'), label: 'then' })
  plan.edit({ edit: 'addComment', at: 'b_two', text: 'Really?' })
  expect(wordsOn(plan.file.reader)).toEqual(['Ship <today>', 'two', 'then', 'Really?'])
  const svg = preview(plan.file.reader)
  expect(svg).toContain('Ship')
  expect(svg).toContain('two')
  expect(preview(open().file.reader)).not.toContain('NaN')
  const many = open()
  for (let at = 0; at < 10; at++) many.edit(...Array.from({ length: 100 }, (_, i) => box(`${at}x${i}`, i * 120 + at)))
  expect(preview(many.file.reader).length).toBeLessThan(60_000)
})

test('search and the small picture know tables, charts, cards, tags and speaker notes', () => {
  const plan = open(box('one', 0), box('card', 400, 'Ship'))
  plan.edit(
    { edit: 'setCard', id: 'b_card', person: 'Ana', description: 'With the new checkout' },
    { edit: 'tagFrames', ids: ['b_card'], add: [{ name: 'Risk' }] },
    { edit: 'setSlide', id: 'b_one', notes: 'Start with the numbers' },
    {
      edit: 'setBoardTable',
      id: 'b_one',
      columns: [
        { id: 'c_1', label: 'Region', width: 90 },
        { id: 'c_2', label: 'Orders', width: 90 },
      ],
      rows: [
        { id: 'r_1', height: 24, cells: ['East', 30] },
        { id: 'r_2', height: 24, cells: ['West', 50] },
      ],
    },
    { edit: 'addChart', table: 'b_one', kind: 'column', title: 'Orders by region' },
  )
  expect(wordsOn(plan.file.reader)).toEqual(
    expect.arrayContaining([
      'Ana',
      'With the new checkout',
      'Risk',
      'Start with the numbers',
      'West',
      'Orders by region',
    ]),
  )
  const small = preview(plan.file.reader)
  for (const shown of ['Ana', 'West', 'Orders by region']) expect(small).toContain(shown)
})

test('deleting one of thousands of frames records only a little, and older records still play', () => {
  const plan = open()
  for (let at = 0; at < 20; at++) plan.edit(...Array.from({ length: 100 }, (_, i) => box(`${at}x${i}`, i * 120)))
  const before = [...plan.file.reader.frames.keys()]
  const gone = ['b_3x7', 'b_3x8', 'b_3x9']
  const step = plan.edit(...gone.map((id) => ({ edit: 'deleteFrame', id })))
  expect(JSON.stringify(step.undo).length).toBeLessThan(3_000)
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect([...plan.file.reader.frames.keys()]).toEqual(before)

  const again = plan.edit({ edit: 'deleteFrame', id: 'b_3x7' })
  const [undo] = again.undo
  const older = { ...undo, recorded: { ...(undo?.recorded as object), order: before } }
  plan.file.replay({ edits: [older as (typeof again.undo)[number]] })
  expect([...plan.file.reader.frames.keys()]).toEqual(before)
  expect(isRefusal(plan.file.reader)).toBe(false)
})

test('an older version brings its theme back, and the undo of that the newer one', () => {
  const plan = open(box('one', 0))
  const old = plan.copy()
  plan.edit({ edit: 'setTheme', theme: 'ocean' })
  const newer = plan.text()
  expect(differences(old.reader, plan.file.reader)[0]?.says).toBe('Gave the board the theme Ocean')
  const step = restore(plan, old)
  expect(plan.file.reader.theme).toBeUndefined()
  expect(plan.text()).toBe(new TextDecoder().decode(old.save()))
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(newer)
})

test('a board that is empty in both versions still gets its theme back', () => {
  const plan = open()
  const old = plan.copy()
  plan.edit({ edit: 'setTheme', theme: 'ocean' })
  restore(plan, old)
  expect(plan.file.reader.theme).toBeUndefined()
})

test('an older version brings its background back, and the undo of that the newer one', () => {
  const plan = open(box('one', 0))
  const old = plan.copy()
  plan.edit({ edit: 'setBackground', colour: '#fbf7ec', pattern: 'dots' })
  const newer = plan.text(),
    step = restore(plan, old)
  expect(plan.text()).toBe(new TextDecoder().decode(old.save()))
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(newer)
})
test('an undo that is refused half way leaves the layers as they were', () => {
  const plan = open(box('plan', 0), box('next', 200), link('plan', 'next')),
    rename = (label: string) => ({ edit: 'renameFrame', id: 'b_plan', label }),
    mine = plan.edit(rename('Plan A'), { edit: 'duplicateFrames', ids: ['b_plan', 'b_next'], x: 0, y: 300 }),
    layers = () => [[...plan.file.reader.frames.keys()], [...plan.file.reader.edges.keys()]]
  expect(layers().map(({ length }) => length)).toEqual([4, 2])
  // Others put something in front of it, and change what comes last in the undo.
  plan.edit(box('cover', 0), box('other', 200), link('cover', 'other'), rename('Plan B'))
  const [before, text] = [layers(), plan.text()]
  expect(plan.file.accept(mine.undo, settle, {}, 'undo')).toMatchObject({ refusal: { refused: 'changed_since' } })
  expect(layers()).toEqual(before)
  expect(plan.text()).toBe(text)
})
