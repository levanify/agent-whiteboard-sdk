import { blockAt, hiddenRows, isCovered, mostColumns, mostRows, shownTable } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { cellSaid } from '../language/table-words.ts'
import { CellField } from './cell-field.tsx'
import { cellOf } from './cells.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { isAFormula, typedIn } from './table-range.ts'
import { notKept } from './unsaved.ts'

interface Input extends Controls {
  readonly issue: (message: string) => void
  readonly frame: WorldFrame
  readonly table: NonNullable<WorldFrame['matrix']>
}
/** The cells of a table as a list of fields. It is also the way to the numbers of a table that shows a chart. */
export function TableEditor({ frame, table, send, issue }: Input): ReactNode {
  const { id } = frame,
    { columns, rows } = table,
    shown = shownTable(table),
    hidden = hiddenRows(table),
    lost = (text: string) => issue(notKept(text))
  const one = (edit: Command, says: string) => send([edit], says)
  return (
    <section className="ao-panel-part" aria-label={phrase('Table')}>
      <h3 className="ao-panel-title">{phrase('Table')}</h3>
      <div className="ao-board-cells">
        <table>
          <thead>
            <tr>
              {columns.map((column, at) => (
                <th key={column.id}>
                  <CellField
                    key={column.label}
                    says={phrase('Heading {at}', { at: at + 1 })}
                    lost={lost}
                    value={column.label}
                    save={(label) => {
                      if (label.trim() !== '')
                        one({ edit: 'setBoardColumn', id, column: column.id, label }, 'Rename column')
                    }}
                  />
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, line) => (
              <tr key={row.id} className={hidden.has(row.id) ? 'ao-table-hidden' : undefined}>
                {columns.map((column, at) => {
                  if (isCovered(table, line, at)) return null
                  const value = typedIn(table, { row: row.id, column: column.id }),
                    block = blockAt(table, line, at),
                    isFormula = isAFormula(row.cells[at])
                  return (
                    <td
                      key={column.id}
                      colSpan={block && block.right - block.left + 1}
                      rowSpan={block && block.bottom - block.top + 1}
                    >
                      <CellField
                        key={value}
                        says={cellSaid(
                          { column: column.label, row: line + 1 },
                          hidden.has(row.id),
                          isFormula ? String(shown.rows[line]?.cells[at] ?? phrase('nothing')) : undefined,
                        )}
                        value={value}
                        lost={lost}
                        save={(text) =>
                          one(
                            { edit: 'setBoardCell', id, row: row.id, column: column.id, value: cellOf(text) },
                            'Fill in a cell',
                          )
                        }
                      />
                    </td>
                  )
                })}
                <td>
                  <IconPress
                    icon="bin"
                    says={phrase('Delete row {line}', { line: line + 1 })}
                    off={rows.length === 1}
                    onPress={() => one({ edit: 'deleteBoardRow', id, row: row.id }, 'Delete row')}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ao-sides">
        <Press
          icon="plus"
          says={phrase('Row')}
          off={rows.length >= mostRows}
          onPress={() => one({ edit: 'insertBoardRow', id }, 'Add row')}
        />
        <Press
          icon="plus"
          says={phrase('Column')}
          off={columns.length >= mostColumns}
          onPress={() => one({ edit: 'insertBoardColumn', id, label: `Column ${columns.length + 1}` }, 'Add column')}
        />
      </div>
    </section>
  )
}
