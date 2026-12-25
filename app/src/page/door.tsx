import { phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'

/** Signing in happens on another page, which comes back to this board. */
export const signInAt = (): string => `/access/signin?return=${encodeURIComponent(`/${location.hash}`)}`
/** Not left by itself, because whoever has just signed out would be in again at once. */
export const Door = (): ReactNode => (
  <main className="ao aw-door">
    <h1>Agent Whiteboard</h1>
    <p>{phrase('Sign in to your boards.')}</p>
    <a className="ao-press" data-look="main" href={signInAt()}>
      {phrase('Sign in')}
    </a>
  </main>
)
