import { Effect, Schema } from 'effect'
import { expect, test, vi } from 'vitest'
import { crew, mcp } from './crew.ts'
import { opened } from './opened.testing.ts'

/** Two tools as a product could give its panel. Whiteboard has none of its own yet. */
vi.mock('./actions/index.ts', async (original) => {
  const { act } = await import('./actions/action.ts'),
    real = await original<typeof import('./actions/index.ts')>()
  const about = { hidden: true, unseen: true, method: 'POST', kit: {} } as const,
    shape = {
      input: { word: Schema.optional(Schema.String) },
      answer: Schema.Struct({}),
      run: () => Effect.succeed({}),
    }
  return {
    ...real,
    actions: [
      ...real.actions,
      act({ ...about, ...shape, name: 'look_for_news', description: 'News', scope: 'read', path: '/news' }),
      act({ ...about, ...shape, name: 'keep_place', description: 'Place', scope: 'write', path: '/place' }),
    ],
  }
})

test('Agent Access hears nothing of a panel that looks for news, and hears of what it changes', async () => {
  const origin = 'http://localhost:3000',
    { people, join } = crew(origin),
    server = await opened({ origin, people })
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
