import {
  type BoardReader,
  type Box,
  type FileHost,
  type FontBook,
  labelMarks,
  reactionPills,
  reactions,
} from '@agent-whiteboard/engine'
import type { PointerEvent, ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import type { WorldFrame } from './frame-properties.tsx'

type Emoji = (typeof reactions)[number]
/** Who looks at the board, and how they react. A commenter may do that too, who can change nothing else. */
export interface Reacting {
  readonly me: string | undefined
  readonly react: ((id: string, emoji: Emoji, on: boolean) => void) | undefined
}
export function reacting(
  host: FileHost<BoardReader>,
  me: string | undefined,
  may: boolean,
  issue: (message: string | undefined) => void,
): Reacting {
  return {
    me,
    react: may
      ? (id, emoji, on) => {
          const says = on ? phrase('React with {emoji}', { emoji }) : phrase('Take back {emoji}', { emoji }),
            failure = host.edit([{ edit: 'reactToFrame', id, emoji, on }], says)
          issue(failure && reasonOf(failure.refusal))
        }
      : undefined,
  }
}
const isMine = (frame: Pick<WorldFrame, 'reactions'>, emoji: string, me: string | undefined): boolean =>
  frame.reactions?.some((one) => one.emoji === emoji && one.by === me) === true

/** The emojis to choose from in the panel. */
export function Reactions({ frame, me, react }: Reacting & { readonly frame: WorldFrame }): ReactNode {
  if (react === undefined) return null
  return (
    <div className="ao-panel-part ao-reactions" role="group" aria-label={phrase('Reactions')}>
      {reactions.map((emoji) => {
        const on = isMine(frame, emoji, me)
        return (
          <button
            key={emoji}
            type="button"
            className="ao-press"
            aria-pressed={on}
            aria-label={on ? phrase('Take back {emoji}', { emoji }) : phrase('React with {emoji}', { emoji })}
            onClick={() => react(frame.id, emoji, !on)}
          >
            {emoji}
          </button>
        )
      })}
    </div>
  )
}

/** The canvas takes every pointer for itself. Taking it back makes the click land here. */
const own = {
  onPointerDown: (event: PointerEvent) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
  },
  onPointerUp: (event: PointerEvent) => event.stopPropagation(),
  onDoubleClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
}
interface Input extends Reacting {
  readonly item: WorldFrame
  readonly fonts: FontBook
}
/** What can be pressed on the drawing of a frame: its reactions, and the links in its label. */
export function OnFrame({ item, fonts, me, react }: Input): ReactNode {
  const place = ({ x: left, y: top, width, height }: Box) => ({ left, top, width, height })
  const links = item.runs?.some(({ link }) => link !== undefined) === true ? labelMarks(item, fonts).links : []
  return (
    <>
      {links.map((part, i) => (
        <a
          draggable={false}
          key={i}
          className="ao-board-part"
          href={part.link}
          target="_blank"
          rel="noopener noreferrer"
          title={phrase('Open {link}', { link: part.link })}
          aria-label={phrase('Open {link}', { link: part.link })}
          style={place(part)}
          {...own}
        />
      ))}
      {reactionPills(item, fonts).map((pill) => {
        const known = reactions.find((emoji) => emoji === pill.emoji),
          on = isMine(item, pill.emoji, me),
          names = pill.by.map(({ byName }) => byName).join(', ')
        return (
          <button
            key={pill.emoji}
            type="button"
            className="ao-board-part ao-board-pill"
            title={names}
            aria-label={phrase('{emoji} from {names}', { emoji: pill.emoji, names })}
            aria-pressed={on}
            disabled={react === undefined || known === undefined}
            style={place(pill)}
            onClick={() => {
              if (known !== undefined) react?.(item.id, known, !on)
            }}
            {...own}
          />
        )
      })}
    </>
  )
}
