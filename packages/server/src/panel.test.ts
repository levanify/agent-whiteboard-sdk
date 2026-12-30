import { showPanel, type ToolCall } from '@agent-kit/product/testing'
import { type Browser as Chromium, chromium, type FrameLocator } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { box, shared } from './bench.testing.ts'
import { mcp, type Said } from './crew.ts'
import { panel } from './panel.ts'

/** The panel in a real browser, inside a stand-in for the chat app. */
let chromiumHere: Chromium
beforeAll(async () => {
  const { CHROMIUM } = process.env
  chromiumHere = await chromium.launch(CHROMIUM === undefined ? { channel: 'chrome' } : { executablePath: CHROMIUM })
}, 60_000)
afterAll(() => chromiumHere.close(), 60_000)

type Answer = (call: ToolCall) => unknown
async function show(args: Record<string, unknown>, callTool: Answer): Promise<FrameLocator> {
  const tab = await chromiumHere.newPage()
  const result = await callTool({ name: 'read_board', arguments: args })
  await showPanel(tab, { html: panel.contents.text, args, result, callTool })
  return tab.frameLocator('iframe')
}
const say = (value: unknown, kit: object = {}) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError: typeof value === 'string',
  _meta: { kit },
})

/** A board with one frame, the panel on it for an agent of this person, and all that the panel asked. */
async function onRealBoard({ edits = true, role = 'editor', args = {} } = {}) {
  const { app, ann, bob, board } = await shared(role)
  const owner = mcp(app, ann.allow('Claude')),
    agent = mcp(app, bob.allow('Claude', edits)),
    asked: ToolCall[] = []
  await owner.call('edit_board', { board, revision: 0, says: 'Add', edits: [{ ...box, id: 'b_1', label: 'Start' }] })
  const frame = await show({ board, ...args }, (call) => {
    asked.push(call)
    return agent.call(call.name, call.arguments)
  })
  const label = async (): Promise<Said> =>
    JSON.parse((await owner.call('read_board', { board })).content[0].text).frames[0]
  return { app, ann, bob, board, frame, asked, owner, label }
}

test('a chat finds the panel where read_board says that it is', async () => {
  const { app, bob } = await shared(),
    { ask } = mcp(app, bob.allow('Claude'))
  const { tools } = await ask('tools/list'),
    { resources } = await ask('resources/list'),
    opens = tools.filter((tool: Said) => tool._meta?.ui !== undefined)
  expect(opens.map((tool: Said) => [tool.name, tool._meta.ui.resourceUri])).toEqual([['read_board', resources[0].uri]])
  const { contents } = await ask('resources/read', { uri: resources[0].uri })
  expect(contents).toEqual([
    expect.objectContaining({
      mimeType: 'text/html;profile=mcp-app',
      text: expect.stringContaining('Agent Whiteboard'),
    }),
  ])
})

/** Until then the panel is busy, and takes no key. */
const drawn = (frame: FrameLocator) => frame.locator('img[src^="data:image/png"]').waitFor()

test('changes text and undoes it on the real server, and shows its picture', async () => {
  const { frame, label } = await onRealBoard()
  await frame.getByRole('button', { name: 'Frame Start' }).click()
  await drawn(frame)
  await frame.getByLabel('Frame text').fill('Kick-off')
  await frame.getByRole('button', { name: 'Save text' }).click()
  await frame.getByRole('button', { name: 'Frame Kick-off' }).waitFor()
  expect(await label()).toMatchObject({ label: 'Kick-off' })
  await frame.getByRole('button', { name: 'Undo' }).click()
  await frame.getByRole('button', { name: 'Frame Start' }).waitFor()
  expect(await label()).toMatchObject({ label: 'Start' })
})

test('moves a frame with the keyboard and by dragging it', async () => {
  const { frame, label } = await onRealBoard(),
    start = frame.getByRole('button', { name: 'Frame Start' })
  const { x } = await label(),
    slow = { timeout: 10_000 }
  await drawn(frame)
  await start.press('ArrowRight')
  await expect.poll(async () => (await label()).x, slow).toBe(x + 10)
  await frame.getByText(/^Revision 2/).waitFor()
  await drawn(frame)
  await start.dragTo(frame.locator('#canvas'), { targetPosition: { x: 400, y: 250 } })
  await expect.poll(async () => (await label()).x, slow).toBeGreaterThan(x + 50)
})

test.each([
  ['a viewer', { role: 'viewer' }],
  ['an agent that may only read', { edits: false }],
])('offers no change to %s', async (_, who) => {
  const { frame, label } = await onRealBoard(who),
    start = frame.getByRole('button', { name: 'Frame Start' })
  await start.click()
  await start.press('ArrowRight')
  await frame.getByText(/^Revision 1/).waitFor()
  expect(await frame.getByLabel('Frame text').count()).toBe(0)
  expect(await label()).toMatchObject({ label: 'Start', x: 0 })
})

test('empties when access to the board has ended', async () => {
  const { frame, ann, bob, board } = await onRealBoard()
  await frame.getByRole('button', { name: 'Frame Start' }).waitFor()
  await ann.share(board, bob, null)
  await frame.getByRole('button', { name: 'Refresh' }).click()
  await frame.locator('#status[data-alert="yes"]').waitFor()
  expect(await frame.getByRole('button', { name: 'Frame Start' }).count()).toBe(0)
})

test('the new text of a frame survives a lost reply, and is saved once', async () => {
  const changeIds: unknown[] = []
  let label = 'Start',
    revision = 1
  const frame = await show({ board: 'a_1' }, ({ name, arguments: given }) => {
    if (name === 'look_at_board') return say('Refused (too_large): no', { refused: 'request' })
    if (name === 'read_board')
      return say({
        ...{ title: 'Plan', yourRole: 'editor', mayEdit: true, revision, connectors: [] },
        frames: [{ id: 'b_1', label, x: 10, y: 10, width: 200, height: 90 }],
      })
    expect(name).toBe('edit_board')
    changeIds.push(given['changeId'])
    if (changeIds.length === 1) return say('Product did not confirm the result.', { unconfirmed: true })
    label = 'Kick-off'
    return say({ revision: ++revision, change: 'h_2' })
  })
  // A board without its picture still shows its frames.
  await frame.getByRole('button', { name: 'Frame Start' }).click()
  expect(await frame.getByText(/too_large/).count()).toBe(0)
  await frame.getByLabel('Frame text').fill('Kick-off')
  await frame.getByRole('button', { name: 'Save text' }).click()
  await frame.getByText(/did not confirm/).waitFor()
  expect(await frame.getByLabel('Frame text').inputValue()).toBe('Kick-off')
  await frame.getByRole('button', { name: 'Save text' }).click()
  await frame.getByRole('button', { name: 'Frame Kick-off' }).waitFor()
  expect(changeIds).toEqual([expect.any(String), changeIds[0]])
})
