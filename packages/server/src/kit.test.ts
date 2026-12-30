import { fileURLToPath } from 'node:url'
import { checkContract } from '@agent-kit/product/check'
import { board as boardType } from '@agent-whiteboard/engine'
import { afterAll, expect, test } from 'vitest'
import { z } from 'zod'
import { actions } from './actions.ts'
import { crew, mcp } from './crew.ts'
import { createWhiteboard } from './index.ts'

const origin = 'http://localhost:4400',
  { people, join } = crew(origin),
  { app, close } = createWhiteboard({ database: ':memory:', origin, people })
afterAll(close)
const agent = mcp(app, people.allow(join('ann').id))

test('what is released stays as Agent Kit and open chats know it', async () => {
  const { tools } = await agent.ask('tools/list'),
    { resources } = await agent.ask('resources/list')
  checkContract(fileURLToPath(new URL('../kit-contract.json', import.meta.url)), { tools, resources })
})

test('what Agent Kit offers sends nobody to a tool that it leaves out', async () => {
  const inputs = boardType.edits.map(({ name }) => agent.call('list_edits', { names: [name] }))
  const texts = [
    ...actions
      .filter(({ kit }) => kit !== undefined)
      .map(({ says, input }) => says + JSON.stringify(z.toJSONSchema(input, { unrepresentable: 'any', io: 'input' }))),
    ...(await Promise.all(inputs)).map((reply) => JSON.stringify(reply)),
  ]
  const missing = actions.filter(
    ({ name, kit }) => kit === undefined && texts.some((text) => new RegExp(`\\b${name}\\b`).test(text)),
  )
  expect(missing.map(({ name }) => name).toSorted()).toEqual([
    // Only a side note of cropping a picture.
    'remove_hidden_part',
  ])
})
