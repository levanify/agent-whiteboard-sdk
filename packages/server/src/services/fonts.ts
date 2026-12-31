import { readFile } from 'node:fs/promises'
import { fontFiles, rareFontFiles } from '@agent-whiteboard/engine'
import { Context, Effect, Layer, Schema } from 'effect'
import { fontAt } from '../rules/font-at.ts'

class NotRead extends Schema.TaggedError<NotRead, { readonly brand: unique symbol }>()('NotRead', {
  cause: Schema.Defect(),
}) {}
const known: ReadonlySet<string> = new Set([...fontFiles, ...rareFontFiles].map(({ file }) => file))

/** The letters that boards are written in, as they are in the package. */
export class Fonts extends Context.Service<
  Fonts,
  { readonly read: (file: string) => Effect.Effect<Uint8Array<ArrayBuffer> | undefined> }
>()('whiteboard/Fonts') {
  static readonly layer = Layer.succeed(
    Fonts,
    Fonts.of({
      read: Effect.fnUntraced(function* (file) {
        if (!known.has(file)) return undefined
        return yield* Effect.tryPromise({
          try: () => readFile(fontAt(file)),
          catch: (cause) => new NotRead({ cause }),
          // It came with this program, so nobody can do anything about it but us.
        }).pipe(
          Effect.map((bytes) => new Uint8Array(bytes)),
          Effect.catchTag('NotRead', ({ cause }) => Effect.die(cause)),
        )
      }),
    }),
  )
}
