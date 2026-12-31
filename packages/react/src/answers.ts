import { Change, ifReads, loosely, mustBe, roles } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { phrase } from './language/phrase.ts'
import { reasonOf } from './language/refusals.ts'

/** What the server answers when a board opens or changes. */
export const opened = Schema.Struct({
  title: Schema.String,
  role: Schema.Literals(roles),
  revision: Schema.Finite,
  snapshot: Schema.String,
})
export const signedIn = Schema.Struct({
  person: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
})
export const saved = Schema.Struct({ change: Change })
export const refused = Schema.Struct({ refused: Schema.String, message: Schema.String })
export const seenIds = Schema.Struct({ ids: Schema.Array(Schema.String) })
export type Me = NonNullable<(typeof signedIn.Type)['person']>

const mention = loosely({ mentions: Schema.Array(Schema.Struct({ id: Schema.String })) })

export const mentionedIn = ({ recorded }: Change): readonly string[] =>
  recorded.edits.flatMap((edit) => ifReads(mention, edit.recorded)?.mentions.map(({ id }) => id) ?? [])
const changed = loosely({ kind: Schema.Literal('changed') })
export const isChange = (news: unknown): boolean => ifReads(changed, news) !== undefined

/** Why a board could not be read, as the `cause` of the error. */
export const noConnection = 'noConnection',
  notThere = 'notThere'
export async function get<T extends Schema.Codec<unknown, unknown>>(address: string, shape: T): Promise<T['Type']> {
  const response = await fetch(address).catch(() => undefined)
  // What stands before a server that is down answers for it.
  if (response === undefined || (response.status > 501 && response.status < 505))
    throw new Error(phrase('There is no connection to the server, and this browser has no copy of this board'), {
      cause: noConnection,
    })
  const body: unknown = await response.json().catch(() => undefined)
  if (response.ok) return mustBe(shape, body)
  const refusal = ifReads(refused, body),
    message = refusal === undefined ? phrase('The board could not be opened') : reasonOf(refusal)
  throw new Error(message, response.status === 404 || response.status === 403 ? { cause: notThere } : {})
}
