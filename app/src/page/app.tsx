import type { FontBook } from '@agent-whiteboard/engine'
import {
  type AboutCopy,
  boardCopies,
  forgetCopies,
  keptInBrowser,
  LiveBoard,
  loadBoardFonts,
  phrase,
} from '@agent-whiteboard/react'
import type { ReactNode } from 'react'
import { z } from 'zod'
import { BoardPage } from './board-page.tsx'
import { Home } from './home.tsx'
import { KeptBoards } from './kept-boards.tsx'
import { myBoards } from './my-boards.ts'
import { messageOf, Resource, useResource } from './resource.ts'
import { ask, isAway, type Me, me } from './server.ts'
import { SignIn } from './sign-in.tsx'

type Shown =
  | { readonly at: 'door'; readonly isNew: boolean; readonly invite: string | null }
  | { readonly at: 'home'; readonly person: NonNullable<Me['person']> }
  | { readonly at: 'away'; readonly boards: readonly AboutCopy[] }
  | { readonly at: 'board'; readonly board: LiveBoard; readonly fonts: FontBook }
  | { readonly at: 'nowhere'; readonly why: string }

let open: LiveBoard | undefined
/** Whose boards, news and searches this page has in memory. */
let shownTo: string | undefined
let isHandedOver = false
let fonts: Promise<FontBook> | undefined

/** The board in the address, and what on it to go to. */
function addressed() {
  const [id = '', place = ''] = location.hash.slice(1).split('/')
  return { id, place }
}
/** Works out what to show from who is signed in and the address. */
async function look(): Promise<Shown> {
  const wanted = addressed()
  // A link to something else on the board that is open already.
  const { value: now } = shown.read()
  if (
    now?.at === 'board' &&
    now.board === open &&
    now.board.view().id === wanted.id &&
    now.board.view().closed === undefined
  ) {
    if (wanted.place !== '') now.board.goTo(wanted.place)
    return now
  }
  open?.close()
  open = undefined
  const { person, isNew } = await ask('GET', '/api/me', me).catch(async (error: unknown) => {
    // Without a connection, whoever used this browser last goes on with what it kept for them.
    const kept = isAway(error) ? await boardCopies(keptInBrowser) : [],
      [last] = kept
    if (last === undefined) throw error
    return { person: { ...last.person, kept }, isNew: false }
  })
  if (person !== null) shownTo ??= person.id
  if (person !== null && person.id !== shownTo) {
    // Nothing of one person stays on the page for the next.
    isHandedOver = true
    location.reload()
    return new Promise(() => undefined)
  }
  if (person !== null && 'kept' in person) {
    if (wanted.id === '') return { at: 'away', boards: person.kept }
    return openBoard(wanted)
  }
  // At most one person has boards in this browser: the one who is signed in.
  await forgetCopies(keptInBrowser, (copy) => copy.person.id !== person?.id)
  const invite = new URLSearchParams(location.search).get('invite')
  if (person === null) return { at: 'door', isNew, invite }
  if (invite !== null) {
    history.replaceState(null, '', `/${location.hash}`)
    // Somebody who has just signed up with this invitation has used it already.
    const joined = await ask('POST', '/api/invites/accept', z.object({ board: z.string() }), { invite }).catch(
      () => undefined,
    )
    if (joined !== undefined) history.replaceState(null, '', `/#${joined.board}`)
  }
  // Accepting the invitation may have changed it.
  const place = addressed()
  if (place.id === '') return { at: 'home', person }
  tidy()
  return openBoard(place)
}
/** What was deleted or taken from this person goes from the browser as soon as there is a connection. */
const tidy = (): void => void myBoards().catch(() => undefined)
async function openBoard({ id, place }: ReturnType<typeof addressed>): Promise<Shown> {
  try {
    fonts ??= loadBoardFonts()
    fonts.catch(() => {
      fonts = undefined
    })
    const [board, ready] = await Promise.all([LiveBoard.open(id), fonts])
    open = board
    let wasConnected = board.view().connected
    board.subscribe(() => {
      const { connected, closed } = board.view()
      if (connected && !wasConnected && closed === undefined) tidy()
      wasConnected = connected
    })
    if (place !== '') board.goTo(place)
    return { at: 'board', board, fonts: ready }
  } catch (error) {
    return { at: 'nowhere', why: messageOf(error) }
  }
}
const shown = new Resource<Shown>(look)
addEventListener('hashchange', () => void shown.refresh())
addEventListener('online', () => {
  if (shown.read().value?.at !== 'board') void shown.refresh()
})
addEventListener('beforeunload', (event) => {
  if (keptInBrowser.atRisk() > 0 && !isHandedOver) event.preventDefault()
})
/** Another tab may have signed out, or somebody else in. */
addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || shownTo === undefined) return
  void ask('GET', '/api/me', me).then(
    ({ person }) => {
      const isAtDoor = shown.read().value?.at === 'door'
      if (isAtDoor ? person !== null : person?.id !== shownTo) void shown.refresh()
    },
    () => undefined,
  )
})

export function App(): ReactNode {
  const { value, error } = useResource(shown)
  const again = () => void shown.refresh()
  if (error !== undefined)
    return (
      <main className="ao aw-door">
        <h1>Agent Whiteboard</h1>
        <p role="alert">{error}</p>
        <p>{phrase('Changes that are not saved yet stay in this browser, and are sent when you are back.')}</p>
        <button type="button" className="ao-press" data-look="main" onClick={again}>
          {phrase('Try again')}
        </button>
      </main>
    )
  if (value === undefined) return null
  switch (value.at) {
    case 'door':
      return <SignIn isNew={value.isNew} invite={value.invite} done={again} />
    case 'home':
      return <Home me={value.person} />
    case 'away':
      return <KeptBoards boards={value.boards} again={again} />
    case 'board':
      return <BoardPage key={value.board.view().id} board={value.board} fonts={value.fonts} signIn={again} />
    case 'nowhere':
      return (
        <main className="ao aw-door">
          <h1>Agent Whiteboard</h1>
          <p role="alert">{value.why}</p>
          <a href="#">{phrase('All boards')}</a>
        </main>
      )
  }
}
