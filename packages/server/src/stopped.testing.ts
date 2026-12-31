import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Bucket, Database } from '@agent-kit/database'
import { LiveEvent, mustBe } from '@agent-whiteboard/engine'

/** For tests that stop a program in the middle: at a chosen moment of a transaction, or while its storage is slow. */
export class Stopped extends Error {}
/** Before the transaction, before its nth write, when all is written, or when it is saved and nobody knows yet. */
export type Moment = 'before' | number | 'commit' | 'answer'

/** A database that is gone once, at the moment that was asked for. */
export function stoppable(db: Database) {
  let moment: Moment | undefined
  const reached = (here: Moment): void => {
    if (moment !== here) return
    moment = undefined
    throw new Stopped(`It stopped: ${here}`)
  }
  const transaction: Database['transaction'] = async (work, options) => {
    reached('before')
    const done = await db.transaction(async (sql) => {
      let writes = 0
      const run: typeof sql.run = async (text, values) => {
        reached(writes++)
        return sql.run(text, values)
      }
      const made = await work({ ...sql, run })
      reached('commit')
      return made
    }, options)
    reached('answer')
    return done
  }
  return {
    db: { ...db, transaction },
    stopAt: (next: Moment) => {
      moment = next
    },
    /** Whether that moment came. It takes the order back, so that nothing stops later. */
    hasStopped: (): boolean => {
      const came = moment === undefined
      moment = undefined
      return came
    },
  }
}

/** Runs `check` for every moment at which `work` can stop. It says whether the moment came. */
export async function atEachMoment(check: (moment: Moment) => Promise<boolean>): Promise<number> {
  for (const moment of ['before', 'commit', 'answer'] as const)
    if (!(await check(moment))) throw new Error(`It never came to: ${moment}`)
  let writes = 0
  while (await check(writes)) writes++
  return writes
}

/** Something that waits until it is let go. */
export function gate() {
  const { promise, resolve } = Promise.withResolvers<void>()
  return { wait: promise, open: () => resolve() }
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const part of request) parts.push(part as Buffer)
  return Buffer.concat(parts)
}
/** Storage that speaks as much of S3 as a server asks of it. */
export async function startBucket() {
  const objects = new Map<string, Buffer>()
  const bucket = {
    objects,
    /** Runs when an upload has arrived, before it is answered. */
    onUpload: async (): Promise<void> => undefined,
    asked: 0,
  }
  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const name = request.url?.split('/').at(-1)?.split('?')[0] ?? '',
      bytes = await bodyOf(request)
    if (request.method === 'PUT') {
      bucket.asked++
      objects.set(name, bytes)
      await bucket.onUpload()
      response.writeHead(200).end()
    } else if (request.method === 'DELETE') response.writeHead(objects.delete(name) ? 204 : 404).end()
    else {
      const found = objects.get(name)
      response.writeHead(found === undefined ? 404 : 200).end(found)
    }
  }
  const server = createServer((request, response) => {
    answer(request, response).catch(() => response.destroy())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('No port')
  const endpoint = `http://127.0.0.1:${address.port}`,
    keys = { accessKeyId: 'id', secretAccessKey: 'secret' },
    settings: Bucket = { url: `${endpoint}/boards`, region: 'auto', ...keys }
  return Object.assign(bucket, {
    settings,
    /** The same for a program that reads its settings from its surroundings. */
    env: {
      ...{ S3_BUCKET: 'boards', S3_ENDPOINT: endpoint },
      ...{ AWS_ACCESS_KEY_ID: keys.accessKeyId, AWS_SECRET_ACCESS_KEY: keys.secretAccessKey },
    },
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  })
}

export interface Heard {
  /** What a browser says when it connects again. */
  readonly id: string | undefined
  readonly event: LiveEvent
}
/** Reads a live line event by event, as slowly as whoever asks. */
export function listenTo(response: Response) {
  if (response.body === null) throw new Error('No line')
  const reader = response.body.getReader(),
    text = new TextDecoder()
  let rest = ''
  const next = async (): Promise<Heard | undefined> => {
    for (;;) {
      const end = rest.indexOf('\n\n')
      if (end < 0) {
        const part = await reader.read().catch(() => undefined)
        if (part === undefined || part.done) return undefined
        rest += text.decode(part.value, { stream: true })
        continue
      }
      const block = rest.slice(0, end),
        data = /^data: (.*)$/m.exec(block)?.[1]
      rest = rest.slice(end + 2)
      if (data !== undefined) return { id: /^id: (.*)$/m.exec(block)?.[1], event: mustBe(LiveEvent, JSON.parse(data)) }
    }
  }
  return {
    next,
    /** The revisions that it tells of, until it has told of this one. */
    until: async (revision: number): Promise<readonly number[]> => {
      const heard: number[] = []
      while (heard.at(-1) !== revision) {
        const one = await next()
        if (one === undefined) throw new Error(`The line ended after ${heard.at(-1)}`)
        if (one.event.kind !== 'changed') continue
        if (one.id !== String(one.event.change.revision)) throw new Error(`A change has the ID ${one.id}`)
        heard.push(one.event.change.revision)
      }
      return heard
    },
    stop: () => reader.cancel().catch(() => undefined),
  }
}
