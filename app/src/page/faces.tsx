import type { Together } from '@agent-whiteboard/react'
import { phrase } from '@agent-whiteboard/react'
import { type ReactNode, useSyncExternalStore } from 'react'

/** Everybody else on the board, once each, and agents at work. Click a face to see what they see. */
export function Faces({ together, me }: { readonly together: Together; readonly me: string | undefined }): ReactNode {
  const { peers, following } = useSyncExternalStore(together.subscribe, together.view)
  const faces = new Map(
    peers.flatMap((peer) =>
      peer.via === 'agent' ? [[peer.connection, peer] as const] : peer.id === me ? [] : [[peer.id, peer] as const],
    ),
  )
  return Array.from(faces, ([key, { connection, name, colour, via }]) => {
    const isFollowed = following !== undefined && (following.connection === connection || following.id === key)
    return (
      <button
        key={key}
        type="button"
        className="aw-face"
        data-via={via}
        aria-pressed={isFollowed}
        aria-label={phrase('Follow {name}', { name })}
        title={isFollowed ? phrase('Following {name}. Click to stop', { name }) : phrase('Follow {name}', { name })}
        style={{ background: colour }}
        onClick={() => (isFollowed ? together.stopFollowing() : together.follow(connection))}
      >
        {name.slice(0, 1).toUpperCase()}
      </button>
    )
  })
}
