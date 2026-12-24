import type { ReactNode } from 'react'
import type { Controls } from './frame-properties.tsx'
import { ScheduleOnBoard } from './schedule-on-board.tsx'
import { type Place, TableOnBoard } from './table-on-board.tsx'

/** What can be changed inside the chosen frame, right where it stands. */
export function OnBoard({ can, ...props }: Place & Controls): ReactNode {
  const { matrix, calendar } = props.frame
  if (matrix !== undefined && matrix.plot === undefined && can('setBoardCell'))
    return <TableOnBoard {...props} table={matrix} />
  if (calendar !== undefined && can('setTask')) return <ScheduleOnBoard {...props} plan={calendar} />
  return null
}
