import { pictureSize } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Refused, refused } from '../data/refusals.ts'
import { NewId } from './ids.ts'
import { clock } from './time.ts'

const most = 2 * 1024 * 1024,
  perPerson = 20,
  lasts = 15 * 60_000

/** Pictures that wait for the insertPicture edit that puts them on a board. */
export class UploadShelf extends Context.Service<
  UploadShelf,
  {
    readonly add: (person: string, bytes: Uint8Array) => Effect.Effect<{ readonly upload: string }, Refused>
    readonly get: (person: string, id: string) => Uint8Array | undefined
  }
>()('whiteboard/UploadShelf') {
  static readonly layer = Layer.effect(
    UploadShelf,
    Effect.gen(function* () {
      const newId = yield* NewId,
        time = yield* clock,
        shelf = new Map<string, { readonly person: string; readonly bytes: Uint8Array; readonly until: number }>()
      return UploadShelf.of({
        add: Effect.fnUntraced(function* (person, bytes) {
          if (bytes.length > most) return yield* refused('too_large', 'Choose a picture of at most 2 MB')
          if (pictureSize(bytes) === undefined) return yield* refused('invalid', 'Send a PNG, JPEG, GIF or BMP picture')
          const now = time()
          for (const [id, { until }] of shelf) if (until < now) shelf.delete(id)
          const own = [...shelf].filter(([, kept]) => kept.person === person)
          for (const [id] of own.slice(0, Math.max(0, own.length + 1 - perPerson))) shelf.delete(id)
          const upload = newId('p_')
          shelf.set(upload, { person, bytes, until: now + lasts })
          return { upload }
        }),
        get: (person, id) => {
          const kept = shelf.get(id)
          return kept?.person === person ? kept.bytes : undefined
        },
      })
    }),
  )
}
