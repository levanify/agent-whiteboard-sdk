import { type BoardEdit, describeBoard, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { boardActions } from './board-actions.ts'
import { deleting, grouping, moving, resizing, scaled } from './changes.ts'
import { boxArea, type Chosen, picked, seatedIn, within } from './chosen.ts'
import { dropping } from './dropping.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { pasting } from './pasting.ts'
import { chosenCells, firstCell, type Range } from './table-range.ts'
import { workActions } from './work-actions.ts'

const box = (id: string, x: number, y: number) =>
  ({ edit: 'addFrame', id, x, y, width: 360, height: 100, label: id, clip: true }) satisfies BoardEdit
/** A kanban with two cards to do, a table with its chart, a loose card, a note and a line that stands alone. */
function editor() {
  const board = new MemoryBoard()
  let chosen: Chosen = new Set(),
    wrong: string | undefined
  const send: Controls['send'] = (edits) => {
    wrong = board.edit(edits)?.refusal.message
    return wrong === undefined
  }
  const edit = (edits: readonly Command[]) => {
    if (!send(edits, '')) throw new Error(wrong)
  }
  edit([
    { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Work', columns: ['To do', 'Doing', 'Done'].map(columnOf) },
    { edit: 'addCard', id: 'b_a', column: 'b_col1', title: 'Alpha' },
    { edit: 'addCard', id: 'b_b', column: 'b_col1', title: 'Beta' },
    box('b_table', 2000, 0),
    {
      edit: 'setBoardTable',
      id: 'b_table',
      columns: [
        { id: 'c_1', label: 'City', width: 120 },
        { id: 'c_2', label: 'Orders', width: 120 },
        { id: 'c_3', label: 'Share', width: 120 },
      ],
      rows: [
        { id: 'r_1', height: 30, cells: ['East', 1, 2] },
        { id: 'r_2', height: 30, cells: ['West', 3, 4] },
      ],
    },
    { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'column', x: 2500, y: 0 },
    { edit: 'addCard', id: 'b_loose', x: 0, y: 1000, title: 'Loose' },
    box('b_note', 0, 1300),
    { edit: 'connectFrames', id: 'e_free', from: { x: 0, y: 1500 }, to: { x: 100, y: 1600 } },
    { edit: 'connectFrames', id: 'e_card', from: { id: 'b_a' }, to: { id: 'b_note' }, label: 'about' },
  ])
  const reader = () => board.view().reader,
    frames = () => scene(reader()),
    edges = () => [...reader().edges.values()]
  const at = (id: string) => {
    const found = frames().find((frame) => frame.id === id)
    if (found === undefined) throw new Error(`No ${id}`)
    return found
  }
  const cards = (column: string) =>
    frames()
      .filter((frame) => frame.parent === column)
      .sort((a, b) => a.y - b.y)
      .map((frame) => (frame.id.length < 9 ? frame.id : `copy of ${frame.label}`))
  const of = (...ids: string[]) => picked(new Set(ids), frames(), edges())
  /** Each of these is one step, which one undo takes back. */
  const step = async (run: () => void, look: () => void) => {
    const before = describeBoard(reader())
    run()
    if (wrong !== undefined) throw new Error(wrong)
    look()
    await board.undo()
    expect(describeBoard(reader())).toEqual(before)
    await board.redo()
    look()
    await board.undo()
  }
  const paste = pasting({
    host: board,
    send,
    choose: (next) => {
      chosen = next
    },
    issue: (message) => {
      wrong = message
    },
  })
  const copies = () => [...chosen].map(at)
  return { board, send, edit, reader, frames, edges, at, cards, of, step, paste, copies }
}
const columnOf = (title: string, i: number) => ({ id: `b_col${i + 1}`, title })

test('cards that are dragged together with other things stay in their column', async () => {
  const { at, cards, edit, frames, edges, of, step } = editor()
  const chosen = within(boxArea({ x: -10, y: 60, width: 5000, height: 1700 }), frames(), edges(), new Set())
  expect([...chosen]).toEqual(expect.arrayContaining(['b_a', 'b_b', 'b_table', 'b_chart', 'b_loose', 'e_free']))
  const { roots, lines } = of('b_a', 'b_table', 'b_chart', 'b_loose', 'b_note', 'e_free')
  const drop = dropping(
    frames(),
    new Set(),
    roots.map(({ id, x, y }) => ({ id, x: x + 700, y: y + 50 })),
  )
  expect(drop.stays).toEqual(['b_a'])
  await step(
    () => edit([...drop.edits, ...moving({ roots: [], lines }, { x: 700, y: 50 })]),
    () => {
      expect(cards('b_col1')).toEqual(['b_a', 'b_b'])
      expect([at('b_table').x, at('b_chart').x, at('b_loose').x, at('b_note').y]).toEqual([2700, 3200, 700, 1350])
      expect(edges()[0]).toMatchObject({ from: { x: 700, y: 1550 }, to: { x: 800, y: 1650 } })
    },
  )
})

test('cards alone go where they are let go, but one from outside does not pull the others out', async () => {
  const { at, cards, edit, frames, step } = editor()
  const drop = (places: Readonly<Record<string, readonly [number, number]>>) =>
    dropping(
      frames(),
      new Set(),
      Object.entries(places).map(([id, [x, y]]) => ({ id, x, y })),
    )
  const x = at('b_col2').x + 12
  await step(
    () => edit(drop({ b_a: [x, 100], b_loose: [x, 300] }).edits),
    () => expect([cards('b_col1'), cards('b_col2')]).toEqual([['b_b'], ['b_a', 'b_loose']]),
  )
  const away = drop({ b_a: [3000, 3000], b_loose: [3000, 3300] })
  expect(away.stays).toEqual(['b_a'])
  await step(
    () => edit(drop({ b_a: [3000, 3000], b_b: [3000, 3300] }).edits),
    () => {
      expect(cards('b_col1')).toEqual([])
      expect(at('b_a')).toMatchObject({ parent: null, x: 3000, card: { status: 'To do' } })
    },
  )
})

test('a group around a card leaves it in its column, and so do lining up and tidying', async () => {
  const { board, send, at, cards, edit, frames, edges, of, step } = editor()
  const { roots } = of('b_a', 'b_loose', 'b_note', 'b_table')
  await step(
    () => edit(grouping(roots)),
    () => {
      expect(cards('b_col1')).toEqual(['b_a', 'b_b'])
      expect(new Set(roots.map(({ id }) => at(id).group)).size).toBe(1)
    },
  )
  const none = () => {}
  const actions = () =>
    boardActions(
      {
        view: board.view(),
        can: () => true,
        send,
        frames: frames(),
        edges: edges(),
        blocked: new Set(),
        chosen: new Set(roots.map(({ id }) => id)),
        picked: { roots, lines: [] },
        tool: 'select',
        keepsTool: false,
        grid: false,
        panel: false,
        showsMap: false,
        adds: false,
      },
      {
        choose: none,
        showPalette: none,
        present: none,
        togglePanel: none,
        openForm: none,
        find: none,
        openTemplates: none,
        showOutline: none,
        showThemes: none,
        turnMap: none,
        chooseMore: none,
        keepTool: none,
        addPicture: none,
        grow: none,
        goTo: none,
        copyLink: undefined,
        setTool: none,
        add: none,
        clipboard: none,
        fullScreen: undefined,
        copyStyle: undefined,
        pasteStyle: undefined,
        duplicate: none,
        remove: none,
        write: none,
        crop: none,
        addLabel: none,
        turnLine: none,
        connect: none,
        goToLine: none,
        comment: none,
        step: none,
        scale: none,
        resetZoom: none,
        fit: none,
        zoomToChosen: none,
        setGrid: none,
        showShortcuts: none,
      },
    )
  const where = [at('b_a').x, at('b_a').y]
  for (const id of ['left', 'tidy'] as const)
    await step(
      () =>
        actions()
          .find((action) => action.id === id)
          ?.run(),
      () => {
        expect([at('b_a').x, at('b_a').y, cards('b_col1')]).toEqual([...where, ['b_a', 'b_b']])
        expect(at('b_table').x).toBeLessThan(2000)
      },
    )
})

test('duplicates of a card and a column stand beside them, and a chart follows the copy of its table', async () => {
  const { at, cards, copies, of, paste, step, frames } = editor()
  await step(
    () => paste.duplicate(of('b_a', 'b_table', 'b_chart', 'e_free'), { x: 20, y: 20 }),
    () => {
      expect(cards('b_col1')).toEqual(['b_a', 'copy of Alpha', 'b_b'])
      const charts = frames().filter((frame) => frame.chart !== undefined),
        tables = frames().filter((frame) => frame.matrix !== undefined)
      expect(charts.map((frame) => frame.chart?.table)).toEqual(tables.map((frame) => frame.id))
      expect(tables).toHaveLength(2)
    },
  )
  await step(
    () => paste.duplicate(of('b_col1'), { x: 20, y: 20 }),
    () => {
      const columns = frames().filter((frame) => frame.kanban === 'column')
      expect(columns.sort((a, b) => a.x - b.x).map((frame) => frame.label)).toEqual(['To do', 'To do', 'Doing', 'Done'])
      expect(at('b_k').width).toBeGreaterThan(1000)
    },
  )
  paste.duplicate(of('b_chart'), { x: 20, y: 20 })
  expect(copies()).toMatchObject([{ chart: { table: 'b_table' }, x: 2520 }])
})

test('an Alt-dragged copy joins what it is let go on, and its original stays', async () => {
  const { at, cards, copies, of, paste, step, frames } = editor()
  const dragged = (id: string, x: number, y: number) => {
    const from = at(id),
      targets = [{ id, x, y }]
    paste.duplicate(
      of(id),
      { x: x - from.x, y: y - from.y },
      (ids) => dropping(frames(), new Set(), targets, ids).edits,
    )
  }
  await step(
    () => dragged('b_a', at('b_col3').x + 12, 200),
    () => {
      expect([cards('b_col1'), cards('b_col3')]).toEqual([['b_a', 'b_b'], ['copy of Alpha']])
      expect(copies()[0]?.card).toEqual({})
    },
  )
  await step(
    () => dragged('b_a', at('b_a').x + 5, at('b_b').y + 60),
    () => expect(cards('b_col1')).toEqual(['b_a', 'b_b', 'copy of Alpha']),
  )
  await step(
    () => dragged('b_a', 3000, 3000),
    () => expect(copies()).toMatchObject([{ parent: null, x: 3000, y: 3000, card: { status: 'To do' } }]),
  )
  await step(
    () => dragged('b_col1', at('b_col3').x + 30, at('b_col1').y),
    () => expect(cards(copies()[0]?.id ?? '')).toHaveLength(2),
  )
})

test('deleting a mix takes the connectors along and closes the gaps in the column', async () => {
  const { at, cards, edit, edges, frames, of, reader, step } = editor()
  const chosen = new Set(['b_a', 'b_table', 'b_chart', 'b_loose', 'e_free'])
  const top = at('b_a').y
  await step(
    () => edit(deleting(reader(), of(...chosen).roots, edges(), chosen)),
    () => {
      expect(cards('b_col1')).toEqual(['b_b'])
      expect(at('b_b').y).toBe(top)
      expect(edges()).toEqual([])
      expect(frames().filter((frame) => frame.parent === null)).toHaveLength(2)
    },
  )
})

test('a column gets wider with its cards, and a kanban among others keeps its size', async () => {
  const { at, edit, frames, of, step } = editor()
  const column = of('b_col1').roots,
    [first] = column
  if (first === undefined) throw new Error('No column')
  await step(
    () => edit(resizing(column, scaled(column, first, { ...first, width: 400 }))),
    () => {
      expect([at('b_col1').width, at('b_a').width]).toEqual([400, 376])
      expect(at('b_col2').x).toBe(at('b_col1').x + 412)
    },
  )
  const { roots } = of('b_k', 'b_note'),
    from = { x: 0, y: 0, width: 1000, height: 1400 }
  const placed = scaled(roots, from, { ...from, width: 2000 })
  expect(placed.get('b_k')).toMatchObject({ width: at('b_k').width })
  expect(placed.get('b_note')).toMatchObject({ width: 720 })
  expect([...seatedIn(frames())].sort()).toEqual(['b_a', 'b_b', 'b_col1', 'b_col2', 'b_col3'])
})

test('the keyboard and the menu move cards and columns, and add rows and columns beside the chosen cells', async () => {
  const { at, cards, send, frames, step, edit } = editor()
  const none = () => {}
  const act = (id: string, range?: Range) => {
    const found = (key: string) =>
      workActions({ frame: at(id), frames: frames(), range, made: none, write: none, can: () => true, send }).find(
        (action) => action.id === key,
      )
    return {
      off: (key: string) => found(key)?.off,
      says: (key: string) => found(key)?.says,
      run: (key: string) => found(key)?.run(),
    }
  }
  await step(
    () => act('b_a').run('moveDown'),
    () => expect(cards('b_col1')).toEqual(['b_b', 'b_a']),
  )
  expect(act('b_a').says('moveRight')).toBe('Move to Doing')
  expect([act('b_a').off('moveLeft'), act('b_a').off('moveUp'), act('b_a').off('moveRight')]).toEqual([
    true,
    true,
    false,
  ])
  await step(
    () => act('b_b').run('moveRight'),
    () => expect([cards('b_col1'), cards('b_col2')]).toEqual([['b_a'], ['b_b']]),
  )
  await step(
    () => act('b_col1').run('moveRight'),
    () => expect(at('b_col1').x).toBeGreaterThan(at('b_col2').x),
  )
  await step(
    () => act('b_col1').run('oneMore'),
    () => expect(cards('b_col1')).toHaveLength(3),
  )
  expect(act('b_loose').says('moveUp')).toBeUndefined()

  const cell = { at: { row: 'r_1', column: 'c_2' }, to: { row: 'r_2', column: 'c_2' } }
  const labels = () => at('b_table').matrix?.columns.map((column) => column.label),
    names = () => at('b_table').matrix?.rows.map((row) => row.cells[0])
  await step(
    () => act('b_table', cell).run('rowAbove'),
    () => expect(names()).toEqual([null, 'East', 'West']),
  )
  await step(
    () => act('b_table', cell).run('columnRight'),
    () => expect(labels()).toEqual(['City', 'Orders', 'Column 4', 'Share']),
  )
  await step(
    () => act('b_table', cell).run('deleteColumns'),
    () => expect(labels()).toEqual(['City', 'Share']),
  )
  expect(act('b_table', cell).off('deleteRows')).toBe(true)
  await step(
    () => act('b_table').run('rowBelow'),
    () => expect(names()).toEqual(['East', 'West', null]),
  )
  await step(
    () => act('b_table').run('chart'),
    () => expect(frames().filter((frame) => frame.chart !== undefined)).toHaveLength(2),
  )
  edit([{ edit: 'showBoardHeading', id: 'b_table', shown: false }])
  expect(act('b_table').says('names')).toBe('Show the column names')
})

test('the chosen cells are copied as text, and what is pasted goes in from the top left', () => {
  const { at, edit } = editor()
  const table = () => {
    const { matrix } = at('b_table')
    if (matrix === undefined) throw new Error('No table')
    return matrix
  }
  const cells = (range: Range) => chosenCells('b_table', table(), range)
  const whole = { at: { row: 'names', column: 'c_1' }, to: { row: 'r_2', column: 'c_2' } }
  expect(cells(whole)?.copied().text).toBe('City\tOrders\nEast\t1\nWest\t3')
  expect(cells(whole)?.rowIds).toEqual(['r_1', 'r_2'])
  const pasted = cells({ at: { row: 'r_1', column: 'c_2' }, to: { row: 'r_1', column: 'c_2' } })?.pasted({
    html: '',
    text: '7\t8\n9\t10\n',
  })
  expect(pasted?.range).toEqual({ at: { row: 'r_1', column: 'c_2' }, to: { row: 'r_2', column: 'c_3' } })
  edit(pasted?.edits ?? [])
  expect(table().rows.map((row) => row.cells)).toEqual([
    ['East', 7, 8],
    ['West', 9, 10],
  ])
  edit(cells(whole)?.cleared() ?? [])
  expect(table().rows.map((row) => row.cells)).toEqual([
    [null, null, 8],
    [null, null, 10],
  ])
  expect(table().columns[0]?.label).toBe('City')
  expect(cells({ at: { row: 'r_gone', column: 'c_1' }, to: { row: 'r_1', column: 'c_1' } })).toBeUndefined()
  expect(firstCell(table())?.at).toEqual({ row: 'r_1', column: 'c_1' })
})
