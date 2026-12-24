import { type filterSays, hiddenRows } from '@agent-whiteboard/engine'
import { phrase } from './phrase.ts'

type Table = Parameters<typeof filterSays>[0]
type Test = NonNullable<Table['filter']>[number]

function testSaid({ column, test, value }: Test, { columns }: Table): string {
  const said = { column: columns.find(({ id }) => id === column)?.label ?? '', value: String(value ?? '') }
  if (test === 'contains') return phrase('{column} contains {value}', said)
  if (test === 'is') return phrase('{column} is {value}', said)
  if (test === 'larger') return phrase('{column} larger than {value}', said)
  if (test === 'smaller') return phrase('{column} smaller than {value}', said)
  return phrase('{column} is empty', { column: said.column })
}
/** What `filterSays` of the engine says, for a person. The strip on the board itself is the same for everybody. */
export function filterSaid(table: Table): string | undefined {
  if (table.filter === undefined) return undefined
  const all = table.rows.length
  return phrase('{shown} of {all} rows. {tests}', {
    shown: all - hiddenRows(table).size,
    all,
    tests: table.filter
      .map((one) => testSaid(one, table))
      .reduce((before, next) => phrase('{before}, and {next}', { before, next })),
  })
}
/** The name of a cell in the panel, for somebody who does not see where it is. */
export function cellSaid(
  cell: { readonly column: string; readonly row: number },
  isHidden: boolean,
  value: string | undefined,
): string {
  if (isHidden)
    return value === undefined
      ? phrase('{column}, row {row}, hidden by the filter', cell)
      : phrase('{column}, row {row}, hidden by the filter, shows {value}', { ...cell, value })
  return value === undefined
    ? phrase('{column}, row {row}', cell)
    : phrase('{column}, row {row}, shows {value}', { ...cell, value })
}
