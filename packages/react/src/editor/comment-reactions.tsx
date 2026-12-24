import { reactions } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { IconPress } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Comment } from './comments.tsx'

type Emoji = (typeof reactions)[number]
interface Input {
  readonly part: Comment | Comment['replies'][number]
  readonly me: string | undefined
  readonly react: ((emoji: Emoji, on: boolean) => void) | undefined
}
/** What people think of a comment, each emoji once with how many gave it, and the emojis to choose from. */
export function CommentReactions({ part, me, react }: Input): ReactNode {
  const [isOpen, setOpen] = useState(false)
  const given = [...Map.groupBy(part.reactions ?? [], ({ emoji }) => emoji as string)]
  const isMine = (emoji: string) => part.reactions?.some((one) => one.emoji === emoji && one.by === me) === true
  if (given.length === 0 && react === undefined) return null
  return (
    <div
      className="ao-comment-reactions"
      role="group"
      aria-label={phrase('Reactions to what {byName} wrote', { byName: part.byName })}
    >
      {given.map(([emoji, by]) => {
        const known = reactions.find((one) => one === emoji),
          names = by.map(({ byName }) => byName).join(', ')
        return (
          <button
            key={emoji}
            type="button"
            className="ao-press"
            aria-pressed={isMine(emoji)}
            aria-label={phrase('{emoji} from {names}', { emoji, names })}
            title={names}
            disabled={react === undefined || known === undefined}
            onClick={() => {
              if (known !== undefined) react?.(known, !isMine(emoji))
            }}
          >
            {emoji} {by.length}
          </button>
        )
      })}
      {react === undefined ? null : (
        <IconPress
          icon="smile"
          says={phrase('React to what {byName} wrote', { byName: part.byName })}
          on={isOpen}
          onPress={() => setOpen(!isOpen)}
        />
      )}
      {isOpen
        ? reactions
            .filter((emoji) => !given.some(([one]) => one === emoji))
            .map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="ao-press"
                aria-label={phrase('React with {emoji}', { emoji })}
                onClick={() => {
                  react?.(emoji, true)
                  setOpen(false)
                }}
              >
                {emoji}
              </button>
            ))
        : null}
    </div>
  )
}
