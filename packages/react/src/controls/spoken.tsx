import type { ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Herald } from './herald.ts'

interface Input {
  readonly region: Herald['region']
  readonly children?: ReactNode
}
/** Where a screen reader hears what happened. */
export const Spoken = ({ region, children }: Input): ReactNode => (
  <div ref={region} className="ao-unseen" role="status" aria-label={phrase('What happened')} aria-atomic="false">
    {children}
  </div>
)
