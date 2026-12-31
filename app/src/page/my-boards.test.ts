import { pretendPeople } from '@agent-access/client/testing'
import { peopleOf } from '@agent-whiteboard/server'
import { afterEach, expect, test, vi } from 'vitest'
import { opened } from '../../../packages/server/src/opened.testing.ts'
import { fileOn } from './my-boards.ts'
import { ask, list, made } from './server.ts'

const origin = 'http://localhost:4400'
afterEach(() => vi.unstubAllGlobals())

test('a board made while a folder is open is in that folder', async () => {
  const people = pretendPeople(peopleOf(origin)),
    { cookie } = people.person('Ada', people.organization('Studio')),
    whiteboard = await opened({ origin, people })
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    return whiteboard.app.request(path, {
      ...init,
      headers: { ...init.headers, Cookie: cookie, Origin: origin },
    })
  })
  await fetch('/api/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Clients' }),
  })
  const folder = (await ask('GET', '/api/boards', list)).folders[0]?.id ?? ''
  const boardOn = async (shelf: string) => {
    const { id } = await ask('POST', '/api/boards', made, { title: 'New' })
    await fileOn(shelf, id)
    return (await ask('GET', '/api/boards', list)).boards.find((board) => board.id === id)?.folder
  }
  expect(folder).not.toBe('')
  expect(await boardOn(folder)).toBe(folder)
  expect(await boardOn('all')).toBeNull()
  // Its folder was just removed somewhere else.
  expect(await boardOn('f_gone')).toBeNull()
  await whiteboard.close()
})
