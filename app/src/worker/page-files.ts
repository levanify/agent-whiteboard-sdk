/** Every release has a name that starts with this. */
export const releases = 'page-'
/**
 * What one release of the page is made of. The build writes it, see vite.config.ts. Its files are kept under its name,
 * and a page holds a lock of that name for as long as it is open.
 */
export interface PageFiles {
  readonly release: string
  readonly files: readonly string[]
}
/** As much of a service worker as this needs. */
export interface WorkerScope {
  readonly location: { readonly origin: string }
  readonly caches: CacheStorage
  readonly clients: { readonly claim: () => Promise<void> }
  readonly navigator: { readonly locks: LockManager }
  readonly fetch: (request: Request | string, options?: RequestInit) => Promise<Response>
  readonly skipWaiting: () => Promise<void>
  readonly addEventListener: (kind: 'install' | 'activate' | 'fetch', listener: (event: WorkerEvent) => void) => void
}
interface WorkerEvent {
  readonly request: Request
  readonly waitUntil: (work: Promise<unknown>) => void
  readonly respondWith: (answer: Promise<Response>) => void
}
export const releaseIn = (release: string): string => `<meta name="release" content="${release}">`

/**
 * Lets the page open without a connection. With one, the server always says which release it is, so a new one is there
 * at the next load. Each release has a cache of its own, which is whole or not used at all. Nothing of a board and no
 * answer to a person ever comes in here.
 */
export function keepPageFiles(worker: WorkerScope, { release, files }: PageFiles): void {
  const { caches } = worker
  const dropOthers = async (): Promise<void> => {
    for (const name of await caches.keys())
      if (name.startsWith(releases) && name !== release)
        await worker.navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
          if (lock !== null) await caches.delete(name)
        })
  }
  worker.addEventListener('install', (event) => {
    const install = async (): Promise<void> => {
      const page = await worker.fetch('/', { cache: 'no-store' })
      if (!page.ok || !(await page.clone().text()).includes(releaseIn(release)))
        throw new Error('The server has another release by now')
      const cache = await caches.open(release)
      await cache.addAll([...files])
      await cache.put('/', page)
      await worker.skipWaiting()
    }
    event.waitUntil(install())
  })
  worker.addEventListener('activate', (event) => event.waitUntil(Promise.all([worker.clients.claim(), dropOthers()])))

  const page = async (request: Request): Promise<Response> => {
    const kept = async () => (await caches.open(release)).match('/')
    try {
      const response = await worker.fetch(request)
      // What stands before a server that is down answers for it.
      return response.status > 501 && response.status < 505 ? ((await kept()) ?? response) : response
    } catch (error) {
      const old = await kept()
      if (old === undefined) throw error
      return old
    }
  }
  const font = async (request: Request): Promise<Response> => {
    const cache = await caches.open(release),
      kept = await cache.match(request)
    if (kept !== undefined) return kept
    const response = await worker.fetch(request)
    if (response.ok) await cache.put(request, response.clone()).catch(() => undefined)
    return response
  }
  worker.addEventListener('fetch', (event) => {
    const { request } = event,
      { origin, pathname } = new URL(request.url)
    if (request.method !== 'GET' || origin !== worker.location.origin) return
    if (request.mode === 'navigate' && pathname === '/') {
      event.respondWith(page(request))
      event.waitUntil(dropOthers())
    }
    // The name of such a file changes with what is in it, so it is the right one in whichever release it is found.
    else if (pathname.startsWith('/assets/'))
      event.respondWith(caches.match(request).then((kept) => kept ?? worker.fetch(request)))
    else if (pathname.startsWith('/fonts/')) event.respondWith(font(request))
  })
}
