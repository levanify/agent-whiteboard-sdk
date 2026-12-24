import {
  atLeast,
  type BoardReader,
  type boards,
  type FileHost,
  type FileView,
  isRefusal,
  type Member,
  mentionsIn,
  type Refusal,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react'
import type { Herald } from '../controls/herald.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { dated, perLanguage, phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import { isNewPart, newIn } from './comment-news.ts'
import { CommentReactions } from './comment-reactions.tsx'
import { isDone } from './news.ts'
import { movedTo } from './world.tsx'

export type Pin = Exclude<ReturnType<typeof boards.discussions>, Refusal>[number]
export type Comment = Pin['comment']
type Part = Comment | Comment['replies'][number]
const filters = perLanguage(
  () =>
    [
      ['open', phrase('Open@comments')],
      ['new', phrase('New')],
      ['resolved', phrase('Resolved')],
      ['mine', phrase('Mine')],
    ] as const,
)
type Filter = (typeof filters)[number][0]
const names = (part: Part, me: string | undefined): boolean => part.mentions?.some(({ id }) => id === me) === true
/** Mine is what I wrote, answered or am mentioned in, open or not. */
const isMine = (comment: Comment, me: string | undefined): boolean =>
  [comment, ...comment.replies].some((part) => part.by === me || names(part, me))

const nothingIn: Readonly<Record<Filter, string>> = perLanguage(() => ({
  open: phrase('No open comments'),
  new: phrase('Nothing new'),
  resolved: phrase('Nothing resolved yet'),
  mine: phrase('You are in no comments'),
}))

/** Where the next comment goes, and what that place is called. */
export interface CommentPlace {
  readonly at: string
  readonly says: string
}
interface Panel {
  readonly pins: readonly Pin[]
  readonly host: FileHost<BoardReader>
  readonly view: FileView<BoardReader>
  readonly place: CommentPlace
  /** The comment is on the board, so the next one goes elsewhere. */
  readonly written: () => void
  /** What to call the place of a comment. */
  readonly nameOf: (pin: Pin) => string
  readonly visit: (pin: Pin) => void
  readonly issue: (message: string | undefined) => void
  readonly say: Herald['say']
}
export function CommentsPanel({ host, view, pins, place, written, nameOf, visit, issue, say }: Panel): ReactNode {
  const [filter, setFilter] = useState<Filter>('open'),
    [rewording, reword] = useState<string>()
  const may = atLeast(view.role, 'commenter')
  const send = (edit: Parameters<typeof host.edit>[0][number], says: string): boolean => {
    const failure = host.edit([edit], says)
    issue(failure && reasonOf(failure.refusal))
    if (failure === undefined) say(isDone(says), 'done')
    return failure === undefined
  }
  const mine = (by: string) => may && (by === view.me?.id || view.role === 'owner')
  const me = view.me?.id,
    members = view.members ?? [],
    reader = { me, seen: host.markSeen === undefined ? undefined : view.seen }
  const isNew = ({ comment }: Pin) => newIn([comment], reader).length > 0
  const kept: Readonly<Record<Filter, readonly Pin[]>> = {
    open: pins.filter(({ comment }) => comment.open),
    new: pins.filter(isNew),
    resolved: pins.filter(({ comment }) => !comment.open),
    mine: pins.filter(({ comment }) => isMine(comment, me)),
  }
  const listed = kept[filter],
    news = newIn(
      pins.map(({ comment }) => comment),
      reader,
    )
  return (
    <section className="ao-panel-part" aria-label={phrase('Comments')}>
      {may ? (
        <Words
          key={place.at.startsWith('board/') ? 'board' : place.at}
          says={phrase('Comment on {says}', { says: place.says })}
          button={phrase('Comment@send')}
          members={members}
          send={(text) => {
            const isDone = send({ edit: 'addComment', at: place.at, text }, 'Comment')
            if (isDone) written()
            return isDone
          }}
        />
      ) : null}
      <span className="ao-sides" role="group" aria-label={phrase('Which comments')}>
        {filters
          .filter(([key]) => key !== 'new' || reader.seen !== undefined)
          .map(([key, says]) => (
            <Press
              key={key}
              says={kept[key].length === 0 ? says : `${says} (${kept[key].length})`}
              on={filter === key}
              onPress={() => setFilter(key)}
            />
          ))}
      </span>
      {news.length === 0 && filter !== 'new' ? null : (
        <Press
          says={phrase('Mark all as read')}
          look="plain"
          off={news.length === 0}
          onPress={() => {
            host.markSeen?.(news)
            say(phrase('All comments are marked as read'), 'done')
          }}
        />
      )}
      {listed.map((pin) => {
        const { comment } = pin
        return (
          <article
            key={comment.id}
            aria-label={phrase('Comment by {byName}', { byName: comment.byName })}
            className="ao-thread"
            data-open={comment.open ? 'yes' : 'no'}
          >
            <button type="button" className="ao-link-words" onClick={() => visit(pin)}>
              {pin.spot.on === 'frame' ? nameOf(pin) : nameOf(pin).replace(/^the/, 'The')}
            </button>
            {[comment, ...comment.replies].map((part) => (
              <div key={part.id} className="ao-said-by">
                <b>{part.byName}</b>{' '}
                <time className="ao-quiet" dateTime={part.when}>
                  {dated(part.when, { dateStyle: 'medium', timeStyle: 'short' })}
                </time>
                {isNewPart(part, reader) ? <span className="ao-new">{phrase('New')}</span> : null}
                {mine(part.by) && rewording !== part.id ? (
                  <span className="ao-said-buttons">
                    {part.by === me ? (
                      <Press
                        says={phrase('Edit')}
                        whole={phrase('Edit what {byName} wrote', { byName: part.byName })}
                        onPress={() => reword(part.id)}
                      />
                    ) : null}
                    <IconPress
                      icon="bin"
                      says={phrase('Delete what {byName} wrote', { byName: part.byName })}
                      onPress={() => send({ edit: 'deleteComment', comment: part.id }, 'Delete comment')}
                    />
                  </span>
                ) : null}
                {may && rewording === part.id ? (
                  <Words
                    says={phrase('Edit comment')}
                    button={phrase('Save')}
                    begins={part.text}
                    cancel={() => reword(undefined)}
                    members={members}
                    send={(text) => {
                      const isDone =
                        text === part.text || send({ edit: 'editComment', comment: part.id, text }, 'Edit comment')
                      if (isDone) reword(undefined)
                      return isDone
                    }}
                  />
                ) : (
                  <p>
                    <Said part={part} me={me} />
                  </p>
                )}
                <CommentReactions
                  part={part}
                  me={me}
                  react={
                    may
                      ? (emoji, on) =>
                          send(
                            { edit: 'reactToComment', comment: part.id, emoji, on },
                            on ? `React with ${emoji}` : `Take back ${emoji}`,
                          )
                      : undefined
                  }
                />
              </div>
            ))}
            {may && comment.open ? (
              <Words
                says={phrase('Reply')}
                button={phrase('Reply')}
                members={members}
                send={(text) => send({ edit: 'replyToComment', comment: comment.id, text }, 'Reply')}
              />
            ) : null}
            {may || isNew(pin) ? (
              <span className="ao-sides">
                {may ? (
                  <Press
                    says={comment.open ? phrase('Resolve') : phrase('Open again')}
                    onPress={() =>
                      send(
                        { edit: 'resolveComment', comment: comment.id, open: !comment.open },
                        comment.open ? 'Resolve comment' : 'Open comment again',
                      )
                    }
                  />
                ) : null}
                {isNew(pin) ? (
                  <Press says={phrase('Mark as read')} onPress={() => host.markSeen?.(newIn([comment], reader))} />
                ) : null}
              </span>
            ) : null}
          </article>
        )
      })}
      {listed.length === 0 ? <p className="ao-empty">{nothingIn[filter]}</p> : null}
    </section>
  )
}
/** The words, with those who are mentioned standing out. */
function Said({ part, me }: { readonly part: Part; readonly me: string | undefined }): ReactNode {
  const pieces: ReactNode[] = []
  let done = 0
  for (const { from, to, people } of mentionsIn(part.text, part.mentions ?? [])) {
    pieces.push(
      part.text.slice(done, from),
      <mark key={from} data-me={people.some(({ id }) => id === me) ? 'yes' : undefined}>
        {part.text.slice(from, to)}
      </mark>,
    )
    done = to
  }
  return [...pieces, part.text.slice(done)]
}

const mostOffered = 6
/** The @word that is being written just before the cursor. */
const asking = /(?:^|[^\p{L}\p{N}_])@([^@\n]{0,60})$/u
function Words({
  says,
  button,
  begins,
  cancel,
  members,
  send,
}: {
  readonly says: string
  readonly button: string
  readonly begins?: string
  readonly cancel?: () => void
  readonly members: readonly Member[]
  readonly send: (text: string) => boolean
}): ReactNode {
  const [text, setText] = useState(begins ?? ''),
    [cursor, setCursor] = useState(0),
    [at, setAt] = useState(0),
    [isShut, shut] = useState(false)
  const list = useId()
  const begun = isShut ? undefined : asking.exec(text.slice(0, cursor))?.[1]?.toLowerCase()
  const offered =
    begun === undefined ? [] : members.filter(({ name }) => name.toLowerCase().startsWith(begun)).slice(0, mostOffered)
  const chosen = offered[Math.min(at, offered.length - 1)]
  const mention = ({ name }: Member, field: HTMLTextAreaElement | null) => {
    const start = cursor - (begun?.length ?? 0),
      next = `${text.slice(0, start)}${name} `
    setText(next + text.slice(cursor))
    setCursor(next.length)
    setAt(0)
    field?.focus()
    requestAnimationFrame(() => field?.setSelectionRange(next.length, next.length))
  }
  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
    else if (chosen === undefined && event.key === 'Escape' && cancel !== undefined) cancel()
    else if (chosen === undefined) return
    else if (event.key === 'ArrowDown') setAt((at + 1) % offered.length)
    else if (event.key === 'ArrowUp') setAt((at + offered.length - 1) % offered.length)
    else if (event.key === 'Enter' || event.key === 'Tab') mention(chosen, event.currentTarget)
    else if (event.key === 'Escape') shut(true)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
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
        autoFocus={cancel !== undefined}
        onFocus={cancel === undefined ? undefined : ({ currentTarget }) => currentTarget.select()}
        aria-label={says}
        placeholder={says}
        aria-autocomplete="list"
        aria-controls={offered.length === 0 ? undefined : list}
        aria-activedescendant={chosen === undefined ? undefined : `${list}-${chosen.id}`}
        maxLength={10_000}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value)
          setCursor(event.currentTarget.selectionStart)
          shut(false)
          setAt(0)
        }}
        onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
        onKeyDown={press}
      />
      {offered.length === 0 ? null : (
        <div id={list} className="ao-mention-list" role="listbox" aria-label={phrase('People who can open this board')}>
          {offered.map((member) => (
            <button
              key={member.id}
              id={`${list}-${member.id}`}
              type="button"
              tabIndex={-1}
              role="option"
              aria-selected={member === chosen}
              className="ao-press"
              onClick={(event) => {
                const field = event.currentTarget.form?.querySelector('textarea')
                mention(member, field ?? null)
              }}
            >
              {member.name}
            </button>
          ))}
        </div>
      )}
      {text.trim() === '' ? null : (
        <div className="ao-panel-buttons">
          {cancel === undefined ? null : <Press says={phrase('Cancel')} onPress={cancel} />}
          <button type="submit" className="ao-press" data-look="main">
            {button}
          </button>
        </div>
      )}
    </form>
  )
}

/** How far apart the marks of discussions about the same place are. */
const besides = 26
/** A mark on the canvas for each open discussion. */
export function CommentPins({
  pins,
  nameOf,
  isNew,
  draft,
  viewport,
  open,
}: {
  readonly pins: readonly Pin[]
  /** What to call the place of a comment. */
  readonly nameOf: (pin: Pin) => string
  readonly isNew: (pin: Pin) => boolean
  /** Where the comment goes that is being written, if somebody pointed at the place. */
  readonly draft: { readonly x: number; readonly y: number } | undefined
  readonly viewport: Viewport
  readonly open: (pin: Pin) => void
}): ReactNode {
  const drafted = draft === undefined ? undefined : viewport.project({ space: 'world', x: draft.x, y: draft.y })
  const marks = pins
    .filter(({ comment }) => comment.open)
    .map((pin, index, all) => {
      const { comment, x, y } = pin,
        at = viewport.project({ space: 'world', x, y })
      if (isRefusal(at)) return null
      const before = all.slice(0, index).filter((other) => other.x === x && other.y === y).length
      const count = comment.replies.length,
        where = { byName: comment.byName, frame: nameOf(pin) }
      const written =
        count === 0
          ? phrase('Comment by {byName} on {frame}', where)
          : phrase('Comment by {byName} on {frame}, {count} reply|Comment by {byName} on {frame}, {count} replies', {
              ...where,
              count,
            })
      return (
        <button
          key={comment.id}
          type="button"
          className="ao-board-pin"
          style={{ transform: movedTo({ x: at.x + before * besides, y: at.y }) }}
          data-new={isNew(pin) ? 'yes' : undefined}
          aria-label={isNew(pin) ? phrase('{written}, new', { written }) : written}
          title={`${comment.byName}: ${comment.text.slice(0, 200)}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => open(pin)}
        >
          {1 + comment.replies.length}
        </button>
      )
    })
  return drafted === undefined || isRefusal(drafted) ? (
    marks
  ) : (
    <>
      {marks}
      <span className="ao-board-pin" data-draft="yes" aria-hidden="true" style={{ transform: movedTo(drafted) }}>
        +
      </span>
    </>
  )
}
