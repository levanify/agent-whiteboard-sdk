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

test('a person signs in, writes on a new board, undoes it, and another window sees it at once', async () => {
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
