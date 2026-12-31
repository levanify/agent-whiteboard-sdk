import { atLeast } from '@agent-whiteboard/engine'
import { IconPress, lateInWords, Press, perLanguage, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useSyncExternalStore } from 'react'
import { AgentKeys } from './agent-keys.tsx'
import { BoardCard } from './board-card.tsx'
import { Folders } from './folders.tsx'
import { begin, isLooking, type Message, type Order, shownOf, update } from './home-model.ts'
import { LanguageChoice } from './language.tsx'
import { LateNews } from './late-changes.ts'
import { useModel } from './model.ts'
import { fileOn, myBoards } from './my-boards.ts'
import { OpenBoardFile } from './open-board-file.tsx'
import { Form, useAction, Wrong } from './parts.tsx'
import { Resource, useResource } from './resource.ts'
import { ask, type Boards, found, type Me, made, nothing, type Person } from './server.ts'
import { SignOut } from './sign-out.tsx'
import { ThemeChoice } from './theme.tsx'
import { Trash } from './trash.tsx'

const boards = new Resource<Boards>(myBoards)
const lateChanges = new LateNews(() => void boards.refresh())
let asked = ''
const onBoards = new Resource(async () => {
  const text = asked
  return {
    text,
    hits: text === '' ? [] : (await ask('GET', `/api/search?text=${encodeURIComponent(text)}`, found)).found,
  }
})
let typing: ReturnType<typeof setTimeout> | undefined
/** Titles answer at once. What is on the boards is looked up when the typing pauses. */
function lookFor(text: string): void {
  clearTimeout(typing)
  typing = setTimeout(() => {
    asked = text
    void onBoards.refresh()
  }, 250)
}

const orders = perLanguage(
  () =>
    ({
      updated: phrase('Last changed'),
      created: phrase('Newest'),
      title: phrase('Name'),
    }) satisfies Record<Order, string>,
)
const isOrder = (said: string): said is Order => said in orders

export const openBoard = (id: string): void => {
  location.hash = id
}
export function Home({
  me,
  organizations,
}: {
  readonly me: Person
  readonly organizations: Me['organizations']
}): ReactNode {
  const { value, error } = useResource(boards)
  const search = useResource(onBoards).value
  const late = useSyncExternalStore(lateChanges.subscribe, lateChanges.read)
  const [model, change] = useModel(() => begin(organizations[0]?.id), update)
  const { text, shelf, order, showsKeys, organization, thrown } = model
  const action = useAction()
  const send = (method: string, path: string, body?: unknown) =>
    action.run(async () => {
      await ask(method, path, nothing, body)
      await boards.refresh()
    })
  const dispatch = (message: Message) => {
    for (const command of change(message))
      if (command._tag === 'LookFor') lookFor(command.text)
      else if (command._tag === 'Throw') void send('DELETE', `/api/boards/${command.id}`)
      else void send('POST', `/api/boards/${command.id}/bring-back`)
  }
  const openNew = async (id: string) => {
    await fileOn(shelf, id)
    openBoard(id)
  }
  const looks = isLooking(model),
    isFound = search?.text === text.trim(),
    hits = new Map(isFound ? search.hits.map((hit) => [hit.id, hit.found]) : [])
  const all = value?.boards ?? []
  const shown = shownOf(all, model, hits)
  const none = looks
    ? isFound
      ? phrase('No board has these words')
      : phrase('Looking on the boards')
    : all.length === 0
      ? phrase('Your boards and the ones shared with you appear here.')
      : shelf === 'starred'
        ? phrase('Give a board a star and it appears here')
        : phrase('This folder is empty. Move a board here from its menu')
  const titleOf = (id: string) =>
    phrase('“{title}”', {
      title: all.find((board) => board.id === id)?.title ?? phrase('a board you cannot open now'),
    })
  return (
    <main className="ao aw-home">
      <header className="aw-row">
        <h1>Agent Whiteboard</h1>
        <span className="ao-spread" />
        <LanguageChoice />
        <ThemeChoice />
        <Press icon="robot" says={phrase('Agents')} onPress={() => dispatch({ _tag: 'KeysTurned', shows: true })} />
        <span className="ao-quiet">{me.name}</span>
        <SignOut me={me} titleOf={titleOf} />
      </header>
      {/* Always there, as a screen reader follows only what it knew before something came into it. */}
      <div role="status" aria-label={phrase('Notices')} aria-atomic="false">
        {late.map((one, at) => (
          <div key={at} className="aw-row aw-news">
            <span className="ao-spread">
              {lateInWords(one, titleOf).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </span>
            <IconPress icon="close" says={phrase('Dismiss')} onPress={() => lateChanges.forget(one)} />
          </div>
        ))}
        {thrown === undefined || !value?.deleted.some((board) => board.id === thrown.id) ? null : (
          <p className="aw-row aw-news">
            <span className="ao-spread">{phrase('“{title}” is in the trash', { title: thrown.title })}</span>
            <Press
              says={phrase('Bring back')}
              whole={phrase('Bring back {title}', { title: thrown.title })}
              onPress={() => dispatch({ _tag: 'BroughtBack' })}
            />
            <IconPress icon="close" says={phrase('Dismiss')} onPress={() => dispatch({ _tag: 'ThrownDismissed' })} />
          </p>
        )}
      </div>
      <Form
        onSend={(fields) =>
          void action.run(async () =>
            openNew((await ask('POST', '/api/boards', made, { title: fields.get('title'), organization })).id),
          )
        }
      >
        <span className="aw-row">
          <input
            name="title"
            className="ao-input aw-title"
            required
            maxLength={200}
            aria-label={phrase('Name of the new board')}
            placeholder={phrase('Name of a new board')}
          />
          {organizations.length < 2 ? null : (
            <select
              className="ao-input"
              aria-label={phrase('Organization of the new board')}
              value={organization}
              onChange={(event) => dispatch({ _tag: 'OrganizationPicked', organization: event.currentTarget.value })}
            >
              {organizations.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <button type="submit" className="ao-press" data-look="main" disabled={action.busy}>
            {phrase('Create board')}
          </button>
        </span>
      </Form>
      <OpenBoardFile organization={organization} open={openNew} />
      <div className="aw-row">
        <input
          type="search"
          className="ao-input aw-title"
          aria-label={phrase('Search boards')}
          placeholder={phrase('Search names and what is written on the boards')}
          maxLength={200}
          value={text}
          onChange={(event) => dispatch({ _tag: 'Searched', text: event.currentTarget.value })}
        />
        <select
          className="ao-input"
          aria-label={phrase('Sort by')}
          value={order}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (isOrder(next)) dispatch({ _tag: 'OrderPicked', order: next })
          }}
        >
          {Object.entries(orders).map(([key, says]) => (
            <option key={key} value={key}>
              {says}
            </option>
          ))}
        </select>
      </div>
      {looks || value === undefined ? null : (
        <Folders
          folders={value.folders}
          shelf={shelf}
          choose={(shelf) => dispatch({ _tag: 'ShelfChosen', shelf })}
          change={send}
        />
      )}
      <Wrong error={action.error ?? error} />
      <p className="ao-unseen" role="status">
        {value === undefined
          ? ''
          : looks && !isFound
            ? none
            : phrase('{count} board|{count} boards', { count: shown.length })}
      </p>
      {value === undefined ? null : shown.length > 0 ? (
        <ul className="aw-cards" aria-label={phrase('Boards')}>
          {shown.map((board) => (
            <BoardCard
              key={board.id}
              board={board}
              folders={value.folders}
              found={hits.get(board.id)}
              canRename={atLeast(board.role, 'editor')}
              change={send}
              throwAway={() => dispatch({ _tag: 'ThrownAway', board })}
            />
          ))}
        </ul>
      ) : (
        <p className="ao-empty">{none}</p>
      )}
      {value === undefined || value.deleted.length === 0 ? null : <Trash boards={value.deleted} change={send} />}
      {showsKeys ? <AgentKeys close={() => dispatch({ _tag: 'KeysTurned', shows: false })} /> : null}
    </main>
  )
}
