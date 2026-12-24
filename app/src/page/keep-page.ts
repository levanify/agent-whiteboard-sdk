/** Keeps the files of this page in the browser, so that it opens without a connection. Not while it is developed. */
export function keepPage(): void {
  const release = document.querySelector<HTMLMetaElement>('meta[name="release"]')?.content
  // A browser has no service worker at an address that is neither https nor on this machine.
  if (release === undefined || !('serviceWorker' in navigator)) return
  void navigator.locks.request(release, { mode: 'shared' }, () => new Promise(() => undefined))
  // The first fonts come before the service worker is there to keep them.
  const keep = async (font: string): Promise<void> => {
    const cache = await caches.open(release)
    if ((await cache.match(font)) === undefined) await cache.add(font)
  }
  const watch = new PerformanceObserver((seen) => {
    for (const { name } of seen.getEntries())
      if (new URL(name).pathname.startsWith('/fonts/')) keep(name).catch(() => undefined)
  })
  // Without a service worker nobody would read the fonts, or clear them away.
  navigator.serviceWorker.register('/sw.js').then(
    () => watch.observe({ type: 'resource', buffered: true }),
    () => undefined,
  )
}
