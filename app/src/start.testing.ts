import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'

const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
})
/** A folder for the database, which goes when the test ends. */
export function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'whiteboard-'))
  ends.push(() => rmSync(path, { recursive: true, force: true }))
  return path
}
async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  server.close()
  await once(server, 'close')
  if (address === null || typeof address === 'string') throw new Error('No port')
  return address.port
}
/** `pnpm start`, as whoever runs a server does it: a process with settings, a port and a database file. */
export async function start(settings: Readonly<Record<string, string>>, ...flags: readonly string[]) {
  const port = await freePort(),
    origin = `http://127.0.0.1:${port}`,
    { PATH = '' } = process.env
  const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts'), ...flags], {
    env: { PATH, PORT: String(port), ORIGIN: origin, ...settings },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  ends.push(() => child.kill('SIGKILL'))
  let said = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (part) => {
      said += part
    })
  const hasEnded = once(child, 'exit')
  while (!said.includes(origin)) {
    const next = await Promise.race([once(child.stdout, 'data'), hasEnded.then(() => undefined)])
    if (next === undefined) throw new Error(`It did not start: ${said}`)
  }
  const stop = async (): Promise<unknown> => {
    child.kill('SIGTERM')
    return (await hasEnded)[0]
  }
  return { origin, stop, said: () => said }
}
