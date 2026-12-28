import { expect, test } from 'vitest'
import { z } from 'zod'
import { actions } from './actions.ts'
import type { Parts } from './http.ts'
import type { Actor } from './people.ts'

const offered = actions.filter(({ kit }) => kit !== undefined)

const listEdits = (input: object) => {
  const list = actions.find(({ name }) => name === 'list_edits')
  if (list === undefined) throw new Error('No list_edits')
  return list.run({} as Parts, { mayEdit: true } as Actor, input)
}

test('what Agent Kit offers sends nobody to a tool that it leaves out', async () => {
  const { edits } = z.object({ edits: z.array(z.object({ edit: z.string() })) }).parse(await listEdits({}))
  const texts = [
    ...offered.map(
      ({ says, input }) => says + JSON.stringify(z.toJSONSchema(input, { unrepresentable: 'any', io: 'input' })),
    ),
    ...(await Promise.all(edits.map(async ({ edit }) => JSON.stringify(await listEdits({ names: [edit] }))))),
  ]
  const missing = actions.filter(
    ({ name, kit }) => kit === undefined && texts.some((text) => new RegExp(`\\b${name}\\b`).test(text)),
  )
  expect(missing.map(({ name }) => name).toSorted()).toEqual([
    // Only a side note of cropping a picture.
    'remove_hidden_part',
  ])
})
