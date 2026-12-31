import {
  headingOf,
  isRefusal,
  mostColumns,
  mostRows,
  cellName as nameOfCell,
  seenTable,
  shownTable,
  tableFilterHeight,
  type Viewport,
} from '@agent-whiteboard/engine'
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useState,
} from 'react'
import { isApple, pointIn } from '../controls/hooks/place.ts'
import { useModel } from '../controls/hooks/use-model.ts'
import { phrase } from '../language/phrase.ts'
import { slackOf } from './fingers.ts'
import { FormulaHint, isNaming } from './formula-hint.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { LostWords } from './lost-words.tsx'
import { copyInto, fieldLook, leaveFirst } from './table-field.ts'
import { TableGrips } from './table-grips.tsx'
import { cellAfter, tableKey } from './table-keys.ts'
import { isWritingIn, type Message, begin as tableBegins, update, withRange } from './table-model.ts'
import { finished, type Span, spans } from './table-pull.ts'
import { chosenCells, isAFormula, type Look, names, type Range, type Table, typedIn, written } from './table-range.ts'
import { TableTools } from './table-tools.tsx'
import { notKept, Unsaved } from './unsaved.ts'
import { chartBeside, type Made, rowBeside } from './work-actions.ts'

export interface Place {
  readonly revision: number
  readonly frame: WorldFrame
  readonly viewport: Viewport
  readonly begin: (event: PointerEvent, frame: WorldFrame) => void
  readonly frames: readonly WorldFrame[]
  readonly made: Made
  /** The chosen cells. */
  readonly range: Range | undefined
  readonly setRange: (range: Range | undefined) => void
  readonly undo: () => void
  readonly redo: () => void
  readonly issue: (message: string) => void
}
const lone = { top: -1, bottom: -1, left: -1, right: -1 }
const nowhere = { atRow: -1, atColumn: -1, here: lone, there: lone }
const clamp = (n: number, most: number): number => Math.max(0, Math.min(most, n))

/** Writing in the cells of a table where it stands. One hidden field has the focus and moves from cell to cell. */
export function TableOnBoard({
  frame,
  frames,
  made,
  range,
  setRange,
  table: whole,
  viewport,
  begin,
  undo,
  redo,
  issue,
  revision,
  send,
}: Place & Omit<Controls, 'can'> & { readonly table: Table }): ReactNode {
  const [model, change] = useModel(tableBegins, update),
    { draft, stranded, naming, result, pull } = model
  const [{ watch, write: remember }] = useState(() => new Unsaved((text) => issue(notKept(text))))
  // What a filter hides cannot be written in here. Places in formulas count all rows.
  const { table, shown: seen } = seenTable(whole),
    placeOf = (row: number) => (table === whole ? row : whole.rows.findIndex((one) => one.id === table.rows[row]?.id))
  const { id } = frame,
    { zoom } = viewport.camera,
    corner = viewport.project({ space: 'world', x: frame.x, y: frame.y })
  if (isRefusal(corner)) return null
  const top = headingOf(table),
    columns = spans(table.columns.map((column) => ({ id: column.id, size: column.width }))),
    rows = spans([
      ...(top === 0 ? [] : [{ id: names, size: top }]),
      ...table.rows.map((row) => ({ id: row.id as string, size: row.height })),
    ])
  const cells = range && chosenCells(id, whole, range),
    { atRow, atColumn, here, there } = cells ?? nowhere,
    isIn = cells !== undefined,
    // A merged cell is written in its first place, whichever of them was chosen.
    at = { row: rows[atRow]?.id ?? '', column: columns[atColumn]?.id ?? '' },
    above = top === 0 ? 0 : 1,
    isWriting = draft !== undefined && isWritingIn(model, at),
    // Somebody deleted the cell, or merged it into another one, while this was written in it.
    lostWords = stranded ?? (isWriting ? undefined : draft?.text)
  const value = isIn ? typedIn(whole, at) : '',
    isFormula = isIn && atRow >= above && isAFormula(table.rows[atRow - above]?.cells[atColumn]),
    shown = atRow < above ? value : String(seen.rows[atRow - above]?.cells[atColumn] ?? '')
  const grid = { rows, columns, zoom }
  const dispatch = (message: Message): void => {
    for (const command of change(message))
      switch (command._tag) {
        case 'Remember':
          remember(command.text)
          break
        case 'Fill': {
          const { at, text, since } = command,
            isThere = send([written(id, at, text)], 'Fill in a cell', since)
          dispatch(isThere ? { _tag: 'Filled', at, text } : { _tag: 'Refused', text })
          break
        }
        case 'Finish': {
          const { range: next, step } = finished(command.pull, grid, id)
          if (next !== undefined) setRange(next)
          if (step !== undefined) send([step[0]], step[1])
        }
      }
  }
  const write = (text: string) => dispatch({ _tag: 'Written', at, value, revision, text })
  const pick = (row: number, column: number, extend = false) => {
    const next = {
      row: rows[clamp(row, rows.length - 1)]?.id ?? '',
      column: columns[clamp(column, columns.length - 1)]?.id ?? '',
    }
    setRange(extend && range !== undefined ? { ...range, to: next } : { at: next, to: next })
    dispatch({ _tag: 'Moved', wrote: isWriting })
  }
  const writeIn = (row: number, column: number) => {
    const spot = { row: rows[row]?.id ?? '', column: columns[column]?.id ?? '' },
      { atRow: down, atColumn: across } = chosenCells(id, whole, { at: spot, to: spot }) ?? nowhere,
      first = { row: rows[down]?.id ?? '', column: columns[across]?.id ?? '' }
    dispatch({ _tag: 'Began', at: first, value: typedIn(whole, first), revision })
  }
  const keep = () => dispatch({ _tag: 'Kept', at, value })
  /** After what was being written, or that would be lost. */
  const sendKept: Controls['send'] = (...change) => {
    keep()
    return send(...change)
  }
  const make = (edits: readonly Command[] | undefined, says: string) => {
    if (edits !== undefined && edits.length > 0) send(edits, says)
  }
  const paste = (event: ClipboardEvent) => {
    if (isWriting || cells === undefined) return
    event.preventDefault()
    const { edits, range: next } = cells.pasted({
      html: event.clipboardData.getData('text/html'),
      text: event.clipboardData.getData('text/plain'),
    })
    make(edits, 'Paste')
    if (next !== undefined) setRange(next)
  }
  const styled = (look: Look) => {
    keep()
    make(cells?.styled(look), 'Change how cells look')
  }
  const lookNow = table.rows.find((row) => row.id === at.row)?.looks?.find((look) => look.column === at.column)
  const addRow = (below: string | null) => {
    const { row, edits } = rowBeside(whole, id, below, 'below'),
      column = isIn ? at.column : (columns[0]?.id ?? '')
    keep()
    if (whole.rows.length < mostRows && send(edits, 'Add row')) setRange({ at: { row, column }, to: { row, column } })
    return row
  }
  const leave = (field: Element) => {
    setRange(undefined)
    field
      .closest('.ao-board-canvas')
      ?.querySelector<HTMLElement>(`[data-frame="${id}"]`)
      ?.focus({ preventScroll: true })
  }
  const tab = (by: 1 | -1) => {
    keep()
    const wide = columns.length,
      next = cellAfter(table, { at: atRow * wide + atColumn, by, above, rows: rows.length })
    if (next >= rows.length * wide) {
      const row = addRow(null),
        column = columns[0]?.id ?? ''
      setRange({ at: { row, column }, to: { row, column } })
    } else if (next >= 0) pick(Math.floor(next / wide), next % wide)
  }
  const chooseAll = () => {
    const [row, column] = [rows[above]?.id ?? '', columns[0]?.id ?? '']
    setRange({ at: { row, column }, to: { row: rows.at(-1)?.id ?? '', column: columns.at(-1)?.id ?? '' } })
  }
  const go = (down: number, right: number, extend: boolean) => {
    // From the far side of a merged cell, or it would take several steps to get past it.
    const from = extend ? there : here,
      beyond = (by: number, first: number, last: number) => (by < 0 ? first - 1 : by > 0 ? last + 1 : first)
    pick(beyond(down, from.top, from.bottom), beyond(right, from.left, from.right), extend)
  }
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    const act = tableKey(event, isWriting)
    if (act === undefined) return
    event.preventDefault()
    switch (act.does) {
      case 'keep':
        keep()
        return pick(here.bottom + 1, atColumn)
      case 'write':
        return write(value)
      case 'tab':
        return tab(act.by)
      case 'stop':
        return dispatch({ _tag: 'Left', at, value })
      case 'leave':
        return leave(event.currentTarget)
      case 'undo':
        return undo()
      case 'redo':
        return redo()
      case 'look':
        return styled({ [act.what]: lookNow?.[act.what] !== true })
      case 'tools':
        return event.currentTarget.closest('.ao-table')?.querySelector<HTMLElement>('.ao-table-tools button')?.focus()
      case 'all':
        return chooseAll()
      case 'clear':
        return make(cells?.cleared(), 'Clear cells')
      case 'go':
        return go(act.down, act.right, event.shiftKey)
    }
  }

  const cellUnder = (event: MouseEvent, layer: Element) => {
    const { x, y } = pointIn(layer, event)
    const find = (list: readonly Span[], at: number) =>
      clamp(
        list.findLastIndex((span) => span.start <= at / zoom),
        list.length - 1,
      )
    return [find(rows, y), find(columns, x)] as const
  }
  /** While a formula is written, a press on a cell puts its name there, and a drag the names of the first and the last. */
  const nameCell = (event: MouseEvent, layer: Element): boolean => {
    const field = layer.parentElement?.querySelector<HTMLTextAreaElement>('.ao-table-field'),
      [row, column] = cellUnder(event, layer)
    if (field == null || draft === undefined || !isWriting || row < above) return false
    if (naming === undefined && !isNaming(field.value.slice(0, field.selectionStart))) return false
    const now = naming ?? {
        before: field.value.slice(0, field.selectionStart),
        after: field.value.slice(field.selectionEnd),
        ...{ row: placeOf(row - above), column },
      },
      text = withRange(now, { row: placeOf(row - above), column })
    if (row === atRow && column === atColumn) return true
    field.value = text
    field.setSelectionRange(text.length - now.after.length, text.length - now.after.length)
    dispatch({ _tag: 'Named', at, value, revision, text, naming: now })
    return true
  }
  const enter = (event: PointerEvent<HTMLElement>) => {
    if (!event.isPrimary || event.button !== 0 || (event.ctrlKey && isApple())) return
    const layer = event.currentTarget
    if (!isIn) {
      // The first drag moves the table. A click without one goes into the cells.
      const { clientX, clientY } = event,
        [row, column] = cellUnder(event, layer)
      begin(event, frame)
      layer.ownerDocument.addEventListener(
        'pointerup',
        (up) => {
          if (Math.hypot(up.clientX - clientX, up.clientY - clientY) >= slackOf(up.pointerType)) return
          pick(row, column)
          // The first press of a double-click chose the table, so this is the second one.
          const second = (click: MouseEvent['nativeEvent']) => {
            if (click.detail > 1) writeIn(row, column)
          }
          layer.ownerDocument.addEventListener('click', second, { once: true, capture: true })
        },
        { once: true, capture: true },
      )
      return
    }
    event.stopPropagation()
    layer.setPointerCapture(event.pointerId)
    if (nameCell(event, layer)) return
    keep()
    layer.parentElement?.querySelector('textarea')?.focus({ preventScroll: true })
    pick(...cellUnder(event, layer), event.shiftKey)
  }

  const width = columns.reduce((sum, span) => sum + span.size, 0) * zoom,
    height = rows.reduce((sum, span) => sum + span.size, 0) * zoom
  const rectangle = (one: {
    readonly top: number
    readonly bottom: number
    readonly left: number
    readonly right: number
  }) => {
    const [first, last, above, below] = [columns[one.left], columns[one.right], rows[one.top], rows[one.bottom]]
    return {
      left: (first?.start ?? 0) * zoom,
      top: (above?.start ?? 0) * zoom,
      width: ((last?.start ?? 0) + (last?.size ?? 0) - (first?.start ?? 0)) * zoom,
      height: ((below?.start ?? 0) + (below?.size ?? 0) - (above?.start ?? 0)) * zoom,
    }
  }
  const cell = isIn ? rectangle(here) : undefined
  const many = cells?.count ?? 0,
    [high, wide] = [here.bottom - here.top + 1, here.right - here.left + 1]
  const cellName =
    atRow < above
      ? phrase('Name of column {atColumn}: {value}', { atColumn: atColumn + 1, value })
      : [
          phrase('{column}, row {row}: {value}', {
            column: table.columns[atColumn]?.label ?? '',
            row: placeOf(atRow - above) + 1,
            value: shown === '' ? phrase('empty') : shown,
          }),
          ...(isFormula ? [`Formula ${value}`] : []),
          ...(high * wide > 1
            ? [
                phrase('Merged over {rows} and {columns}', {
                  rows: phrase('{count} row|{count} rows', { count: high }),
                  columns: phrase('{count} column|{count} columns', { count: wide }),
                }),
              ]
            : []),
        ].join('. ')
  /** What the formula that was just written gives. The next cell is chosen by then. */
  const [doneColumn, doneRow] = [
      table.columns.findIndex((one) => one.id === result?.column),
      whole.rows.findIndex((one) => one.id === result?.row),
    ],
    outcome =
      doneColumn < 0 || doneRow < 0
        ? ''
        : phrase('{cell} shows {value}. ', {
            cell: nameOfCell(doneColumn, doneRow),
            value: String(shownTable(whole).rows[doneRow]?.cells[doneColumn] ?? phrase('nothing')),
          })
  const wholeName = many > 1 ? phrase('{cell}. {many} cells chosen', { cell: cellName, many }) : cellName
  return (
    <div
      ref={watch}
      className="ao-table"
      data-in={isIn ? 'yes' : undefined}
      style={{ left: corner.x, top: corner.y, width, height }}
      onMouseDown={(event) => {
        // Keeps the focus in the field, so that the next key still reaches the cell.
        if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault()
        if (isIn) event.stopPropagation()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <div
        className="ao-table-cells"
        data-in={isIn ? 'yes' : undefined}
        style={{ width: Math.min(width, frame.width * zoom), height: Math.min(height, frame.height * zoom) }}
        onPointerDown={enter}
        onPointerMove={(event) => {
          if (isIn && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.stopPropagation()
            if (naming !== undefined) nameCell(event, event.currentTarget)
            else pick(...cellUnder(event, event.currentTarget), true)
          }
        }}
        onPointerUp={(event) => {
          if (isIn) event.stopPropagation()
          dispatch({ _tag: 'NamingEnded' })
        }}
        onLostPointerCapture={() => dispatch({ _tag: 'NamingEnded' })}
        onDoubleClick={() => {
          if (isIn && !isWriting) write(value)
        }}
        onContextMenu={(event) => {
          // The menu is for the cell under the pointer, unless that is one of the chosen ones.
          const [row, column] = cellUnder(event, event.currentTarget)
          if (cells === undefined) return
          if (row < cells.top || row > cells.bottom || column < cells.left || column > cells.right) pick(row, column)
        }}
      />
      {cells === undefined ? null : <div className="ao-table-range" style={rectangle(cells)} />}
      <TableGrips {...{ grid, width, height, above, placeOf, isIn, pull, dispatch, keep }} chosen={cells} />
      <p className="ao-unseen" role="status">
        {cell === undefined || isWriting ? '' : `${outcome}${wholeName}`}
      </p>
      {cell === undefined ? null : (
        <textarea
          autoFocus
          className="ao-table-field"
          data-writing={isWriting ? 'yes' : undefined}
          aria-label={wholeName}
          maxLength={at.row === names ? 256 : 2000}
          spellCheck={isWriting}
          value={isWriting ? draft.text : ''}
          style={{
            ...cell,
            // A formula is longer than what it gives, and is read in one line.
            ...(isWriting && draft.text.startsWith('=')
              ? { whiteSpace: 'pre', width: Math.max(cell.width, (draft.text.length * 7.5 + 24) * zoom) }
              : {}),
            ...fieldLook(lookNow, cell.height, zoom),
          }}
          onFocus={(event) => event.currentTarget.setSelectionRange(2000, 2000)}
          onChange={(event) => write(event.currentTarget.value)}
          onKeyDown={press}
          onBlur={keep}
          onPaste={paste}
          onCopy={(event) => {
            if (isWriting) return
            event.preventDefault()
            copyInto(event.clipboardData, cells?.copied())
          }}
          onCut={(event) => {
            if (isWriting) return
            event.preventDefault()
            copyInto(event.clipboardData, cells?.copied(true))
            make(cells?.cleared(), 'Cut cells')
          }}
          onPointerDown={(event) => event.stopPropagation()}
          ref={leaveFirst}
        />
      )}
      {isWriting && cell !== undefined && atRow >= above && draft.text.startsWith('=') ? (
        <FormulaHint table={whole} at={at} text={draft.text} place={cell} />
      ) : null}
      {lostWords === undefined ? null : (
        <LostWords
          text={lostWords}
          change={(text) => dispatch({ _tag: 'LostWritten', text })}
          close={(field) => {
            dispatch({ _tag: 'LostLeft' })
            leave(field)
          }}
        />
      )}
      <TableTools
        id={id}
        table={whole}
        above={corner.y > 64}
        height={height + (whole.filter === undefined || corner.y > 64 ? 0 : tableFilterHeight * zoom)}
        left={corner.x}
        room={viewport.camera.width - corner.x}
        look={lookNow}
        rows={cells?.rowIds ?? []}
        columns={cells?.columnIds ?? []}
        full={{ rows: whole.rows.length >= mostRows, columns: table.columns.length >= mostColumns }}
        addRow={() => addRow(rows[cells?.bottom ?? rows.length - 1]?.id ?? null)}
        grip={(event) => {
          keep()
          begin(event, frame)
        }}
        chart={() => {
          const chart = chartBeside(frame, frames)
          if (send(chart.edits, 'Add chart')) made(chart.id, chart.box)
        }}
        merging={cells?.merging() ?? []}
        unmerging={cells?.unmerging() ?? []}
        styled={styled}
        send={sendKept}
      />
    </div>
  )
}
