import { headingOf, mostColumns, mostRows } from '@agent-whiteboard/engine'
import { nameIn, phrase } from '../language/phrase.ts'
import type { Action, ActionId } from './actions.ts'
import { type Box, waysOf } from './chosen.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { freePlace, newFrameId } from './steps.ts'
import { chosenCells, type Range, type Table } from './table-range.ts'

/** Goes to something that was just added. */
export type Made = (id: string, box: Box) => void
interface Step {
  /** What it adds, if that is a frame. */
  readonly id?: string
  readonly says: string
  readonly edits: readonly Command[]
}
const lanesOf = (frames: readonly WorldFrame[], pool: string, way: WorldFrame['lane']): readonly WorldFrame[] =>
  frames
    .filter((one) => one.lane !== undefined && one.parent === pool)
    .sort((a, b) => (way === 'down' ? a.x - b.x : a.y - b.y))
/** One more of what a kanban, a column, swimlanes or a schedule holds. A new lane comes after the one that is chosen. */
export function oneMore(
  { id, kanban, calendar, lane, parent }: WorldFrame,
  frames: readonly WorldFrame[],
): Step | undefined {
  const made = newFrameId()
  if (kanban === 'column')
    return { id: made, says: 'Add a card', edits: [{ edit: 'addCard', id: made, column: id, title: 'New card' }] }
  if (kanban === 'board')
    return {
      id: made,
      says: 'Add a column',
      edits: [{ edit: 'addKanbanColumn', id: made, kanban: id, title: 'New column' }],
    }
  const pool = lane === undefined ? id : parent,
    way = pool === null ? undefined : waysOf(frames).get(pool)
  if (pool !== null && way !== undefined) {
    const lanes = lanesOf(frames, pool, way),
      next = lanes[lanes.findIndex((one) => one.id === id) + 1]
    return {
      id: made,
      says: 'Add a lane',
      edits: [
        {
          ...{ edit: 'addKanbanColumn', id: made, kanban: pool, title: `Lane ${lanes.length + 1}` },
          before: lane === undefined ? null : (next?.id ?? null),
        },
      ],
    }
  }
  if (calendar === undefined) return undefined
  const { tasks } = calendar,
    last = tasks.reduce((latest, task) => (task.end > latest ? task.end : latest), tasks[0]?.end ?? '')
  const day = (after: number) =>
    new Date((last === '' ? Date.now() : Date.parse(last)) + after * 86_400_000).toISOString().slice(0, 10)
  return { says: 'Add a task', edits: [{ edit: 'addTask', id, label: 'New task', start: day(1), end: day(2) }] }
}
export function chartBeside(table: WorldFrame, frames: readonly WorldFrame[]) {
  const id = newFrameId(),
    size = { width: 480, height: 300 },
    at = freePlace({ x: table.x + table.width + 40, y: table.y, ...size }, frames),
    box: Box = { ...at, ...size },
    edits: readonly Command[] = [{ edit: 'addChart', id, table: table.id, kind: 'column', ...at }]
  return { id, box, edits }
}
type Side = 'above' | 'below'
/** Without a row, below all of them. */
export function rowBeside(table: Table, id: string, row: string | null, side: Side) {
  const made = `r_${crypto.randomUUID().replaceAll('-', '')}`,
    rows = table.rows.map((one) => one.id as string),
    // The row of names comes before the first one.
    before = row === null ? null : side === 'above' ? row : (rows[rows.indexOf(row) + 1] ?? null),
    edits: readonly Command[] = [{ edit: 'insertBoardRow', id, row: made, before }]
  return { row: made, edits }
}
export function columnBeside(table: Table, id: string, column: string | null, side: Side): readonly Command[] {
  const { columns } = table,
    at = columns.findIndex((one) => one.id === column),
    before = column === null ? null : side === 'above' ? column : (columns[at + 1]?.id ?? null)
  return [{ edit: 'insertBoardColumn', id, label: `Column ${columns.length + 1}`, before }]
}

const arrows = { moveUp: 'ArrowUp', moveDown: 'ArrowDown', moveLeft: 'ArrowLeft', moveRight: 'ArrowRight' } as const
type Way = keyof typeof arrows
interface Move {
  readonly says: string
  /** Nothing if there is no such place. */
  readonly edit: Command | undefined
}
/** The place of a card one step up or down, or in the column beside its own. A column goes left or right. */
export function stepsOf(frame: WorldFrame, frames: readonly WorldFrame[]): Partial<Record<Way, Move>> {
  const holder = frames.find((one) => one.id === frame.parent)
  const inside = (id: string) => frames.filter((one) => one.parent === id)
  const columnsOf = (board: string | null) =>
    frames.filter((one) => one.kanban === 'column' && one.parent === board).sort((a, b) => a.x - b.x)
  if (holder?.kanban === 'board' && frame.kanban === 'column') {
    const columns = columnsOf(holder.id),
      at = columns.findIndex((one) => one.id === frame.id)
    const to = (place: number, before: string | null) =>
      columns[place] === undefined ? undefined : { edit: 'moveKanbanColumn' as const, id: frame.id, before }
    return {
      moveLeft: { says: 'Move left', edit: to(at - 1, columns[at - 1]?.id ?? null) },
      moveRight: { says: 'Move right', edit: to(at + 1, columns[at + 2]?.id ?? null) },
    }
  }
  if (holder !== undefined && frame.lane !== undefined) {
    const lanes = lanesOf(frames, holder.id, frame.lane),
      at = lanes.findIndex((one) => one.id === frame.id),
      [back, on] = frame.lane === 'down' ? (['moveLeft', 'moveRight'] as const) : (['moveUp', 'moveDown'] as const)
    const to = (place: number, next: WorldFrame | undefined): Command | undefined =>
      lanes[place] && { edit: 'moveKanbanColumn', id: frame.id, before: next?.id ?? null }
    return {
      [back]: { says: frame.lane === 'down' ? 'Move left' : 'Move up', edit: to(at - 1, lanes[at - 1]) },
      [on]: { says: frame.lane === 'down' ? 'Move right' : 'Move down', edit: to(at + 1, lanes[at + 2]) },
    }
  }
  if (holder?.kanban !== 'column') return {}
  const byPlace = (a: WorldFrame, b: WorldFrame) => a.y - b.y || a.x - b.x,
    cards = inside(holder.id).sort(byPlace),
    at = cards.findIndex((one) => one.id === frame.id),
    columns = holder.parent === null ? [] : columnsOf(holder.parent),
    here = columns.indexOf(holder)
  const within = (place: number, before: string | null): Command | undefined =>
    cards[place] === undefined ? undefined : { edit: 'moveCard', id: frame.id, column: holder.id, before }
  const beside = (by: number, says: string): Move => {
    const column = here < 0 ? undefined : columns[here + by]
    return {
      says:
        column === undefined || column.label === ''
          ? says
          : phrase('Move to {label}', { label: column.label.slice(0, 40) }),
      edit: column && {
        edit: 'moveCard',
        id: frame.id,
        column: column.id,
        before: inside(column.id).sort(byPlace)[at]?.id ?? null,
      },
    }
  }
  return {
    moveUp: { says: 'Move up', edit: within(at - 1, cards[at - 1]?.id ?? null) },
    moveDown: { says: 'Move down', edit: within(at + 1, cards[at + 2]?.id ?? null) },
    moveLeft: beside(-1, 'Move left'),
    moveRight: beside(1, 'Move right'),
  }
}
interface Work extends Controls {
  /** The one thing that is chosen, which is not locked. */
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly range: Range | undefined
  readonly made: Made
  readonly write: (id: string) => void
}
/** What can be done with a table, a schedule, a kanban or something in one, while that is what is chosen. */
export function workActions({ frame, frames, range, made, write, can, send }: Work): readonly Action[] {
  if (!can('setBoardCell')) return []
  const { id, matrix } = frame
  const action = (key: ActionId, says: string, run: () => void, more: Partial<Action> = {}): Action => ({
    id: key,
    part: 'Work',
    says: nameIn(says),
    run,
    ...more,
  })
  const more = oneMore(frame, frames),
    steps = stepsOf(frame, frames)
  const actions: Action[] = []
  if (more !== undefined)
    actions.push(
      action('oneMore', more.says, () => {
        if (send(more.edits, more.says) && more.id !== undefined) write(more.id)
      }),
    )
  for (const key of ['moveUp', 'moveDown', 'moveLeft', 'moveRight'] as const) {
    const step = steps[key]
    if (step === undefined) continue
    const { edit, says } = step
    actions.push(
      action(
        key,
        says,
        () =>
          void (
            edit && send([edit], frame.lane ? 'Move lane' : frame.kanban === 'column' ? 'Move column' : 'Move card')
          ),
        {
          off: edit === undefined,
          keys: [arrows[key]],
        },
      ),
    )
  }
  if (matrix === undefined || matrix.plot !== undefined) return actions
  const cells = range && chosenCells(id, matrix, range),
    { rowIds = [], columnIds = [] } = cells ?? {}
  const insert = (key: ActionId, says: string, edits: readonly Command[], isFull: boolean) =>
    action(key, says, () => void send(edits, says), { off: isFull })
  const row = (side: Side) =>
    insert(
      side === 'above' ? 'rowAbove' : 'rowBelow',
      cells === undefined ? 'Add a row' : side === 'above' ? 'Add a row above' : 'Add a row below',
      rowBeside(matrix, id, (side === 'above' ? rowIds[0] : (rowIds.at(-1) ?? range?.at.row)) ?? null, side).edits,
      matrix.rows.length >= mostRows,
    )
  const column = (side: Side) =>
    insert(
      side === 'above' ? 'columnLeft' : 'columnRight',
      cells === undefined
        ? 'Add a column'
        : side === 'above'
          ? 'Add a column on the left'
          : 'Add a column on the right',
      columnBeside(matrix, id, (side === 'above' ? columnIds[0] : columnIds.at(-1)) ?? null, side),
      matrix.columns.length >= mostColumns,
    )
  const several = (key: ActionId, says: string, shown: string, edits: readonly Command[], isAll: boolean) =>
    action(key, shown, () => void send(edits, says), { off: isAll || edits.length === 0 })
  const hasNames = headingOf(matrix) > 0
  /** Several chosen rows are sorted among themselves, so that totals below them can stay where they are. */
  const sorting = (): readonly Action[] => {
    const column = matrix.columns[cells?.atColumn ?? -1],
      [from, to] = rowIds.length > 1 ? [rowIds[0], rowIds.at(-1)] : []
    if (column === undefined) return []
    const by = { column: column.label.slice(0, 30), count: rowIds.length }
    const says = (descending: boolean) =>
      from === undefined
        ? descending
          ? phrase('Sort by {column}, high to low', by)
          : phrase('Sort by {column}, low to high', by)
        : descending
          ? phrase('Sort {count} rows by {column}, high to low', by)
          : phrase('Sort {count} rows by {column}, low to high', by)
    return ([false, true] as const).map((descending) =>
      action(
        descending ? 'sortDown' : 'sortUp',
        says(descending),
        () =>
          void send(
            [
              {
                ...{ edit: 'sortBoardRows', id, column: column.id, descending },
                ...(from === undefined || to === undefined ? {} : { from, to }),
              },
            ],
            'Sort rows',
          ),
        { off: matrix.rows.length < 2 },
      ),
    )
  }
  if (rowIds.length > 0) actions.push(row('above'))
  actions.push(row('below'))
  if (cells !== undefined) actions.push(column('above'))
  actions.push(column('below'))
  if (cells !== undefined)
    actions.push(
      several(
        'deleteRows',
        ...(rowIds.length > 1
          ? ([
              phrase('Delete {rowIds} rows', { rowIds: rowIds.length }),
              phrase('Delete {count} rows', { count: rowIds.length }),
            ] as const)
          : (['Delete the row', 'Delete the row'] as const)),
        rowIds.map((one) => ({ edit: 'deleteBoardRow', id, row: one })),
        rowIds.length === matrix.rows.length,
      ),
      several(
        'deleteColumns',
        ...(columnIds.length > 1
          ? ([
              phrase('Delete {columnIds} columns', { columnIds: columnIds.length }),
              phrase('Delete {count} columns', { count: columnIds.length }),
            ] as const)
          : (['Delete the column', 'Delete the column'] as const)),
        columnIds.map((one) => ({ edit: 'deleteBoardColumn', id, column: one })),
        columnIds.length === matrix.columns.length,
      ),
      ...sorting(),
    )
  const [merging = [], unmerging = []] = [cells?.merging(), cells?.unmerging()]
  if (merging.length > 0)
    actions.push(
      action(
        'mergeCells',
        phrase('Merge {count} cells', { count: cells?.count ?? 0 }),
        () => void send(merging, 'Merge cells'),
      ),
    )
  if (unmerging.length > 0)
    actions.push(action('unmergeCells', 'Unmerge cells', () => void send(unmerging, 'Unmerge cells')))
  actions.push(
    action(
      'names',
      hasNames ? 'Hide the column names' : 'Show the column names',
      () => void send([{ edit: 'showBoardHeading', id, shown: !hasNames }], hasNames ? 'Hide names' : 'Show names'),
    ),
    action('chart', 'Make a chart of it', () => {
      const chart = chartBeside(frame, frames)
      if (send(chart.edits, 'Add chart')) made(chart.id, chart.box)
    }),
  )
  return actions
}
