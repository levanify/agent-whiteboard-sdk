import { expect, test } from 'vitest'
import { keepPageFiles, type PageFiles, releaseIn, type WorkerScope } from './page-files.ts'

const origin = 'https://boards.example'
/** A server with one release at a time, and a browser that has caches and locks. */
function browser() {
  const kept = new Map<string, Map<string, Response>>(),
    held = new Set<string>(),
    asked: string[] = []
  const state = { files: new Map<string, string>(), answers: 'yes' as 'yes' | 'no' | 'gateway' }
  const pathOf = (of: Request | string) => new URL(typeof of === 'string' ? of : of.url, origin).pathname
  const fetched = async (of: Request | string): Promise<Response> => {
    asked.push(pathOf(of))
    if (state.answers === 'no') throw new TypeError('Failed to fetch')
    if (state.answers === 'gateway') return new Response('Bad gateway', { status: 502 })
    const text = state.files.get(pathOf(of))
    return text === undefined ? new Response('Not found', { status: 404 }) : new Response(text)
  }
  const cache = (files: Map<string, Response>) => ({
    match: async (of: Request | string) => files.get(pathOf(of))?.clone(),
    put: async (of: Request | string, response: Response) => void files.set(pathOf(of), response),
    addAll: async (all: string[]) => {
      const got = await Promise.all(all.map(async (path) => [path, await fetched(path)] as const))
      if (got.some(([, { ok }]) => !ok)) throw new TypeError('Request failed')
      for (const [path, response] of got) files.set(path, response)
    },
  })
  const caches = {
    open: async (name: string) => {
      const files = kept.get(name) ?? new Map<string, Response>()
      kept.set(name, files)
      return cache(files)
    },
    keys: async () => [...kept.keys()],
    delete: async (name: string) => kept.delete(name),
    match: async (of: Request) =>
      [...kept.values()]
        .map((files) => files.get(pathOf(of)))
        .find(Boolean)
        ?.clone(),
  }
  const locks = {
    request: async (name: string, _: object, work: (lock: object | null) => Promise<void>) =>
      work(held.has(name) ? null : {}),
  }
  let current: Map<string, (event: object) => void> | undefined
  const tell = async (listeners: typeof current, kind: string, more: object = {}): Promise<Response | undefined> => {
    const work: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    listeners?.get(kind)?.({
      ...more,
      waitUntil: (one: Promise<unknown>) => void work.push(one),
      respondWith: (one: Promise<Response>) => {
        answer = one
      },
    })
    const response = await answer
    await Promise.all(work)
    return response
  }
  return {
    state,
    asked,
    held,
    names: () => [...kept.keys()],
    /** What the browser does with the service worker of a release. */
    async install(files: PageFiles): Promise<void> {
      const listeners = new Map<string, (event: object) => void>()
      const scope = {
        location: { origin },
        caches,
        clients: { claim: async () => undefined },
        navigator: { locks },
        fetch: fetched,
        skipWaiting: async () => undefined,
        addEventListener: (kind: string, listener: (event: object) => void) => void listeners.set(kind, listener),
      }
      keepPageFiles(scope as unknown as WorkerScope, files)
      await tell(listeners, 'install')
      current = listeners
      await tell(listeners, 'activate')
    },
    async open(path: string, mode = 'no-cors', method = 'GET'): Promise<string | undefined> {
      const request = { url: new URL(path, origin).href, mode, method }
      const response = await tell(current, 'fetch', { request })
      return response === undefined ? undefined : response.text()
    },
  }
}
const files = (release: string): PageFiles => ({ release, files: [`/assets/${release}.js`] })
const served = (release: string) =>
  new Map([
    ['/', `<head>${releaseIn(release)}</head>`],
    [`/assets/${release}.js`, `code of ${release}`],
    ['/fonts/sans.ttf', 'sans'],
  ])

test('the page opens without a connection, and while something else answers for the server', async () => {
  const { state, install, open } = browser()
  state.files = served('page-1')
  await install(files('page-1'))
  await open('/fonts/sans.ttf')
  for (const answers of ['no', 'gateway'] as const) {
    state.answers = answers
    expect(await open('/', 'navigate')).toContain('page-1')
    expect(await open('/assets/page-1.js')).toBe('code of page-1')
    expect(await open('/fonts/sans.ttf')).toBe('sans')
  }
})

test('nothing of a board, no other site and no change goes through it', async () => {
  const { install, open, state } = browser()
  state.files = served('page-1')
  await install(files('page-1'))
  for (const path of ['/api/me', '/api/boards/b_1', '/api/boards/b_1/files/f_1', 'https://other.example/assets/a.js'])
    expect(await open(path)).toBeUndefined()
  expect(await open('/', 'navigate', 'POST')).toBeUndefined()
})

test('a new release is shown at the next load, and replaces all files of the old one', async () => {
  const { state, install, open, names, held } = browser()
  state.files = served('page-1')
  await install(files('page-1'))
  held.add('page-1')
  state.files = served('page-2')
  // The old service worker still runs at the first load.
  expect(await open('/', 'navigate')).toContain('page-2')
  expect(await open('/assets/page-2.js')).toBe('code of page-2')
  await install(files('page-2'))
  // A page of the old release is open. It still finds its own files, which the server has no more.
  expect(await open('/assets/page-1.js')).toBe('code of page-1')
  held.delete('page-1')
  state.answers = 'no'
  expect(await open('/', 'navigate')).toContain('page-2')
  expect(names()).toEqual(['page-2'])
})

test('a release that is not whole is not used', async () => {
  const { state, install, open } = browser()
  state.files = served('page-1')
  await install(files('page-1'))
  // The next release comes out between its service worker and its page.
  state.files = served('page-3')
  await expect(install(files('page-2'))).rejects.toThrow('another release')
  state.files = new Map([['/', releaseIn('page-2')]])
  await expect(install(files('page-2'))).rejects.toThrow()
  state.answers = 'no'
  expect(await open('/', 'navigate')).toContain('page-1')
  expect(await open('/assets/page-1.js')).toBe('code of page-1')
})
