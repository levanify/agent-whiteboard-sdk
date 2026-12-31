import { expect, test } from 'vitest'
import type { Ready } from './aiming.ts'
import { nothing } from './chosen.ts'
import { begin, type Command, type Model, viewOf } from './editor-model.ts'
import { type Message, update } from './editor-update.ts'
import type { WorldFrame } from './frame-properties.tsx'
import type { Placing } from './placing.ts'

const first: Model = {
  ...begin({
    ...{ destination: undefined, isLost: false, center: { x: 0, y: 0 } },
    ...{ touches: false, hasFingers: false, panel: true, showsMap: true },
  }),
  size: { width: 800, height: 600 },
}
/** The model after all of these, and everything that is left to do. */
function after(start: Partial<Model>, ...messages: readonly Message[]): readonly [Model, readonly Command[]] {
  let model: Model = { ...first, ...start }
  const all: Command[] = []
  for (const message of messages) {
    const [next, commands] = update(model, message)
    model = next
    all.push(...commands)
  }
  return [model, all]
}
const modelAfter = (start: Partial<Model>, ...messages: readonly Message[]): Model => after(start, ...messages)[0]
const set = (...ids: readonly string[]): ReadonlySet<string> => new Set(ids)
const chose = (...ids: readonly string[]): Message => ({ _tag: 'Chose', next: set(...ids), was: nothing })
const cells = (table: string) => ({
  table,
  range: { at: { row: 'r_1', column: 'c_1' }, to: { row: 'r_1', column: 'c_1' } },
})
const box = { x: 1000, y: 1000, width: 100, height: 100 }

test('a message never changes the model that it gets', () => {
  const start = Object.freeze({ ...first, chosen: set('b_a') })
  update(start, { _tag: 'ToolTaken', tool: 'note' })
  update(start, chose('b_b'))
  expect([start.tool, [...start.chosen]]).toEqual(['select', ['b_a']])
})

test('an editor opens at what a link leads to, and says so if that is gone', () => {
  const start = { center: { x: 5, y: 6 }, touches: true, hasFingers: true, panel: false, showsMap: false }
  const there = begin({ ...start, destination: 'b_a', isLost: false })
  expect([[...there.chosen], there.sight, there.wrong]).toEqual([
    ['b_a'],
    { center: { x: 5, y: 6 }, zoom: 1 },
    undefined,
  ])
  expect([there.pens.atOnce, there.touches, there.panel, there.showsMap]).toEqual([true, true, false, false])
  expect(begin({ ...start, destination: 'b_a', isLost: true }).wrong?.says).toContain('no longer on the board')
})

test('the canvas takes its size, and the place to look from only when the board opens', () => {
  const size = { width: 400, height: 300 },
    sight = { center: { x: 9, y: 9 }, zoom: 0.5 }
  const opened = modelAfter({}, { _tag: 'Measured', size, sight })
  expect(opened).toMatchObject({ size, sight })
  const larger = modelAfter(opened, { _tag: 'Measured', size: { width: 500, height: 300 }, sight: undefined })
  expect(larger).toMatchObject({ size: { width: 500, height: 300 }, sight })
  // The same size again draws nothing again.
  expect(update(opened, { _tag: 'Measured', size: { ...size }, sight: undefined })[0]).toBe(opened)
})
test('the wheel moves the board, and zooms around the pointer with the key for it', () => {
  const wheel = { at: { x: 600, y: 300 }, size: first.size }
  const moved = modelAfter({}, { _tag: 'Wheeled', ...wheel, by: { x: 10, y: 20 }, zooms: false })
  expect(moved.sight).toEqual({ center: { x: 10, y: 20 }, zoom: 1 })
  const zoomed = modelAfter({}, { _tag: 'Wheeled', ...wheel, by: { x: 0, y: -300 }, zooms: true })
  expect(zoomed.sight.zoom).toBeCloseTo(Math.E)
  const under = viewOf(zoomed).unproject({ ...wheel.at, space: 'pixel' })
  expect(under).toMatchObject({ x: expect.closeTo(200, 6), y: expect.closeTo(0, 6) })
  const furthest = modelAfter({}, { _tag: 'Wheeled', ...wheel, by: { x: 0, y: 1e6 }, zooms: true })
  expect(furthest.sight.zoom).toBe(1 / 64)
  // Without a place for the canvas there is nothing to move.
  const none = { ...wheel, size: { width: 0, height: 0 } }
  expect(update(first, { _tag: 'Wheeled', ...none, by: { x: 1, y: 1 }, zooms: false })[0]).toBe(first)
})
test('going to a place, to a zoom and closer', () => {
  const sight = { center: { x: 3, y: 4 }, zoom: 2 }
  expect(modelAfter({}, { _tag: 'Went', to: sight }).sight).toEqual(sight)
  expect(modelAfter({ sight }, { _tag: 'Centred', on: { x: 7, y: 8 } }).sight).toEqual({
    center: { x: 7, y: 8 },
    zoom: 2,
  })
  expect(modelAfter({ sight }, { _tag: 'ZoomSet', zoom: 1000 }).sight).toEqual({ center: { x: 3, y: 4 }, zoom: 64 })
  expect(modelAfter({ sight }, { _tag: 'Scaled', by: 1.25 }).sight.zoom).toBe(2.5)
  expect(modelAfter({ sight }, { _tag: 'KeyboardCame', down: 30 }).sight.center).toEqual({ x: 3, y: -11 })
})
test('a box is revealed only when its middle is out of sight', () => {
  expect(modelAfter({}, { _tag: 'Revealed', box }).sight).toEqual({ center: { x: 1050, y: 1050 }, zoom: 1 })
  const here = { ...box, x: 350, y: 250 }
  expect(update(first, { _tag: 'Revealed', box: here })[0]).toBe(first)
})
test('what was added is shown whole, and with a finger close enough to go on with', () => {
  const large = { x: 0, y: 0, width: 8000, height: 100 },
    sight = { center: { x: 0, y: 0 }, zoom: 0.1 }
  expect(modelAfter({ sight }, { _tag: 'ShownWhole', box }).sight.zoom).toBe(0.1)
  expect(modelAfter({ sight, touches: true }, { _tag: 'ShownWhole', box }).sight.zoom).toBe(1)
  expect(modelAfter({}, { _tag: 'Looked', box }).sight).toEqual({ center: { x: 1050, y: 1050 }, zoom: 1 })
  expect(modelAfter({}, { _tag: 'Fitted', box: large, most: 2 }).sight.zoom).toBeCloseTo(0.09)
  expect(modelAfter({}, { _tag: 'Fitted', box, most: 2 }).sight.zoom).toBe(2)
})

test('a new choice takes away what was about the last one', () => {
  const remark = { x: 0, y: 0, on: undefined, at: 'board/0/0' },
    wrong = { says: 'No', turn: 3 }
  const [model, commands] = after({ remark, wrong, cells: cells('b_t'), adds: true }, chose('b_a'))
  expect(model).toMatchObject({ remark: undefined, wrong: undefined, cells: undefined, adds: true })
  expect(commands).toEqual([{ _tag: 'TellChosen', ids: set('b_a') }])
  expect(modelAfter({ cells: cells('b_t') }, chose('b_t', 'b_a')).cells?.table).toBe('b_t')
  // Without a choice there is nothing to add to.
  expect(modelAfter({ adds: true }, { _tag: 'Chose', next: nothing, was: set('b_a') }).adds).toBe(false)
})
test('the number of chosen things is said from two on, and the same choice again is told to nobody', () => {
  expect(after({}, chose('b_a', 'b_b'))[1]).toEqual([
    { _tag: 'Say', words: '2 chosen', topic: 'chosen' },
    { _tag: 'TellChosen', ids: set('b_a', 'b_b') },
  ])
  expect(after({}, { _tag: 'Chose', next: set('b_b', 'b_a'), was: set('b_a', 'b_b') })[1]).toEqual([])
})
test('cells come close with a finger, if they are too small to read', () => {
  const picked = { _tag: 'CellsPicked', cells: cells('b_t'), box } as const
  expect(modelAfter({}, picked)).toMatchObject({ cells: cells('b_t'), sight: first.sight })
  expect(modelAfter({ touches: true }, picked).sight.zoom).toBeGreaterThanOrEqual(16 / 12)
  const close = { center: { x: 0, y: 0 }, zoom: 2 }
  expect(modelAfter({ touches: true, sight: close }, picked).sight).toBe(close)
  expect(modelAfter({ cells: cells('b_t') }, { _tag: 'CellsPicked', cells: undefined }).cells).toBeUndefined()
})

test('a tool takes the keys to the board and closes the form that was open', () => {
  const [model, commands] = after({ form: 'link' }, { _tag: 'ToolTaken', tool: 'note' })
  expect([model.tool, model.form, commands]).toEqual(['note', undefined, [{ _tag: 'Focus', on: '.ao-board-canvas' }]])
  const [lasso, none] = after({ form: 'link' }, { _tag: 'ToolTaken', tool: 'lasso' })
  expect([lasso.form, none]).toEqual(['link', []])
})
test('a pen draws by itself until somebody takes the arrow by hand', () => {
  const draws = modelAfter({}, { _tag: 'ToolTaken', tool: 'draw' })
  expect(draws.pens.atOnce).toBe(true)
  // Something to add says nothing about the pen.
  expect(modelAfter(draws, { _tag: 'ToolTaken', tool: 'note' }).pens.atOnce).toBe(true)
  expect(modelAfter(draws, { _tag: 'ToolTaken', tool: 'select' }).pens.atOnce).toBe(false)
  // The tool was put away and not swapped for the arrow.
  expect(modelAfter(draws, { _tag: 'ToolPutAway' })).toMatchObject({ tool: 'select', pens: { atOnce: true } })
})
test('a tool that was used goes away unless tools stay, and that is said', () => {
  expect(modelAfter({ tool: 'note' }, { _tag: 'ToolUsed' }).tool).toBe('select')
  const [model, commands] = after({ tool: 'note' }, { _tag: 'ToolsKept', keeps: true }, { _tag: 'ToolUsed' })
  expect([model.tool, commands]).toEqual(['note', [expect.objectContaining({ _tag: 'Say', topic: 'tool' })]])
  expect(modelAfter(model, { _tag: 'ToolPutAway' }).tool).toBe('select')
})
test('the brush, the eraser and nothing', () => {
  const { pens } = first
  expect(modelAfter({}, { _tag: 'BrushTaken', brush: { ...pens, erases: true } })).toMatchObject({
    tool: 'erase',
    pens: { atOnce: true },
  })
  expect(modelAfter({}, { _tag: 'BrushTaken', brush: { ...pens, chosen: 1 } })).toMatchObject({
    tool: 'draw',
    pens: { chosen: 1 },
  })
  expect(modelAfter({ tool: 'draw' }, { _tag: 'BrushTaken', brush: undefined })).toMatchObject({
    tool: 'select',
    pens: { atOnce: false },
  })
})
test('a pen that touches the board starts to draw there, once', () => {
  const contact = {} as PointerEvent,
    touched = modelAfter({}, { _tag: 'PenTouched', contact })
  expect([touched.tool, touched.contact]).toEqual(['draw', contact])
  expect(modelAfter(touched, { _tag: 'InkBegan' })).toMatchObject({ tool: 'draw', contact: undefined })
})
test('something that is ready waits for its place', () => {
  const ready: Ready = { name: 'Diagram', size: { width: 1, height: 1 }, put: () => true, middle: () => true }
  const [model, commands] = after({}, { _tag: 'Aimed', ready })
  expect([model.tool, model.ready, commands.length]).toEqual(['ready', ready, 1])
})
test('what stays as it is draws nothing again', () => {
  for (const message of [
    { _tag: 'SpaceHeld', holds: false },
    { _tag: 'Pressed', touches: false },
    { _tag: 'TipMoved', tip: undefined },
    { _tag: 'Refused', says: undefined },
  ] satisfies Message[])
    expect(update(first, message)[0], message._tag).toBe(first)
  expect(modelAfter({}, { _tag: 'SpaceHeld', holds: true }, { _tag: 'GridTurned', on: true })).toMatchObject({
    holdsSpace: true,
    grid: true,
  })
  const tip = { x: 1, y: 2, says: '3' },
    told = modelAfter({}, { _tag: 'TipMoved', tip })
  expect(update(told, { _tag: 'TipMoved', tip: { ...tip } })[0]).toBe(told)
  expect(modelAfter(told, { _tag: 'TipMoved', tip: { ...tip, says: '4' } }).tip?.says).toBe('4')
})

const frame = { id: 'b_a', ...box, label: 'a', clip: true, locked: false } as unknown as WorldFrame
test('writing with a finger makes room for the keyboard, and with a mouse nothing moves', () => {
  const begins = { _tag: 'WritingBegan', id: 'b_a', frame, isPhone: true } as const
  expect(modelAfter({}, begins)).toMatchObject({ writing: 'b_a', panel: true, sight: first.sight })
  const touched = modelAfter({ touches: true }, begins)
  expect([touched.writing, touched.panel, touched.sight.center.x]).toEqual(['b_a', false, 1050])
  expect(modelAfter({ touches: true }, { ...begins, isPhone: false }).panel).toBe(true)
  // Without the keyboard of a frame that is not there yet, only its field opens.
  expect(modelAfter({ touches: true }, { ...begins, frame: undefined }).sight).toBe(first.sight)
})
test('the end of writing takes away the draft that was written, and no other one', () => {
  const draft: Placing = { id: 'b_new', edits: [], frame, mark: undefined }
  const writes = modelAfter(
    {},
    { _tag: 'DraftBegan', draft },
    { _tag: 'WritingBegan', id: 'b_new', frame, isPhone: false },
  )
  expect(modelAfter(writes, { _tag: 'WritingEnded', id: 'b_new' })).toMatchObject({
    writing: undefined,
    draft: undefined,
  })
  expect(modelAfter(writes, { _tag: 'WritingEnded', id: 'b_a' }).draft).toBe(draft)
  const ended = modelAfter(writes, { _tag: 'WritingEnded', id: 'b_new' })
  // The field can close twice, by a key and because it loses the focus.
  expect(modelAfter(ended, { _tag: 'WritingEnded', id: 'b_new' })).toEqual(ended)
})
test('a private note makes room for the keyboard as well', () => {
  const note = { id: 'b_p', x: 1000, y: 1000, words: '' } as unknown as NonNullable<Model['secret']>,
    written = { _tag: 'SecretWritten', note, side: 180, letters: 14, isPhone: true } as const
  expect(modelAfter({}, written)).toMatchObject({ secret: note, sight: first.sight, panel: true })
  expect(modelAfter({ touches: true }, written)).toMatchObject({ secret: note, panel: false })
  const ended = modelAfter({ touches: true, secret: note }, { ...written, note: undefined })
  expect(ended).toMatchObject({ secret: undefined, panel: true })
})
test('a crop ends once with the keys on the board, and lines and pasted notes are remembered', () => {
  const crop = { id: 'b_a' } as unknown as NonNullable<Model['crop']>
  const [model, commands] = after({}, { _tag: 'Cropped', crop }, { _tag: 'CropEnded' })
  expect([model.crop, commands]).toEqual([undefined, [{ _tag: 'FocusCanvas' }]])
  const line = { edge: 'e_1', which: undefined }
  expect(modelAfter({}, { _tag: 'LineWritten', line }, { _tag: 'Pasted', id: 'b_n' })).toMatchObject({
    line,
    pasted: 'b_n',
  })
})

test('the panel opens, and on a phone what is chosen moves out from under it', () => {
  expect(modelAfter({}, { _tag: 'PanelTurned', box }).panel).toBe(false)
  const opened = modelAfter({ panel: false }, { _tag: 'PanelTurned', box })
  expect([opened.panel, opened.sight.center]).toEqual([true, { x: 1050, y: 1050 }])
  expect(modelAfter({ panel: false }, { _tag: 'PanelTurned', box: undefined }).sight).toBe(first.sight)
  expect(modelAfter({}, { _tag: 'PanelClosed' }, { _tag: 'TabShown', tab: 'slides' })).toMatchObject({
    panel: false,
    tab: 'slides',
  })
})
test('the outline opens from everywhere and closes from the outline and the slides', () => {
  const [open, commands] = after({ panel: true, tab: 'comments' }, { _tag: 'OutlineAsked' })
  expect([open.panel, open.tab, commands]).toEqual([true, 'outline', [{ _tag: 'Focus', on: '.ao-tree' }]])
  expect(after(open, { _tag: 'OutlineAsked' })).toMatchObject([{ panel: false }, []])
  expect(after({ tab: 'slides' }, { _tag: 'OutlineAsked' })).toMatchObject([{ panel: false }, []])
  expect(modelAfter({ panel: false, tab: 'slides' }, { _tag: 'OutlineAsked' })).toMatchObject({
    panel: true,
    tab: 'outline',
  })
})
test('a comment goes where the menu was opened, and otherwise to what is chosen', () => {
  const at = { x: 1, y: 2, on: undefined, at: 'board/1/2' }
  expect(modelAfter({ panel: false }, { _tag: 'CommentAsked', at, byMenu: true })).toMatchObject({
    remark: at,
    panel: true,
    tab: 'comments',
  })
  expect(modelAfter({ remark: at }, { _tag: 'CommentAsked', at: undefined, byMenu: false }).remark).toBeUndefined()
  expect(modelAfter({ remark: at }, { _tag: 'CommentAsked', at: undefined, byMenu: true }).remark).toBe(at)
  expect(modelAfter({ remark: at }, { _tag: 'CommentWritten' }).remark).toBeUndefined()
  expect(modelAfter({ panel: false }, { _tag: 'CommentsShown' })).toMatchObject({ panel: true, tab: 'comments' })
})
test('the themes are for the whole board, so nothing stays chosen', () => {
  const [model, commands] = after({ chosen: set('b_a'), panel: false }, { _tag: 'ThemesAsked', was: set('b_a') })
  expect(model).toMatchObject({ chosen: nothing, panel: true, tab: 'properties' })
  expect(commands.map(({ _tag }) => _tag)).toEqual(['TellChosen', 'Focus'])
})
test('the same refusal twice is two refusals', () => {
  const [once, twice] = [1, 2].map((times) =>
    modelAfter({}, ...Array.from({ length: times }, () => ({ _tag: 'Refused', says: 'No' }) as const)),
  )
  expect([once?.wrong, twice?.wrong]).toEqual([
    { says: 'No', turn: 1 },
    { says: 'No', turn: 2 },
  ])
  expect(modelAfter({ wrong: { says: 'No', turn: 2 } }, { _tag: 'Refused', says: undefined }).wrong).toBeUndefined()
})
test('menus, lists, forms and the map open and close', () => {
  expect(modelAfter({}, { _tag: 'MenuTurned', at: { x: 1, y: 2 } }).menu).toEqual({ x: 1, y: 2 })
  expect(modelAfter({}, { _tag: 'FindingTurned', what: 'lines' }).finding).toBe('lines')
  expect(modelAfter({}, { _tag: 'FormTurned', form: 'notes' }).form).toBe('notes')
  expect(modelAfter({}, { _tag: 'OverTurned', over: 'templates' }).over).toBe('templates')
  expect(modelAfter({}, { _tag: 'ShortcutsTurned', shows: true }).showsShortcuts).toBe(true)
  expect(modelAfter({}, { _tag: 'BranchPicked', branch: 'n_1' }).branch).toBe('n_1')
  expect(modelAfter({}, { _tag: 'AddsTurned', adds: true }).adds).toBe(true)
  const [model, commands] = after({}, { _tag: 'MapTurned' }, { _tag: 'MapTurned' })
  expect([model.showsMap, commands]).toEqual([
    true,
    [
      { _tag: 'KeepMap', shows: false },
      { _tag: 'KeepMap', shows: true },
    ],
  ])
  expect(after({ tool: 'note' }, { _tag: 'FindAsked' })).toMatchObject([
    { tool: 'select', over: 'find' },
    [{ _tag: 'FocusFind' }],
  ])
})
test('presenting puts away what is for changing the board, also when it is asked for twice', () => {
  const begins = { _tag: 'PresentingBegan', was: set('b_a') } as const
  const [model, commands] = after({ chosen: set('b_a'), tool: 'note', over: 'find' }, begins)
  expect(model).toMatchObject({ presenting: true, tool: 'select', over: undefined, chosen: nothing })
  expect(commands.map(({ _tag }) => _tag)).toEqual(['TellChosen', 'StopFollowing'])
  expect(modelAfter(model, { ...begins, was: nothing })).toEqual(model)
  expect(modelAfter(model, { _tag: 'PresentingEnded' }).presenting).toBe(false)
})
test('Escape leaves the innermost thing first, and one with each press', () => {
  const escaped = { _tag: 'Escaped', isCropping: false, isOnCanvas: true, was: set('b_a') } as const
  let model: Model = { ...first, chosen: set('b_a'), tool: 'note', over: 'find', presenting: true }
  const left = (message: Message) => {
    const [next, commands] = update(model, message)
    const names = (['crop', 'presenting', 'over', 'tool', 'chosen'] as const).filter((key) => next[key] !== model[key])
    model = next
    return [names, commands.map(({ _tag }) => _tag)]
  }
  model = { ...model, crop: { id: 'b_a' } as unknown as NonNullable<Model['crop']> }
  expect(left({ ...escaped, isCropping: true })).toEqual([['crop'], ['FocusCanvas']])
  expect(left(escaped)).toEqual([['presenting'], []])
  expect(left(escaped)).toEqual([['over'], []])
  expect(left(escaped)).toEqual([['tool'], []])
  expect(left(escaped)).toEqual([['chosen'], ['TellChosen', 'FocusCanvas']])
  // From the panel the keys stay where they are.
  expect(update(first, { ...escaped, isOnCanvas: false, was: nothing })[1]).toEqual([])
  // The templates are a dialog, which closes by itself.
  expect(modelAfter({ over: 'templates', tool: 'note' }, escaped)).toMatchObject({ over: 'templates', tool: 'select' })
})
