import type { PointerEvent, ReactNode } from 'react'
import { BarGap, IconPress, Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { CellLooks } from './cell-look.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { TableFilter } from './table-filter.tsx'

type Table = NonNullable<WorldFrame['matrix']>
type Look = NonNullable<Table['rows'][number]['looks']>[number]
const fills = perLanguage(
  () =>
    [
      ['#ffe27a', phrase('Yellow cells')],
      ['#bfe8d4', phrase('Green cells')],
      ['#c4dcfb', phrase('Blue cells')],
      ['#f9c5d8', phrase('Pink cells')],
      ['#e4e7ec', phrase('Grey cells')],
    ] as const,
)
const sides = perLanguage(
  () =>
    [
      ['left', 'alignLeft', phrase('Align left')],
      ['center', 'alignCentre', phrase('Align in the middle')],
      ['right', 'alignRight', phrase('Align right')],
    ] as const,
)
interface Input {
  readonly id: string
  readonly table: Table
  readonly above: boolean
  readonly height: number
  /** Where the table begins from the left end of the board, and how much room is from there to the right end. */
  readonly left: number
  readonly room: number
  readonly look: Look | undefined
  /** The rows and columns with a chosen cell. */
  readonly rows: readonly string[]
  readonly columns: readonly string[]
  /** Makes the chosen cells one, or separate again. Nothing if neither can be done. */
  readonly merging: readonly Command[]
  readonly unmerging: readonly Command[]
  readonly full: { readonly rows: boolean; readonly columns: boolean }
  readonly addRow: () => void
  readonly chart: () => void
  readonly grip: (event: PointerEvent) => void
  readonly styled: (look: Omit<Extract<Command, { edit: 'styleBoardCells' }>, 'edit' | 'id' | 'from' | 'to'>) => void
  readonly send: Controls['send']
}
/** What can be done with the chosen cells, right above the table. */
export function TableTools(props: Input): ReactNode {
  const { id, table, look, rows, columns, full, styled, send } = props
  const next = table.columns[table.columns.findIndex((one) => one.id === columns.at(-1)) + 1]?.id ?? null
  return (
    <div
      className="ao-table-tools"
      role="toolbar"
      aria-label={phrase('Table')}
      data-above={props.above ? 'yes' : undefined}
      style={{ '--away': props.height + 22, '--left': props.left, '--room': props.room }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span className="ao-table-move" title={phrase('Drag to move the table')} onPointerDown={props.grip}>
        ⠿
      </span>
      {rows.length === 0 ? null : (
        <>
          {fills.map(([fill, says]) => (
            <button
              key={fill}
              type="button"
              className="ao-colour"
              aria-label={says}
              title={says}
              aria-pressed={look?.fill === fill}
              style={{ background: fill }}
              onClick={() => styled({ fill: look?.fill === fill ? null : fill })}
            />
          ))}
          <IconPress
            icon="bold"
            says={phrase('Bold')}
            on={look?.bold === true}
            onPress={() => styled({ bold: look?.bold !== true })}
          />
          {sides.map(([side, icon, says]) => (
            <IconPress
              key={side}
              icon={icon}
              says={says}
              on={look?.align === side}
              onPress={() => styled({ align: look?.align === side ? null : side })}
            />
          ))}
          {props.unmerging.length > 0 ? (
            <Press
              says={phrase('Unmerge')}
              whole={phrase('Unmerge cells')}
              onPress={() => send(props.unmerging, 'Unmerge cells')}
            />
          ) : (
            <Press
              says={phrase('Merge')}
              whole={phrase('Merge cells')}
              off={props.merging.length === 0}
              onPress={() => send(props.merging, 'Merge cells')}
            />
          )}
          <BarGap />
        </>
      )}
      <CellLooks
        id={id}
        table={table}
        look={look}
        hasCells={rows.length > 0}
        many={{ rows: rows.length > 1, columns: columns.length > 1 }}
        styled={styled}
        send={send}
      />
      <TableFilter id={id} table={table} column={columns[0]} send={send} />
      <Press icon="plus" says={phrase('Row')} off={full.rows} onPress={props.addRow} />
      <Press
        icon="plus"
        says={phrase('Column')}
        off={full.columns}
        onPress={() =>
          send(
            [
              {
                edit: 'insertBoardColumn',
                id,
                label: `Column ${table.columns.length + 1}`,
                before: columns.length === 0 ? null : next,
              },
            ],
            'Add column',
          )
        }
      />
      {rows.length === 0 ? null : (
        <Press
          icon="bin"
          says={rows.length === 1 ? phrase('Delete row') : phrase('Delete rows')}
          off={table.rows.length === rows.length}
          onPress={() =>
            send(
              rows.map((row) => ({ edit: 'deleteBoardRow', id, row })),
              'Delete rows',
            )
          }
        />
      )}
      {columns.length === 0 ? null : (
        <Press
          icon="bin"
          says={columns.length === 1 ? phrase('Delete column') : phrase('Delete columns')}
          off={table.columns.length === columns.length}
          onPress={() =>
            send(
              columns.map((column) => ({ edit: 'deleteBoardColumn', id, column })),
              'Delete columns',
            )
          }
        />
      )}
      <BarGap />
      <Press
        says={phrase('Names')}
        on={table.heading !== false}
        onPress={() =>
          send(
            [{ edit: 'showBoardHeading', id, shown: table.heading === false }],
            table.heading === false ? 'Show column names' : 'Hide column names',
          )
        }
      />
      <Press icon="chart" says={phrase('Chart')} onPress={props.chart} />
    </div>
  )
}
