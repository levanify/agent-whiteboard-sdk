import {
  atLeast,
  type BoardReader,
  type boards,
  type FileHost,
  type FileView,
  isRefusal,
  type Refusal,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import type { WorldFrame } from './frame-properties.tsx'

export type Pin = Exclude<ReturnType<typeof boards.discussions>, Refusal>[number]
interface Panel {
  readonly comments: readonly Pin['comment'][]
  readonly frames: readonly WorldFrame[]
  readonly host: FileHost<BoardReader>
  readonly view: FileView<BoardReader>
  readonly chosen: { readonly id: string; readonly label: string } | undefined
  readonly select: (id: string) => void
  readonly issue: (message: string | undefined) => void
}
export function CommentsPanel({ host, view, comments, frames, chosen, select, issue }: Panel): ReactNode {
  const [showsAll, showAll] = useState(false)
  const may = atLeast(view.role, 'commenter')
  const send = (edit: Parameters<typeof host.edit>[0][number], says: string): boolean => {
    const failure = host.edit([edit], says)
    issue(failure?.refusal.message)
    return failure === undefined
  }
  const mine = (by: string) => may && (by === view.me?.id || view.role === 'owner')
  const listed = comments.filter((comment) => showsAll || comment.open),
    settled = comments.length - comments.filter((comment) => comment.open).length
  return (
    <section className="ao-panel-part" aria-label="Comments">
      {!may ? null : chosen === undefined ? (
        <p className="ao-quiet">Choose a frame to comment on it.</p>
      ) : (
        <Words
          key={chosen.id}
          says={`Comment on ${chosen.label === '' ? 'this frame' : chosen.label.slice(0, 60)}`}
          button="Comment"
          send={(text) => send({ edit: 'addComment', at: `${chosen.id}/1/0`, text }, 'Comment')}
        />
      )}
      {listed.map((comment) => {
        const frame = comment.at.split('/')[0] ?? ''
        const label = frames.find((one) => one.id === frame)?.label ?? ''
        return (
          <article key={comment.id} className="ao-thread" data-open={comment.open ? 'yes' : 'no'}>
            <button type="button" className="ao-link-words" onClick={() => select(frame)}>
              {label === '' ? 'Show the frame' : label.slice(0, 60)}
            </button>
            {[comment, ...comment.replies].map((part) => (
              <div key={part.id} className="ao-said-by">
                <b>{part.byName}</b>{' '}
                <time className="ao-quiet" dateTime={part.when}>
                  {new Date(part.when).toLocaleString()}
                </time>
                {mine(part.by) ? (
                  <IconPress
                    icon="bin"
                    says="Delete"
                    onPress={() => send({ edit: 'deleteComment', comment: part.id }, 'Delete comment')}
                  />
                ) : null}
                <p>{part.text}</p>
              </div>
            ))}
            {may && comment.open ? (
              <Words
                says="Reply"
                button="Reply"
                send={(text) => send({ edit: 'replyToComment', comment: comment.id, text }, 'Reply')}
              />
            ) : null}
            {may ? (
              <Press
                says={comment.open ? 'Resolve' : 'Open again'}
                onPress={() =>
                  send(
                    { edit: 'resolveComment', comment: comment.id, open: !comment.open },
                    comment.open ? 'Resolve comment' : 'Open comment again',
                  )
                }
              />
            ) : null}
          </article>
        )
      })}
      {listed.length === 0 ? <p className="ao-empty">No open comments</p> : null}
      {settled > 0 ? (
        <Press says={showsAll ? 'Hide resolved' : `Show ${settled} resolved`} onPress={() => showAll(!showsAll)} />
      ) : null}
    </section>
  )
}
function Words({
  says,
  button,
  send,
}: {
  readonly says: string
  readonly button: string
  readonly send: (text: string) => boolean
}): ReactNode {
  const [text, setText] = useState('')
  return (
    <form
      className="ao-writing"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim() !== '' && send(text)) setText('')
      }}
    >
      <textarea
        className="ao-input"
        rows={text === '' ? 1 : 3}
        aria-label={says}
        placeholder={says}
        maxLength={10_000}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      {text.trim() === '' ? null : (
        <div className="ao-panel-buttons">
          <button type="submit" className="ao-press" data-look="main">
            {button}
          </button>
        </div>
      )}
    </form>
  )
}

/** A mark on the canvas for each open discussion. */
export function CommentPins({
  pins,
  viewport,
  open,
}: {
  readonly pins: readonly Pin[]
  readonly viewport: Viewport
  readonly open: (frame: string) => void
}): ReactNode {
  return pins
    .filter(({ comment }) => comment.open)
    .map(({ comment, x, y }) => {
      const id = comment.at.split('/')[0] ?? '',
        at = viewport.project({ space: 'world', x, y })
      if (isRefusal(at)) return null
      return (
        <button
          key={comment.id}
          type="button"
          className="ao-board-pin"
          style={{ left: at.x, top: at.y }}
          aria-label={`Comment by ${comment.byName}`}
          title={`${comment.byName}: ${comment.text.slice(0, 200)}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => open(id)}
        >
          {1 + comment.replies.length}
        </button>
      )
    })
}
