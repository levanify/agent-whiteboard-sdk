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
import { BoardPage } from './board-page.tsx'
import { Door } from './door.tsx'
import { Home } from './home.tsx'
import { KeptBoards } from './kept-boards.tsx'
import { myBoards } from './my-boards.ts'
import { messageOf, Resource, useResource } from './resource.ts'
import { ask, isAway, type Me, me } from './server.ts'

type Shown =
  | { readonly at: 'door' }
  | { readonly at: 'home'; readonly person: NonNullable<Me['person']>; readonly organizations: Me['organizations'] }
  | { readonly at: 'away'; readonly boards: readonly AboutCopy[] }
  | { readonly at: 'board'; readonly board: LiveBoard; readonly fonts: FontBook; readonly isAlone: boolean }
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
  const { person, organizations, isAlone } = await ask('GET', '/api/me', me).catch(async (error: unknown) => {
    // Without a connection, whoever used this browser last goes on with what it kept for them.
    const kept = isAway(error) ? await boardCopies(keptInBrowser) : [],
      [last] = kept
    if (last === undefined) throw error
    return { person: { ...last.person, kept }, organizations: [], isAlone: false }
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
    return openBoard(wanted, isAlone)
  }
  // At most one person has boards in this browser: the one who is signed in.
  await forgetCopies(keptInBrowser, (copy) => copy.person.id !== person?.id)
  if (person === null) return { at: 'door' }
  if (wanted.id === '') return { at: 'home', person, organizations }
  tidy()
  return openBoard(wanted, isAlone)
}
/** What was deleted or taken from this person goes from the browser as soon as there is a connection. */
const tidy = (): void => void myBoards().catch(() => undefined)
async function openBoard({ id, place }: ReturnType<typeof addressed>, isAlone: boolean): Promise<Shown> {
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
    return { at: 'board', board, fonts: ready, isAlone }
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
      return <Door />
    case 'home':
      return <Home me={value.person} organizations={value.organizations} />
    case 'away':
      return <KeptBoards boards={value.boards} again={again} />
    case 'board':
      return (
        <BoardPage
          key={value.board.view().id}
          board={value.board}
          fonts={value.fonts}
          isAlone={value.isAlone}
          signIn={again}
        />
      )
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
