import { phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'

/** Says what happened, and what of it is missing or looks different. */
export const LeftOut = ({
  says,
  leftOut,
}: {
  readonly says: string
  readonly leftOut: readonly string[]
}): ReactNode => (
  <div className="aw-left-out" role="status">
    {says}
    {leftOut.length === 0 ? null : (
      <>
        {' '}
        {phrase('Some things are missing or look different:')}
        <ul>
          {leftOut.map((one) => (
            <li key={one}>{one}</li>
          ))}
        </ul>
      </>
    )}
  </div>
)
