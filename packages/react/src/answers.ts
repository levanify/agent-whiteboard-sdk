import { Change, ifReads, loosely, roles } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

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
