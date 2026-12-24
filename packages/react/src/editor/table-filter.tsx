import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { filterSaid } from '../language/table-words.ts'
import { BarMenu } from './bar-menu.tsx'
import type { Command, Controls } from './frame-properties.tsx'
import type { Table } from './table-range.ts'

type Test = NonNullable<Extract<Command, { edit: 'filterBoardTable' }>['test']>
const tests: Readonly<Record<Test, string>> = perLanguage(() => ({
  contains: phrase('contains'),
  is: phrase('is'),
  empty: phrase('is empty'),
  larger: phrase('is larger than'),
  smaller: phrase('is smaller than'),
}))
const isTest = (text: string): text is Test => text in tests

interface Input {
  readonly id: string
  readonly table: Table
  /** The column of the chosen cell. */
  readonly column: string | undefined
  readonly send: Controls['send']
}
/** The first column that is still there: the picked one, that of the chosen cell, one with a test, or any. */
function firstOf({ columns, filter }: Table, ...ids: readonly (string | undefined)[]): string {
  const wanted = [...ids, filter?.[0]?.column, columns[0]?.id]
  return wanted.find((one) => columns.some(({ id }) => id === one)) ?? ''
}
/** Shows only some rows of a table, for everybody on the board. */
export function TableFilter({ id, table, column, send }: Input): ReactNode {
  const { columns } = table,
    filter = table.filter ?? [],
    [picked, pick] = useState<string>()
  const at = firstOf(table, picked, column)
  return (
    <BarMenu
      id={`${id}-filter`}
      icon="filter"
      says={phrase('Filter')}
      more={filterSaid(table)}
      whole={phrase('Show only some rows')}
      on={filter.length > 0}
    >
      <label className="ao-field">
        {phrase('Rows where')}
        <select className="ao-input" value={at} onChange={(event) => pick(event.currentTarget.value)}>
          {columns.map((one) => (
            <option key={one.id} value={one.id}>
              {one.label}
            </option>
          ))}
        </select>
      </label>
      <ColumnTest key={at} id={id} table={table} column={at} send={send} />
      {filter.length === 0 ? null : (
        <>
          <p className="ao-quiet" role="status">
            {filterSaid(table)}
          </p>
          <Press
            says={phrase('Show all rows')}
            look="plain"
            onPress={() => send([{ edit: 'filterBoardTable', id }], 'Show all rows')}
          />
        </>
      )}
    </BarMenu>
  )
}
function ColumnTest({ id, table, column, send }: Input & { readonly column: string }): ReactNode {
  const now = table.filter?.find((one) => one.column === column),
    [test, setTest] = useState<Test>(now?.test ?? 'contains')
  return (
    <form
      className="ao-filter-test"
      onSubmit={(event) => {
        event.preventDefault()
        const value = String(new FormData(event.currentTarget).get('value') ?? '')
        send(
          [{ edit: 'filterBoardTable', id, column, test, ...(test === 'empty' ? {} : { value }) }],
          'Show only some rows',
        )
      }}
    >
      <select
        className="ao-input"
        aria-label={phrase('Test')}
        value={test}
        onChange={(event) => {
          if (isTest(event.currentTarget.value)) setTest(event.currentTarget.value)
        }}
      >
        {Object.entries(tests).map(([one, says]) => (
          <option key={one} value={one}>
            {says}
          </option>
        ))}
      </select>
      {test === 'empty' ? null : (
        <input
          key={String(now?.value ?? '')}
          className="ao-input"
          name="value"
          aria-label={phrase('Compare with')}
          placeholder={test === 'larger' || test === 'smaller' ? phrase('A number') : phrase('Some text')}
          inputMode={test === 'larger' || test === 'smaller' ? 'decimal' : undefined}
          required
          maxLength={2000}
          autoComplete="off"
          defaultValue={String(now?.value ?? '')}
        />
      )}
      <div className="ao-look-row">
        <button type="submit" className="ao-press" data-look="main">
          {phrase('Show these rows')}
        </button>
        {now === undefined ? null : (
          <Press
            says={phrase('Remove')}
            whole={phrase('Remove the test of this column')}
            onPress={() => send([{ edit: 'filterBoardTable', id, column, test: null }], 'Show more rows')}
          />
        )}
      </div>
    </form>
  )
}
