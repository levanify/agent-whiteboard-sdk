import { showPanel, type ToolCall } from '@agent-kit/product/testing'
import { type Browser as Chromium, chromium, type FrameLocator } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { box, shared } from './bench.testing.ts'
import { mcp, type Said } from './crew.ts'
import { panel } from './edge/panel.ts'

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
async function onRealBoard({ edits = true, role = 'editor', args = {}, label: first = 'Start' } = {}) {
  const { app, ann, bob, board } = await shared(role)
  const owner = mcp(app, ann.allow('Claude')),
    agent = mcp(app, bob.allow('Claude', edits)),
    asked: ToolCall[] = []
  await owner.call('edit_board', { board, revision: 0, says: 'Add', edits: [{ ...box, id: 'b_1', label: first }] })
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

/** With a second frame, and what is not saved yet. */
async function withTwo() {
  const here = await onRealBoard(),
    { frame, owner, board } = here
  const change = async (...edits: object[]) => {
    const { revision } = JSON.parse((await owner.call('read_board', { board })).content[0].text)
    expect((await owner.call('edit_board', { board, revision, says: 'Change', edits })).isError).not.toBe(true)
  }
  /** Asks at once for what others changed, and not only after some seconds. */
  const lookNow = () => frame.locator('body').evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await drawn(frame)
  await change({ ...box, id: 'b_2', x: 300, y: 150, label: 'Other' })
  await lookNow()
  const [start, other] = ['Start', 'Other'].map((name) => frame.getByRole('button', { name: `Frame ${name}` }))
  if (start === undefined || other === undefined) throw new Error('Two frames')
  await other.waitFor()
  await drawn(frame)
  return { ...here, change, lookNow, start, other, field: frame.getByLabel('Frame text') }
}

test('keeps the line breaks of a text', async () => {
  const { frame, label } = await onRealBoard({ label: 'Milk\nEggs' }),
    field = frame.getByLabel('Frame text')
  await drawn(frame)
  await frame.getByRole('button', { name: 'Frame Milk' }).click()
  expect(await field.inputValue()).toBe('Milk\nEggs')
  await field.fill('Milk\nEggs\nBread')
  await frame.getByRole('button', { name: 'Save text' }).click()
  await frame.getByText(/^Revision 2/).waitFor()
  expect(await label()).toMatchObject({ label: 'Milk\nEggs\nBread' })
})

test('what somebody typed stays with its frame until they save it or discard it', async () => {
  const { frame, label, start, other, field } = await withTwo(),
    list = frame.getByLabel('Frames', { exact: true }),
    unsaved = (text: string) => frame.getByText(`Not saved: ${text}`)
  await start.click()
  await field.fill('First')
  await other.click()
  await unsaved('First').waitFor()
  expect(await field.inputValue()).toBe('Other')
  await field.fill('Second')
  await list.selectOption('b_1')
  await unsaved('Second').waitFor()
  expect(await field.inputValue()).toBe('First')
  await start.dragTo(frame.locator('#canvas'), { targetPosition: { x: 400, y: 250 } })
  await frame.getByText(/^Revision 3/).waitFor()
  await drawn(frame)
  expect(await field.inputValue()).toBe('First')
  await frame.getByRole('button', { name: 'Undo' }).click()
  await frame.getByText(/^Revision 4/).waitFor()
  await drawn(frame)
  await frame.getByRole('button', { name: 'Refresh' }).click()
  await drawn(frame)
  expect(await field.inputValue()).toBe('First')
  await frame.getByRole('button', { name: 'Save text' }).click()
  await frame.getByText(/^Revision 5/).waitFor()
  await drawn(frame)
  expect(await label()).toMatchObject({ label: 'First' })
  // Only the one that was saved is no longer waiting.
  await unsaved('Second').waitFor()
  await frame.getByRole('button', { name: 'Discard' }).click()
  await other.click()
  expect([await field.inputValue(), await unsaved('').count()]).toEqual(['Other', 0])
})

test('what somebody typed stays when they go to other frames and back', async () => {
  const pages = [
    { next: 200, frames: [{ id: 'b_1', label: 'Start', x: 10, y: 10, width: 200, height: 90 }] },
    { next: null, frames: [{ id: 'b_201', label: 'Late', x: 10, y: 10, width: 200, height: 90 }] },
  ]
  const frame = await show({ board: 'a_1' }, ({ name, arguments: { after } }) =>
    name === 'look_at_board'
      ? say('Refused (too_large): no', { refused: 'request' })
      : say({
          ...{ title: 'Plan', yourRole: 'editor', mayEdit: true, revision: 1, connectors: [] },
          ...pages[after === 200 ? 1 : 0],
        }),
  )
  await frame.getByRole('button', { name: 'Frame Start' }).click()
  await frame.getByLabel('Frame text').fill('Typed')
  await frame.getByRole('button', { name: 'Next' }).click()
  await frame.getByText('Not saved: Typed').waitFor()
  await frame.getByRole('button', { name: 'Previous' }).click()
  await expect.poll(() => frame.getByLabel('Frame text').inputValue()).toBe('Typed')
})

test('follows others while a text is not saved, and does not write over theirs', async () => {
  const { frame, label, start, other, field, change, lookNow } = await withTwo()
  await start.click()
  await field.fill('Mine')
  await other.click()
  await change({ edit: 'renameFrame', id: 'b_1', label: 'Theirs' })
  await lookNow()
  await frame.getByRole('button', { name: 'Frame Theirs' }).click()
  await drawn(frame)
  expect(await field.inputValue()).toBe('Mine')
  const save = frame.getByRole('button', { name: 'Save text' })
  await save.click()
  await frame.locator('#status[data-alert="yes"]').waitFor()
  expect([(await label()).label, await field.inputValue()]).toEqual(['Theirs', 'Mine'])
  // They know now that there is another text, so this time they mean it.
  await save.click()
  await expect.poll(async () => (await label()).label, { timeout: 10_000 }).toBe('Mine')
})

test('the arrow keys move a frame again and again, and others are still followed', async () => {
  const { frame, label, start, change, lookNow } = await withTwo()
  await start.focus()
  for (const [steps, revision] of [
    [1, 3],
    [2, 4],
  ] as const) {
    await start.and(frame.locator(':focus')).press('ArrowRight')
    await frame.getByText(`Revision ${revision}`).waitFor()
    await drawn(frame)
    await start.and(frame.locator(':focus')).waitFor()
    expect((await label()).x).toBe(steps * 10)
  }
  await change({ edit: 'renameFrame', id: 'b_2', label: 'Theirs' })
  await lookNow()
  await frame.getByRole('button', { name: 'Frame Theirs' }).waitFor()
  await start.and(frame.locator(':focus')).waitFor()
})

test('a drag that the browser breaks off leaves the frame where it is', async () => {
  const { start, label } = await withTwo(),
    left = async () => (await start.boundingBox())?.x
  await start.click()
  const before = await left()
  const point = (type: string, clientX: number) =>
    start.dispatchEvent(type, { clientX, clientY: 10, pointerId: 1, bubbles: true, cancelable: true })
  // The browser knows no such pointer, so it cannot be captured.
  await start.evaluate((element) => Object.assign(element, { setPointerCapture: () => undefined }))
  await point('pointerdown', 10)
  await point('pointermove', 110)
  expect(await left()).not.toBe(before)
  await point('pointercancel', 110)
  expect(await left()).toBe(before)
  expect((await label()).x).toBe(0)
})

test('a drag goes on when somebody else changes the board meanwhile', async () => {
  const { frame, start, label, change, lookNow } = await withTwo(),
    { mouse } = start.page()
  const from = await start.boundingBox()
  if (from === null) throw new Error('No frame')
  await mouse.move(from.x + 5, from.y + 5)
  await mouse.down()
  await mouse.move(from.x + 45, from.y + 5)
  await change({ edit: 'renameFrame', id: 'b_2', label: 'Theirs' })
  await lookNow()
  // Long enough for the panel to hear of it and to draw.
  await new Promise((done) => setTimeout(done, 500))
  await mouse.move(from.x + 105, from.y + 5, { steps: 3 })
  await mouse.up()
  await frame.getByRole('button', { name: 'Frame Theirs' }).waitFor()
  await expect.poll(async () => (await label()).x, { timeout: 10_000 }).toBeGreaterThan(90)
})
