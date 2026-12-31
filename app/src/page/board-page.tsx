import { atLeast, type FontBook } from '@agent-whiteboard/engine'
import { BoardEditor, IconPress, type LiveBoard, Press, phrase, waitingChanges } from '@agent-whiteboard/react'
import { type KeyboardEvent, type ReactNode, useState, useSyncExternalStore } from 'react'
import { begin, type Message, update } from './board-page-model.ts'
import { ended, lostOf, stateOf } from './board-words.ts'
import { Faces } from './faces.tsx'
import { FilesMenu } from './files-menu.tsx'
import { History } from './history.tsx'
import { ImportDialog } from './import-dialog.tsx'
import { ImportWork } from './import-work.ts'
import { LanguageChoice } from './language.tsx'
import { LastWords } from './last-words.ts'
import { useModel } from './model.ts'
import { useAction, Wrong, when } from './parts.tsx'
import { Resource, useResource } from './resource.ts'
import { ask, nothing } from './server.ts'
import { Sharing } from './sharing.tsx'
import { shelfFor } from './templates.ts'
import { ThemeChoice } from './theme.tsx'

function SignedOut({
  me,
  isSafe,
  signIn,
}: {
  readonly me: string
  readonly isSafe: boolean
  readonly signIn: () => void
}): ReactNode {
  // Whoever signed out themselves, here or in another window, has sent them or thrown them away.
  const [waiting] = useState(() => new Resource(() => waitingChanges(me)))
  const { count } = useResource(waiting).value ?? { count: 0 }
  return (
    <main className="ao aw-door">
      <h1>Agent Whiteboard</h1>
      <p role="alert">{ended.signed_out}</p>
      {count === 0 ? null : (
        <p>
          {isSafe
            ? phrase(
                '{count} change not saved yet. This browser keeps them until you sign in here again.|{count} changes not saved yet. This browser keeps them until you sign in here again.',
                { count },
              )
            : phrase(
                '{count} change not saved yet, and this browser cannot keep them. Sign in on this page before you close it, or they are lost.|{count} changes not saved yet, and this browser cannot keep them. Sign in on this page before you close it, or they are lost.',
                { count },
              )}
        </p>
      )}
      <Press says={phrase('Sign in')} look="main" onPress={signIn} />
    </main>
  )
}
export function BoardPage({
  board,
  fonts,
  isAlone,
  signIn,
}: {
  readonly board: LiveBoard
  readonly fonts: FontBook
  readonly isAlone: boolean
  readonly signIn: () => void
}): ReactNode {
  const view = useSyncExternalStore(board.subscribe, board.view)
  const [{ showsHistory, restored, showsRest, chosen, work }, change] = useModel(begin, update)
  const dispatch = (message: Message) => {
    for (const command of change(message))
      if (command._tag === 'Adopt') board.adopt(command.change)
      else void board.undo(command.change)
  }
  const [last] = useState(() => new LastWords(board))
  const action = useAction()
  const { id, title, role, waiting, connected, asOf, closed, me, revision } = view
  const old = asOf === undefined ? undefined : phrase('This is the board as it was at {asOf}', { asOf: when(asOf) })
  const importing = (at?: { readonly x: number; readonly y: number }) =>
    new ImportWork(board, fonts, () => dispatch({ _tag: 'ImportEnded' }), at)
  /** After Share or History is closed the focus is up here, and undo is still for the board. */
  const undoes = (event: KeyboardEvent<HTMLElement>) => {
    const isForText = event.target instanceof Element && event.target.closest('input, textarea, dialog') !== null
    if (isForText || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
    event.preventDefault()
    void (event.shiftKey ? board.redo() : board.undo())
  }
  // Whoever sits here next does not see the board or what was still to be sent.
  if (closed === 'signed_out') return <SignedOut me={me?.id ?? ''} isSafe={board.isSafe} signIn={signIn} />
  return (
    <div className="ao aw-board">
      <header className="aw-row aw-bar" onKeyDown={undoes}>
        <a className="ao-press" href="#" aria-label={phrase('All boards')}>
          {phrase('All boards')}
        </a>
        <input
          key={title}
          className="aw-name"
          aria-label={phrase('Name of the board')}
          defaultValue={title}
          maxLength={200}
          readOnly={!atLeast(role, 'editor')}
          onBlur={(event) => {
            const next = event.currentTarget.value.trim()
            if (next !== '' && next !== title)
              void action.run(() => ask('PATCH', `/api/boards/${id}`, nothing, { title: next }))
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <span className="ao-said" data-kind={connected && closed === undefined ? undefined : 'warn'}>
          {stateOf(view, board.isSafe)}
        </span>
        {/* Not each time something is saved, which is all the time. */}
        <span className="ao-unseen" role="status">
          {connected
            ? phrase('Connected')
            : phrase('Offline. {old}. What you change is sent when there is a connection again', { old: old ?? '' })}
        </span>
        <span className="ao-spread" />
        <Faces together={board.together} me={me?.id} />
        <button
          type="button"
          className="ao-press aw-more"
          aria-expanded={showsRest}
          aria-label={phrase('More about this board')}
          onClick={() => dispatch({ _tag: 'RestTurned' })}
        >
          {phrase('More')}
        </button>
        {/* Side by side in the bar where there is room, and behind the button on a phone. */}
        <div
          className="aw-rest"
          data-open={showsRest ? 'yes' : undefined}
          role="group"
          aria-label={phrase('About this board')}
          onClick={({ target, currentTarget }) => {
            if (target === currentTarget || (target instanceof Element && target.closest('button') !== null))
              dispatch({ _tag: 'RestClosed' })
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') dispatch({ _tag: 'RestClosed' })
          }}
        >
          <ThemeChoice />
          <LanguageChoice />
          {closed === undefined ? (
            <>
              <FilesMenu
                board={board}
                chosen={chosen}
                startImport={() => dispatch({ _tag: 'ImportBegan', work: importing() })}
              />
              <Press icon="history" says={phrase('History')} onPress={() => dispatch({ _tag: 'HistoryOpened' })} />
              {isAlone ? null : <Sharing board={id} />}
            </>
          ) : null}
        </div>
      </header>
      <Wrong error={action.error ?? (closed === undefined ? undefined : lostOf(view, board.isSafe))} />
      {connected || closed !== undefined ? null : (
        <p className="aw-row aw-notice" aria-hidden="true">
          {waiting === 0
            ? phrase('There is no connection. {old}.', { old: old ?? '' })
            : phrase('There is no connection. {old}, with what you changed here since.', { old: old ?? '' })}
        </p>
      )}
      {/* Always there, as a screen reader follows only what it knew before something came into it. */}
      <div className="aw-notices" role="status" aria-label={phrase('Notices')} aria-atomic="false">
        {view.notices.map((notice) => (
          <p key={notice.id} className="aw-row aw-notice">
            {notice.message}
            <span className="ao-spread" />
            <IconPress icon="close" says={phrase('Dismiss')} onPress={() => board.forget(notice.id)} />
          </p>
        ))}
        {restored === undefined || revision > restored.change.revision ? null : (
          <p className="aw-row aw-news">
            <span className="ao-spread">{restored.says}</span>
            <Press icon="undo" says={phrase('Undo')} onPress={() => dispatch({ _tag: 'RestoreUndone' })} />
            <IconPress icon="close" says={phrase('Dismiss')} onPress={() => dispatch({ _tag: 'RestoreDismissed' })} />
          </p>
        )}
      </div>
      {closed === undefined ? (
        <BoardEditor
          host={board}
          together={board.together}
          fonts={fonts}
          templates={shelfFor(id)}
          onChosen={(ids) => dispatch({ _tag: 'Chose', ids })}
          onFiles={(files, at) => {
            const next = importing(at)
            dispatch({ _tag: 'ImportBegan', work: next })
            void next.open(files)
          }}
          linkTo={(item) => `${location.origin}/#${id}/${item}`}
        />
      ) : last.text === '' ? null : (
        <section className="aw-door" aria-label={phrase('Not saved')}>
          <p>{phrase('This was in the field that you had open, and is not saved. Copy it if you need it.')}</p>
          <textarea
            className="ao-input"
            aria-label={phrase('What you wrote')}
            rows={6}
            readOnly
            defaultValue={last.text}
          />
        </section>
      )}
      {work === undefined || closed !== undefined ? null : <ImportDialog work={work} />}
      {closed === undefined && showsHistory ? (
        <History
          board={id}
          title={title}
          latest={revision}
          me={me?.id ?? ''}
          isEditor={atLeast(role, 'editor')}
          fonts={fonts}
          close={() => dispatch({ _tag: 'HistoryClosed' })}
          restored={(change, says) => dispatch({ _tag: 'Restored', change, says })}
        />
      ) : null}
    </div>
  )
}
