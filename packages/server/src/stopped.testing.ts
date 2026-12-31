import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Bucket } from '@agent-kit/database'
import type { Database, Files } from '@agent-kit/database/effect'
import { LiveEvent, mustBe } from '@agent-whiteboard/engine'
import { Context, Effect } from 'effect'

/** For tests that stop a program in the middle: at a chosen moment of a transaction, or while its storage is slow. */
export class Stopped extends Error {}
/** Before the transaction, before its nth write, when all is written, or when it is saved and nobody knows yet. */
export type Moment = 'before' | number | 'commit' | 'answer'

/** How many writes the transaction has that this work is in. */
const Writes = Context.Reference<{ count: number } | undefined>('test/Writes', { defaultValue: () => undefined })

const IsUpload = Context.Reference<boolean>('test/IsUpload', { defaultValue: () => false })

/** A database that is gone once, at the moment that was asked for. */
export function stoppable() {
  let moment: Moment | undefined
  const reached = (here: Moment): Effect.Effect<void> =>
    Effect.suspend(() => {
      if (moment !== here) return Effect.void
      moment = undefined
      return Effect.die(new Stopped(`It stopped: ${here}`))
    })
  return {
    /** The storage notes what it was given before anybody refers to it. That is not what stops here. */
    files: (files: Files['Service']): Files['Service'] => ({
      ...files,
      upload: (bytes) => Effect.provideService(files.upload(bytes), IsUpload, true),
    }),
    db: (db: Database['Service']): Database['Service'] => ({
      ...db,
      transaction: (work, options) =>
        Effect.gen(function* () {
          if ((yield* IsUpload) || (yield* db.isInside)) return yield* db.transaction(work, options)
          yield* reached('before')
          const inside = Effect.tap(work, () => reached('commit')),
            done = yield* db.transaction(Effect.provideService(inside, Writes, { count: 0 }), options)
          yield* reached('answer')
          return done
        }),
      run: (text, values) =>
        Effect.gen(function* () {
          const writes = yield* Writes
          if (writes !== undefined) yield* reached(writes.count++)
          return yield* db.run(text, values)
        }),
      // Whoever gets no answer does not know that it was saved.
      afterCommit: (work) => db.afterCommit(Effect.suspend(() => (moment === 'answer' ? Effect.void : work))),
    }),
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
