import {
  forgetCopies,
  forgetWaitingChanges,
  keptInBrowser,
  lateInWords,
  Press,
  phrase,
  sendLateChanges,
  type WaitingChanges,
  waitingChanges,
} from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { Dialog, useAction, Wrong } from './parts.tsx'
import type { Person } from './server.ts'

/**
 * Signs out at once, unless there are changes that the server does not have. Then the person says what happens to them.
 * Nothing of their boards stays in the browser, as somebody else may use it next.
 */
export function SignOut({
  me,
  titleOf,
}: {
  readonly me: Person
  readonly titleOf: (board: string) => string
}): ReactNode {
  const [waiting, setWaiting] = useState<WaitingChanges>()
  const [news, setNews] = useState<readonly string[]>([])
  const action = useAction()
  const leave = async (): Promise<void> => {
    const { ok } = await fetch('/access/signout', { method: 'POST' }).catch(() => ({ ok: false }))
    if (!ok) throw new Error(phrase('There is no connection to the server'))
    await forgetWaitingChanges(me.id)
    await forgetCopies(keptInBrowser, () => true)
    goToDoor()
  }
  // The page starts anew, so nothing of this person stays in it.
  const goToDoor = () => location.replace('/')
  const look = async (): Promise<void> => {
    const found = await waitingChanges(me.id)
    if (found.count > 0) return setWaiting(found)
    await leave()
  }
  const sendNow = async (): Promise<void> => {
    const late = await sendLateChanges()
    if (late.refused.length === 0) return look()
    setNews(lateInWords(late, titleOf))
    setWaiting(await waitingChanges(me.id))
  }
  const close = () => {
    setWaiting(undefined)
    setNews([])
  }
  const count = waiting?.count ?? 0
  return (
    <>
      <Press says={phrase('Sign out')} onPress={() => void action.run(look)} />
      {waiting === undefined ? <Wrong error={action.error} /> : null}
      {waiting === undefined ? null : (
        <Dialog
          title={count === 0 ? phrase('Everything is sent') : phrase('Some changes are not saved yet')}
          close={close}
        >
          {news.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {count === 0 ? null : (
            <p>
              {phrase(
                '{count} change on {boards} is only in this browser, and nothing of yours stays here after you sign out.|{count} changes on {boards} are only in this browser, and nothing of yours stays here after you sign out.',
                { count, boards: waiting.boards.map(titleOf).join(', ') },
              )}
            </p>
          )}
          <Wrong error={action.error} />
          <div className="aw-row">
            {count === 0 ? (
              <Press says={phrase('Sign out')} look="main" onPress={() => void action.run(leave)} />
            ) : (
              <>
                <Press says={phrase('Send now and sign out')} look="main" onPress={() => void action.run(sendNow)} />
                <Press says={phrase('Throw away and sign out')} look="plain" onPress={() => void action.run(leave)} />
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
