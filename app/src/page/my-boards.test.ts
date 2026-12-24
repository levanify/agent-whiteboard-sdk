import { createWhiteboard } from '@agent-whiteboard/server'
import { afterEach, expect, test, vi } from 'vitest'
import { fileOn } from './my-boards.ts'
import { ask, list, made } from './server.ts'

const origin = 'http://localhost:4400'
afterEach(() => vi.unstubAllGlobals())

test('a board made while a folder is open is in that folder', async () => {
  const whiteboard = createWhiteboard({ database: ':memory:', origin })
  let cookie = ''
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const answer = await whiteboard.app.request(path, {
      ...init,
      headers: { ...init.headers, Cookie: cookie, Origin: origin },
    })
    cookie = answer.headers.get('Set-Cookie')?.split(';')[0] ?? cookie
    return answer
  })
  await fetch('/api/sign-up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: crypto.randomUUID() }),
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
  whiteboard.close()
})
