import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { crew, mcp } from './crew.ts'
import { createWhiteboard } from './index.ts'

/** Two tools as a product could give its panel. Whiteboard has none of its own yet. */
vi.mock('./actions.ts', async (original) => {
  const { action } = await import('./action.ts'),
    real = await original<typeof import('./actions.ts')>()
  const about = { onlyPanel: true, unseen: true, method: 'POST', kit: {} } as const,
    shape = { word: z.string().optional() }
  return {
    ...real,
    actions: [
      ...real.actions,
      action({ ...about, name: 'look_for_news', says: 'News', reads: true, path: '/news' }, shape, () => ({})),
      action({ ...about, name: 'keep_place', says: 'Place', reads: false, path: '/place' }, shape, () => ({})),
    ],
  }
})

test('Agent Access hears nothing of a panel that looks for news, and hears of what it changes', async () => {
  const origin = 'http://localhost:3000',
    { people, join } = crew(origin),
    server = createWhiteboard({ database: ':memory:', origin, people })
  const heard = vi.spyOn(people, 'record'),
    { ask, call } = mcp(server.app, people.allow(join('ann').id))
  const { tools } = (await ask('tools/list')) as { tools: { name: string; _meta?: { ui?: object } }[] }
  expect(tools.find(({ name }) => name === 'look_for_news')?._meta?.ui).toEqual({ visibility: ['app'] })

  expect((await call('look_for_news')).isError).not.toBe(true)
  await call('look_for_news', { wrong: 1 })
  expect(heard).not.toHaveBeenCalled()
  await call('keep_place')
  await call('list_boards')
  expect(heard.mock.calls.map(([, { action, outcome }]) => [action, outcome])).toEqual([
    ['keep_place', 'ok'],
    ['list_boards', 'ok'],
  ])
  await server.close()
})
