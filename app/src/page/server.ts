import { byDefault, ifReads, mustBe, roles } from '@agent-whiteboard/engine'
import { phrase, reasonOf } from '@agent-whiteboard/react'
import { Schema } from 'effect'

/** What the server said when it did not do something. */
export class ServerError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
/** Whether the server could not be reached. What stands before one that is down answers for it. */
export const isAway = (error: unknown): boolean =>
  error instanceof ServerError && (error.status === 0 || (error.status > 501 && error.status < 505))
const said = Schema.Struct({ refused: byDefault(Schema.String, ''), message: Schema.String })
/** Why the server did not do something, for the person who asked. */
export function whyNot(answer: unknown): string {
  const refusal = ifReads(said, answer)
  return refusal === undefined ? phrase('Something went wrong') : reasonOf(refusal)
}
export async function ask<T extends Schema.Codec<unknown, unknown>>(
  method: string,
  path: string,
  shape: T,
  body?: unknown,
): Promise<T['Type']> {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new ServerError(0, phrase('There is no connection to the server'))
  })
  const answer: unknown = await response.json().catch(() => undefined)
  if (!response.ok) throw new ServerError(response.status, whyNot(answer))
  return mustBe(shape, answer)
}
export const nothing = Schema.Struct({})
export const role = Schema.Literals(roles)
export const person = Schema.Struct({ id: Schema.String, name: Schema.String, email: Schema.String })
export type Person = typeof person.Type
export const me = Schema.Struct({
  person: Schema.NullOr(person),
  organizations: byDefault(Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })), []),
  /** The server is for one person, so there is nobody to share with. */
  isAlone: byDefault(Schema.Boolean, false),
})
export type Me = typeof me.Type
export const listed = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  created: Schema.String,
  updated: Schema.String,
  revision: Schema.Finite,
  role,
  starred: Schema.Boolean,
  folder: Schema.NullOr(Schema.String),
})
export type Listed = typeof listed.Type
export const folder = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Folder = typeof folder.Type
export const list = Schema.Struct({
  boards: Schema.Array(listed),
  deleted: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, deleted: Schema.String })),
  folders: Schema.Array(folder),
})
export type Boards = typeof list.Type
export const made = Schema.Struct({ id: Schema.String })
export const connecting = Schema.Struct({
  address: Schema.String,
  page: Schema.NullOr(Schema.String),
  key: Schema.NullOr(Schema.String),
})
export const found = Schema.Struct({
  found: Schema.Array(Schema.Struct({ id: Schema.String, found: Schema.optional(Schema.String) })),
})
export const moment = Schema.Struct({
  id: Schema.String,
  revision: Schema.Finite,
  by: Schema.String,
  byName: Schema.String,
  via: Schema.String,
  at: Schema.String,
  says: Schema.String,
  undoes: Schema.Array(Schema.String),
})
export type Moment = typeof moment.Type
export const history = Schema.Struct({ changes: Schema.Array(moment) })
export const versions = Schema.Struct({
  versions: Schema.Array(
    Schema.Struct({ revision: Schema.Finite, name: Schema.String, byName: Schema.String, at: Schema.String }),
  ),
  authors: Schema.Array(
    Schema.Struct({ by: Schema.String, byName: Schema.String, isAgent: Schema.Boolean, changes: Schema.Finite }),
  ),
})
export const snapshot = Schema.Struct({ snapshot: Schema.String })
export const changed = Schema.Struct({ change: Schema.Struct({ id: Schema.String, revision: Schema.Finite }) })
export type Changed = (typeof changed.Type)['change']
