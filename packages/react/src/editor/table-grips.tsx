import { columnLetters } from '@agent-whiteboard/engine'
import type { PointerEvent, ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Message, Pull } from './table-model.ts'
import { type Grid, lineOf } from './table-pull.ts'
import { names } from './table-range.ts'

interface Input {
  readonly grid: Grid
  readonly width: number
  readonly height: number
  /** How many rows of names there are. */
  readonly above: number
  /** Where a row in sight stands among all of them. */
  readonly placeOf: (row: number) => number
  readonly isIn: boolean
  readonly chosen:
    | { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number }
    | undefined
  readonly pull: Pull | undefined
  readonly dispatch: (message: Message) => void
  /** Keeps what is being written. */
  readonly keep: () => void
}
/** The edges that change the size of rows and columns, and the grips that move them. */
export function TableGrips(props: Input): ReactNode {
  const { grid, width, height, above, placeOf, isIn, chosen, pull, dispatch, keep } = props,
    { rows, columns, zoom } = grid
  const pulling = (what: Pull['what'], key: string) => {
    const isAcross = what === 'width' || what === 'moveColumn'
    const read = (event: PointerEvent) => (isAcross ? event.clientX : event.clientY)
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        keep()
        dispatch({ _tag: 'PullBegan', pull: { what, id: key, from: read(event), by: 0 } })
      },
      onPointerMove: (event: PointerEvent) => {
        if (pull?.id !== key) return
        event.stopPropagation()
        dispatch({ _tag: 'PullMoved', to: read(event) })
      },
      onPointerUp: (event: PointerEvent) => {
        if (pull?.id !== key) return
        event.stopPropagation()
        dispatch({ _tag: 'PullEnded' })
      },
      onPointerCancel: () => dispatch({ _tag: 'PullLeft' }),
      onLostPointerCapture: () => dispatch({ _tag: 'PullLeft' }),
    }
  }
  const line = pull === undefined ? undefined : lineOf(pull, grid)
  return (
    <>
      {columns.map((span) => (
        <span
          key={`w${span.id}`}
          className="ao-table-edge"
          data-way="x"
          title={phrase('Drag to change the width')}
          style={{ left: (span.start + span.size) * zoom - 3, height }}
          {...pulling('width', span.id)}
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
            chosen !== undefined &&
            span.start >= (columns[chosen.left]?.start ?? 0) &&
            span.start <= (columns[chosen.right]?.start ?? 0)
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
              chosen !== undefined &&
              span.start >= (rows[chosen.top]?.start ?? 0) &&
              span.start <= (rows[chosen.bottom]?.start ?? 0)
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
    </>
  )
}
