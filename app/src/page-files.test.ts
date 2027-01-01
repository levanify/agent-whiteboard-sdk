import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '@agent-kit/product/effect/node'
import { Effect } from 'effect'
import { expect, onTestFinished, test } from 'vitest'
import { pageFiles } from './page-files.ts'

test('a file of the page says how long it is and how old, also to somebody who asks only for that', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'page-'))
  onTestFinished(() => rmSync(folder, { recursive: true }))
  mkdirSync(join(folder, 'assets'))
  const files = { '/index.html': '<p>Zoë</p>', '/assets/a-1.js': 'let a', '/assets/empty.js': '' },
    changed = new Date('2026-12-24T10:00:00Z')
  for (const [address, content] of Object.entries(files)) {
    writeFileSync(join(folder, address), content)
    utimesSync(join(folder, address), changed, changed)
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { port } = yield* serve({ routes: pageFiles(folder) }, { port: 0 })
        yield* Effect.promise(async () => {
          for (const [address, content] of Object.entries({ ...files, '/': files['/index.html'] }))
            for (const method of ['GET', 'HEAD']) {
              const reply = await fetch(`http://127.0.0.1:${port}${address}`, { method })
              expect([reply.status, await reply.text()]).toEqual([200, method === 'GET' ? content : ''])
              expect(Object.fromEntries(reply.headers), `${method} ${address}`).toMatchObject({
                'content-length': String(Buffer.byteLength(content)),
                'last-modified': 'Thu, 24 Dec 2026 10:00:00 GMT',
              })
            }
        })
      }),
    ),
  )
})
