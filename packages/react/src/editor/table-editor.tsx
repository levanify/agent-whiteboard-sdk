import { tableHeadingHeight } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'

type Table = NonNullable<WorldFrame['matrix']>
interface Draft {
  readonly columns: readonly { readonly id: string; readonly label: string; readonly width: number }[]
  readonly rows: readonly {
    readonly id: string
    readonly height: number
    readonly cells: readonly (string | number | null)[]
  }[]
}
type Cell = Draft['rows'][number]['cells'][number]

/** "12", "-3.5" and "1e3" are numbers. "007" and "1,5" stay text. */
export function cellOf(text: string): Cell {
  const words = text.trim()
  if (words === '') return null
  return /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(words) && Number.isFinite(Number(words))
    ? Number(words)
    : text
}
const nextId = (letter: string, used: readonly { readonly id: string }[]): string => {
  const taken = new Set(used.map(({ id }) => id))
  let n = used.length + 1
  while (taken.has(`${letter}_${n}`)) n++
  return `${letter}_${n}`
}

interface Input extends Controls {
  readonly frame: WorldFrame
  readonly table: Table
  readonly revision: number
}
export function TableEditor({ frame, table, revision, send }: Input): ReactNode {
  const { id } = frame,
    { columns, rows, plot } = table
  const replace = (next: Draft, says: string) => {
    const edits: Command[] = [{ edit: 'setBoardTable', id, columns: next.columns, rows: next.rows }]
    if (
      plot !== undefined &&
      [plot.labels, plot.values].every((key) => next.columns.some((column) => column.id === key))
    )
      edits.push({ edit: 'plotBoardTable', id, ...plot })
    const width = next.columns.reduce((sum, column) => sum + column.width, 0),
      height = tableHeadingHeight + next.rows.reduce((sum, row) => sum + row.height, 0)
    if (plot === undefined && (width !== frame.width || height !== frame.height))
      edits.push({ edit: 'resizeFrame', id, width, height })
    send(edits, says, revision)
  }
  const numbers = columns.filter((_, i) => rows.some((row) => typeof row.cells[i] === 'number')),
    words = columns.filter((_, i) => rows.every((row) => typeof row.cells[i] === 'string'))
  const values = numbers.find((column) => column.id === plot?.values) ?? numbers[0],
    labels = words.find((column) => column.id === plot?.labels) ?? words[0]
  const show = (kind: string) => {
    if (kind === 'table') send([{ edit: 'setBoardTable', id, columns, rows }], 'Show as a table', revision)
    else if ((kind === 'column' || kind === 'bar' || kind === 'line') && values !== undefined && labels !== undefined)
      send([{ edit: 'plotBoardTable', id, kind, labels: labels.id, values: values.id }], 'Show as a chart', revision)
  }
  return (
    <section className="ao-panel-part" aria-label="Table">
      <h3 className="ao-panel-title">Table</h3>
      <div className="ao-board-cells">
        <table>
          <thead>
            <tr>
              {columns.map((column, at) => (
                <th key={column.id}>
                  <CellField
                    key={column.label}
                    says={`Heading ${at + 1}`}
                    value={column.label}
                    save={(label) => {
                      if (label.trim() !== '')
                        replace(
                          { rows, columns: columns.map((one) => (one.id === column.id ? { ...one, label } : one)) },
                          'Rename column',
                        )
                    }}
                  />
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, line) => (
              <tr key={row.id}>
                {columns.map((column, at) => (
                  <td key={column.id}>
                    <CellField
                      key={String(row.cells[at])}
                      says={`${column.label}, row ${line + 1}`}
                      value={String(row.cells[at] ?? '')}
                      save={(text) =>
                        send(
                          [{ edit: 'setBoardCell', id, row: row.id, column: column.id, value: cellOf(text) }],
                          'Fill in a cell',
                          revision,
                        )
                      }
                    />
                  </td>
                ))}
                <td>
                  <IconPress
                    icon="bin"
                    says={`Delete row ${line + 1}`}
                    off={rows.length === 1}
                    onPress={() => replace({ columns, rows: rows.toSpliced(line, 1) }, 'Delete row')}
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
          says="Row"
          off={rows.length >= 256}
          onPress={() => {
            const cells = columns.map((column) => (plot !== undefined && column.id === plot.labels ? 'New' : null))
            replace(
              { columns, rows: [...rows, { id: nextId('r', rows), height: rows.at(-1)?.height ?? 32, cells }] },
              'Add row',
            )
          }}
        />
        <Press
          icon="plus"
          says="Column"
          off={columns.length >= 32}
          onPress={() =>
            replace(
              {
                columns: [...columns, { id: nextId('c', columns), label: `Column ${columns.length + 1}`, width: 120 }],
                rows: rows.map((row) => ({ ...row, cells: [...row.cells, null] })),
              },
              'Add column',
            )
          }
        />
        <Press
          says="Delete last column"
          off={columns.length === 1}
          onPress={() =>
            replace(
              { columns: columns.slice(0, -1), rows: rows.map((row) => ({ ...row, cells: row.cells.slice(0, -1) })) },
              'Delete column',
            )
          }
        />
      </div>
      <label className="ao-field">
        Show as
        <select
          className="ao-input"
          value={plot?.kind ?? 'table'}
          onChange={(event) => show(event.currentTarget.value)}
        >
          <option value="table">Table</option>
          <option value="column" disabled={!values || !labels}>
            Column chart
          </option>
          <option value="bar" disabled={!values || !labels}>
            Bar chart
          </option>
          <option value="line" disabled={!values || !labels}>
            Line chart
          </option>
        </select>
      </label>
      {values && labels ? null : (
        <p className="ao-quiet">A chart needs a column with a name in every row and a column with numbers.</p>
      )}
      {plot === undefined ? null : (
        <div className="ao-pair">
          {(['labels', 'values'] as const).map((part) => (
            <label className="ao-field" key={part}>
              {part === 'labels' ? 'Names' : 'Numbers'}
              <select
                className="ao-input"
                value={plot[part]}
                onChange={(event) =>
                  send(
                    [{ edit: 'plotBoardTable', id, ...plot, [part]: event.currentTarget.value }],
                    'Change chart',
                    revision,
                  )
                }
              >
                {(part === 'labels' ? words : numbers).map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </section>
  )
}

/** Saves when you leave it or press Enter. */
export function CellField({
  says,
  value,
  save,
  type = 'text',
}: {
  readonly says: string
  readonly value: string
  readonly save: (value: string) => void
  readonly type?: 'text' | 'date'
}): ReactNode {
  const [text, setText] = useState(value)
  return (
    <input
      type={type}
      aria-label={says}
      className="ao-board-cell"
      maxLength={2000}
      value={text}
      onChange={(event) => setText(event.currentTarget.value)}
      onBlur={() => {
        if (text !== value) save(text)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}
