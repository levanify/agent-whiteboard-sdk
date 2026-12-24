import {
  columnLetters,
  headingOf,
  isCovered,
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
import { phrase } from '../language/phrase.ts'
import { slackOf } from './fingers.ts'
import { FormulaHint, isNaming } from './formula-hint.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { LostWords } from './lost-words.tsx'
import { chosenCells, isAFormula, type Look, names, type Range, type Table, typedIn, written } from './table-range.ts'
import { TableTools } from './table-tools.tsx'
import { notKept, Unsaved } from './unsaved.ts'
import { chartBeside, type Made, rowBeside } from './work-actions.ts'

interface Pull {
  readonly what: 'width' | 'height' | 'moveColumn' | 'moveRow'
  readonly id: string
  readonly from: number
  readonly by: number
}
interface Span {
  readonly id: string
  readonly start: number
  readonly size: number
}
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
const spans = (list: readonly { readonly id: string; readonly size: number }[]): readonly Span[] => {
  let start = 0
  return list.map(({ id, size }) => {
    const span = { id, start, size }
    start += size
    return span
  })
}
interface Draft {
  /** The cell that it is for. */
  readonly row: string
  readonly column: string
  readonly text: string
  /** What was in the cell when writing in it began. Somebody else can write there too. */
  readonly was: string
  readonly since: number
}
/** The name of a cell that a press put into a formula, which grows to a range while the pointer moves on. */
interface Naming {
  /** What stands around the name. It stays the same, so a move that comes before the last one is drawn does no harm. */
  readonly before: string
  readonly after: string
  readonly row: number
  readonly column: number
}
/** The formula with the names of the first cell and the one that the pointer is on. */
function withRange({ before, after, row, column }: Naming, to: Pick<Naming, 'row' | 'column'>): string {
  const [one, last] = [nameOfCell(column, row), nameOfCell(to.column, to.row)]
  return `${before}${one === last ? one : `${one}:${last}`}${after}`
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
  const [draft, setDraft] = useState<Draft>(),
    [stranded, setStranded] = useState<string>(),
    [naming, setNaming] = useState<Naming>(),
    [result, setResult] = useState<Range['at']>(),
    [pull, setPull] = useState<Pull>(),
    [{ watch, write: remember }] = useState(() => new Unsaved((text) => issue(notKept(text))))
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
    isWriting = draft !== undefined && draft.row === at.row && draft.column === at.column,
    // Somebody deleted the cell, or merged it into another one, while this was written in it.
    lostWords = stranded ?? (isWriting ? undefined : draft?.text)
  const value = isIn ? typedIn(whole, at) : '',
    isFormula = isIn && atRow >= above && isAFormula(table.rows[atRow - above]?.cells[atColumn]),
    shown = atRow < above ? value : String(seen.rows[atRow - above]?.cells[atColumn] ?? '')
  const write = (text: string | undefined) => {
    const begun = isWriting ? { was: draft.was, since: draft.since } : { was: value, since: revision }
    setDraft(text === undefined ? undefined : { ...at, text, ...begun })
    remember(text === value ? undefined : text)
    setNaming(undefined)
    setResult(undefined)
  }
  const pick = (row: number, column: number, extend = false) => {
    const next = {
      row: rows[clamp(row, rows.length - 1)]?.id ?? '',
      column: columns[clamp(column, columns.length - 1)]?.id ?? '',
    }
    setRange(extend && range !== undefined ? { ...range, to: next } : { at: next, to: next })
    // What a formula gives is said once, with the step away from it.
    if (!isWriting) setResult(undefined)
  }
  const writeIn = (row: number, column: number) => {
    const spot = { row: rows[row]?.id ?? '', column: columns[column]?.id ?? '' },
      { atRow: down, atColumn: across } = chosenCells(id, whole, { at: spot, to: spot }) ?? nowhere,
      first = { row: rows[down]?.id ?? '', column: columns[across]?.id ?? '' },
      text = typedIn(whole, first)
    setDraft({ ...first, text, was: text, since: revision })
  }
  const keep = () => {
    if (draft === undefined || !isWriting) return
    const { text, was, since } = draft
    write(undefined)
    if (text === value || text === was || (at.row === names && text.trim() === '')) return
    if (!send([written(id, at, text)], 'Fill in a cell', since)) {
      setStranded(text)
      remember(text)
    } else if (text.startsWith('=')) setResult(at)
  }
  /** After what was being written, or that would be lost. */
  const sendKept: Controls['send'] = (...change) => {
    keep()
    return send(...change)
  }
  const change = (edits: readonly Command[] | undefined, says: string) => {
    if (edits !== undefined && edits.length > 0) send(edits, says)
  }
  const paste = (event: ClipboardEvent) => {
    if (isWriting || cells === undefined) return
    event.preventDefault()
    const { edits, range: next } = cells.pasted({
      html: event.clipboardData.getData('text/html'),
      text: event.clipboardData.getData('text/plain'),
    })
    change(edits, 'Paste')
    if (next !== undefined) setRange(next)
  }
  const styled = (look: Look) => {
    keep()
    change(cells?.styled(look), 'Change how cells look')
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
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    const { key, shiftKey } = event,
      isCommand = event.ctrlKey || event.metaKey
    const done = () => event.preventDefault()
    if (key === 'Enter' && !(isWriting && (shiftKey || event.altKey))) {
      done()
      if (isWriting) {
        keep()
        pick(here.bottom + 1, atColumn)
      } else write(value)
    } else if (key === 'Tab') {
      done()
      keep()
      const step = shiftKey ? -1 : 1
      let next = atRow * columns.length + atColumn + step
      while (
        next >= above * columns.length &&
        next < rows.length * columns.length &&
        isCovered(table, Math.floor(next / columns.length) - above, next % columns.length)
      )
        next += step
      if (next >= rows.length * columns.length) {
        const row = addRow(null),
          column = columns[0]?.id ?? ''
        setRange({ at: { row, column }, to: { row, column } })
      } else if (next >= 0) pick(Math.floor(next / columns.length), next % columns.length)
    } else if (key === 'Escape') {
      done()
      if (isWriting) write(undefined)
      else leave(event.currentTarget)
    } else if (isWriting) return
    else if (isCommand && key.toLowerCase() === 'z') {
      done()
      if (shiftKey) redo()
      else undo()
    } else if (isCommand && key.toLowerCase() === 'y') {
      done()
      redo()
    } else if (isCommand && key.toLowerCase() === 'b') {
      done()
      styled({ bold: lookNow?.bold !== true })
    } else if (isCommand && key.toLowerCase() === 'i') {
      done()
      styled({ italic: lookNow?.italic !== true })
    } else if (isCommand && key.toLowerCase() === 'u') {
      done()
      styled({ underline: lookNow?.underline !== true })
    } else if (event.altKey && key === 'F10') {
      done()
      event.currentTarget.closest('.ao-table')?.querySelector<HTMLElement>('.ao-table-tools button')?.focus()
    } else if (isCommand && key.toLowerCase() === 'a') {
      done()
      const [row, column] = [rows[top === 0 ? 0 : 1]?.id ?? '', columns[0]?.id ?? '']
      setRange({ at: { row, column }, to: { row: rows.at(-1)?.id ?? '', column: columns.at(-1)?.id ?? '' } })
    } else if (key === 'F2') {
      done()
      write(value)
    } else if (key === 'Delete' || key === 'Backspace') {
      done()
      change(cells?.cleared(), 'Clear cells')
    } else {
      const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key]
      if (step === undefined) return
      done()
      const [down = 0, right = 0] = step
      // From the far side of a merged cell, or it would take several steps to get past it.
      const from = shiftKey ? there : here,
        beyond = (by: number, first: number, last: number) => (by < 0 ? first - 1 : by > 0 ? last + 1 : first)
      pick(beyond(down, from.top, from.bottom), beyond(right, from.left, from.right), shiftKey)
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
    write(text)
    setNaming(now)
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

  const pulling = (what: Pull['what'], key: string) => {
    const isAcross = what === 'width' || what === 'moveColumn'
    const read = (event: PointerEvent) => (isAcross ? event.clientX : event.clientY)
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        keep()
        setPull({ what, id: key, from: read(event), by: 0 })
      },
      onPointerMove: (event: PointerEvent) => {
        if (pull?.id !== key) return
        event.stopPropagation()
        setPull({ ...pull, by: read(event) - pull.from })
      },
      onPointerUp: (event: PointerEvent) => {
        if (pull?.id !== key) return
        event.stopPropagation()
        setPull(undefined)
        finish(pull)
      },
      onPointerCancel: () => setPull(undefined),
      onLostPointerCapture: () => setPull(undefined),
    }
  }
  /** Where a dragged row or column would go: before this one of the list, or after all. */
  const landing = ({ what, id: key, by }: Pull): { readonly line: number; readonly before: string | null } => {
    const list = what === 'moveColumn' ? columns : rows.filter((row) => row.id !== names),
      from = list.find((span) => span.id === key),
      middle = (from?.start ?? 0) + (from?.size ?? 0) / 2 + by / zoom,
      next = list.find((span) => span.start + span.size / 2 > middle && span.id !== key)
    const last = list.at(-1)
    return { line: next?.start ?? (last?.start ?? 0) + (last?.size ?? 0), before: next?.id ?? null }
  }
  const finish = (last: Pull) => {
    const { what, id: key, by } = last
    if (what === 'width' || what === 'height') {
      if (by === 0) return
      const size = (what === 'width' ? columns : rows).find((span) => span.id === key)?.size ?? 0,
        next = Math.round(Math.max(what === 'width' ? 28 : 20, size + by / zoom))
      send(
        what === 'width'
          ? [{ edit: 'setBoardColumn', id, column: key, width: next }]
          : [{ edit: 'resizeBoardRow', id, row: key, height: next }],
        what === 'width' ? 'Change column width' : 'Change row height',
      )
      return
    }
    const isColumn = what === 'moveColumn'
    const whole = isColumn
      ? { at: { row: rows[0]?.id ?? '', column: key }, to: { row: rows.at(-1)?.id ?? '', column: key } }
      : { at: { row: key, column: columns[0]?.id ?? '' }, to: { row: key, column: columns.at(-1)?.id ?? '' } }
    setRange(whole)
    if (Math.abs(by) < 4) return
    const { before } = landing(last)
    const list = isColumn ? columns : rows
    if (list[list.findIndex((span) => span.id === key) + 1]?.id === (before ?? undefined)) return
    send(
      [
        isColumn
          ? { edit: 'moveBoardColumn', id, column: key, before }
          : { edit: 'moveBoardRow', id, row: key, before },
      ],
      isColumn ? 'Move column' : 'Move row',
    )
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
  const line =
    pull === undefined
      ? undefined
      : pull.what === 'width' || pull.what === 'height'
        ? { isUpright: pull.what === 'width', at: edgeOf(pull) + pull.by }
        : { isUpright: pull.what === 'moveColumn', at: landing(pull).line * zoom }
  function edgeOf({ what, id: key }: Pull): number {
    const span = (what === 'width' ? columns : rows).find((one) => one.id === key)
    return ((span?.start ?? 0) + (span?.size ?? 0)) * zoom
  }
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
    finished =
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
          setNaming(undefined)
        }}
        onLostPointerCapture={() => setNaming(undefined)}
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
      {columns.map((span, index) => (
        <span
          key={`w${span.id}`}
          className="ao-table-edge"
          data-way="x"
          title={phrase('Drag to change the width')}
          style={{ left: (span.start + span.size) * zoom - 3, height }}
          {...pulling('width', table.columns[index]?.id ?? '')}
        />
      ))}
      {rows.map((span) =>
        span.id === names ? null : (
          <span
            key={`h${span.id}`}
            className="ao-table-edge"
            data-way="y"
            title={phrase('Drag to change the height')}
            style={{ top: (span.start + span.size) * zoom - 3, width }}
            {...pulling('height', span.id)}
          />
        ),
      )}
      {columns.map((span, index) => (
        <span
          key={`c${span.id}`}
          className="ao-table-grip"
          data-way="x"
          data-on={
            cells !== undefined &&
            span.start >= (columns[cells.left]?.start ?? 0) &&
            span.start <= (columns[cells.right]?.start ?? 0)
          }
          title={phrase('Drag to move this column')}
          style={{ left: span.start * zoom + 8, width: Math.max(4, span.size * zoom - 16) }}
          {...pulling('moveColumn', span.id)}
        >
          {isIn ? columnLetters(index) : null}
        </span>
      ))}
      {rows.map((span, index) =>
        span.id === names ? null : (
          <span
            key={`r${span.id}`}
            className="ao-table-grip"
            data-way="y"
            data-on={
              cells !== undefined &&
              span.start >= (rows[cells.top]?.start ?? 0) &&
              span.start <= (rows[cells.bottom]?.start ?? 0)
            }
            title={phrase('Drag to move this row')}
            style={{ top: span.start * zoom + 4, height: Math.max(4, span.size * zoom - 8) }}
            {...pulling('moveRow', span.id)}
          >
            {isIn && span.size * zoom >= 16 ? placeOf(index - above) + 1 : null}
          </span>
        ),
      )}
      {line === undefined ? null : (
        <span
          className="ao-table-line"
          style={line.isUpright ? { left: line.at - 1, width: 2, height } : { top: line.at - 1, height: 2, width }}
        />
      )}
      <p className="ao-unseen" role="status">
        {cell === undefined || isWriting ? '' : `${finished}${wholeName}`}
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
            change(cells?.cleared(), 'Cut cells')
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
          change={(text) => {
            setDraft(undefined)
            setStranded(text)
            remember(text)
          }}
          close={(field) => {
            setDraft(undefined)
            setStranded(undefined)
            remember(undefined)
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

/** Where the letters of a cell stand while they are written, which is where the table shows them. */
function fieldLook(
  look: NonNullable<Table['rows'][number]['looks']>[number] | undefined,
  height: number,
  zoom: number,
) {
  const size = (look?.size ?? 12) * zoom,
    line = (size * 4) / 3,
    above = { top: 2 * zoom, middle: (height - line) / 2, bottom: height - line - 2 * zoom }[look?.vertical ?? 'middle']
  return {
    fontSize: size,
    padding: `${Math.max(0, above)}px ${8 * zoom}px 0`,
    ...(look?.italic ? { fontStyle: 'italic' } : {}),
    ...(look?.underline ? { textDecoration: 'underline' } : {}),
  }
}
function copyInto(clipboard: DataTransfer, copied: { readonly html: string; readonly text: string } | undefined) {
  if (copied === undefined) return
  clipboard.setData('text/html', copied.html)
  clipboard.setData('text/plain', copied.text)
}
/** Leaves the field before anything outside the table hears of a press, or what was written there would be lost. */
function leaveFirst(field: HTMLTextAreaElement | null) {
  if (field === null) return undefined
  const press = (event: Event) => {
    if (event.target instanceof Node && field.closest('.ao-table')?.contains(event.target) !== true) field.blur()
  }
  window.addEventListener('pointerdown', press, { capture: true })
  return () => window.removeEventListener('pointerdown', press, { capture: true })
}
