import { readFile } from 'node:fs/promises'
import * as engine from '@agent-whiteboard/engine'
import * as react from '@agent-whiteboard/react'
import * as server from '@agent-whiteboard/server'
import { Schema } from 'effect'
import { expect, test } from 'vitest'
import { crew, mcp } from '../../packages/server/src/crew.ts'
import { opened } from '../../packages/server/src/opened.testing.ts'

const read = async (path: string) =>
  JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8')) as Record<string, object>
const origin = 'http://localhost:3000'

/** A function, a class or a component. What only holds values, such as a schema, is proven by whoever uses it. */
const doesSomething = (one: unknown): boolean =>
  !Schema.isSchema(one) && (typeof one === 'function' || (typeof one === 'object' && one !== null && '$$typeof' in one))
const functionsOf = (name: string, all: object) =>
  Object.entries(all).flatMap(([key, one]) => (doesSomething(one) ? [`${name} ${key}`] : []))

test('catalogue.json lists all that others can use, and nothing else', async () => {
  const { people, join } = crew(origin),
    { app, close } = await opened({ origin, people }),
    agent = mcp(app, people.allow(join('ann').id))
  const { tools } = (await agent.ask('tools/list')) as {
    tools: { name: string; _meta?: { ui?: { resourceUri?: string } } }[]
  }
  await close()
  // What stands before every request has a star in its path.
  const endpoints = app.routes.filter(({ path }) => !path.includes('*')).map(({ method, path }) => `${method} ${path}`)
  const offered = {
    tools: tools.map(({ name }) => name),
    endpoints,
    functions: [
      ...functionsOf('engine', engine),
      ...functionsOf('engine boards', engine.boards).map((name) => name.replace('boards ', 'boards.')),
      ...engine.board.edits.map(({ name }) => `edit ${name}`),
      ...functionsOf('react', react),
      ...functionsOf('server', server),
    ],
    commands: ['pnpm start'],
    panels: tools.filter(({ _meta }) => _meta?.ui?.resourceUri !== undefined).map(({ name }) => name),
  }
  expect((await read('package.json'))['scripts']).toHaveProperty('start')
  const listed = Object.entries(await read('catalogue.json')).map(([kind, entries]) => [
    kind,
    Object.keys(entries).sort(),
  ])
  expect(Object.fromEntries(listed)).toEqual(
    Object.fromEntries(Object.entries(offered).map(([kind, names]) => [kind, [...new Set(names)].sort()])),
  )
})
