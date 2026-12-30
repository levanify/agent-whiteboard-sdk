import { boardFileEnd, isRefusal, saveBoardFile } from '@agent-whiteboard/engine'
import { MemoryBoard } from '@agent-whiteboard/react'
import { type Browser, chromium, type Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { folder, start } from '../src/start.testing.ts'

let browser: Browser
beforeAll(async () => {
  const { CHROMIUM } = process.env
  browser = await chromium.launch(CHROMIUM === undefined ? { channel: 'chrome' } : { executablePath: CHROMIUM })
})
afterAll(() => browser.close())
const patient = { timeout: 15_000 }

/** A server of its own, with its owner signed in. */
async function signedIn() {
  const { origin, said } = await start({ DATABASE: `${folder()}/boards.db` }),
    context = await browser.newContext({ viewport: { width: 1280, height: 800 } }),
    page = await context.newPage(),
    faults: string[] = []
  const listen = (to: Page) => to.on('pageerror', ({ message }) => faults.push(message))
  listen(page)
  await page.goto(origin)
  await page.getByText('Sign in', { exact: true }).click()
  await page.getByLabel('Owner key').fill(/key: (\S+)/.exec(said())?.[1] ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()
  return { origin, context, page, faults, listen }
}

test('a person signs in, writes on a new board, undoes it, and another window sees it at once', async () => {
  const { origin, context, page, faults, listen } = await signedIn()
  await page.getByLabel('Name of the new board').fill('Plan')
  await page.getByRole('button', { name: 'Create board' }).click()
  await page.getByText('Double-click anywhere to start your board.').waitFor()

  const other = await context.newPage()
  listen(other)
  await other.goto(page.url())
  await other.getByText('Double-click anywhere to start your board.').waitFor()

  const labels = async (): Promise<readonly string[]> => {
    const board = new URL(page.url()).hash.slice(1),
      { snapshot } = await (await context.request.get(`${origin}/api/boards/${board}`)).json()
    return JSON.parse(snapshot).frames.map(({ label }: { label: string }) => label)
  }
  await page.mouse.dblclick(400, 620)
  await page.keyboard.type('Launch')
  await page.keyboard.press('Escape')
  await expect.poll(labels, patient).toEqual(['Launch'])
  await other.getByText('Launch').first().waitFor()

  const undo = page.getByRole('button', { name: /^Undo/ })
  while ((await labels()).length > 0) {
    await undo.click()
    await page.getByText('Saved', { exact: true }).waitFor()
  }
  await other.getByText('Double-click anywhere to start your board.').waitFor()
  await page.getByRole('button', { name: /^Redo/ }).click()
  await expect.poll(async () => (await labels()).length, patient).toBe(1)
  expect(faults).toEqual([])
})

test('a board file opens as a new board, and the keys never lose their place when a board comes and goes', async () => {
  const { page, faults } = await signedIn(),
    file = new MemoryBoard()
  file.edit([{ edit: 'addFrame', id: 'b_1', label: 'Kept', x: 0, y: 0, width: 200, height: 100, clip: false }])
  const saved = saveBoardFile(file.view().reader, 'Plan')
  if (isRefusal(saved)) throw new Error(saved.message)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open a board file' }).click()
  await (await chooser).setFiles({
    name: `Plan${boardFileEnd}`,
    mimeType: 'application/json',
    buffer: Buffer.from(saved),
  })
  await page.getByText('Kept').first().waitFor()

  await page.getByText('All boards').first().click()
  await page.getByLabel(/^More for/).click()
  await page.getByRole('button', { name: 'Move to trash' }).click()
  const back = page.getByRole('button', { name: /^Bring back/ }).first()
  await back.focus()
  await page.keyboard.press('Enter')
  await page.getByLabel(/^More for/).waitFor()
  await expect.poll(() => back.count(), patient).toBe(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName), patient).not.toBe('BODY')
  expect(faults).toEqual([])
})
