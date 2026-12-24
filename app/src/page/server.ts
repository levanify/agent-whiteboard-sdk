import { roles } from '@agent-whiteboard/engine'
import { phrase, reasonOf } from '@agent-whiteboard/react'
import { z } from 'zod'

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
const said = z.object({ refused: z.string().default(''), message: z.string() })
/** Why the server did not do something, for the person who asked. */
export function whyNot(answer: unknown): string {
  const refusal = said.safeParse(answer).data
  return refusal === undefined ? phrase('Something went wrong') : reasonOf(refusal)
}
export async function ask<T extends z.ZodType>(
  method: string,
  path: string,
  shape: T,
  body?: unknown,
): Promise<z.output<T>> {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new ServerError(0, phrase('There is no connection to the server'))
  })
  const answer: unknown = await response.json().catch(() => undefined)
  if (!response.ok) throw new ServerError(response.status, whyNot(answer))
  return shape.parse(answer)
}
export const nothing = z.object({})
export const role = z.enum(roles)
export const person = z.object({ id: z.string(), name: z.string(), email: z.string() })
export type Person = z.output<typeof person>
export const me = z.object({ person: person.nullable(), isNew: z.boolean() })
export type Me = z.output<typeof me>
export const listed = z.object({
  id: z.string(),
  title: z.string(),
  created: z.string(),
  updated: z.string(),
  revision: z.number(),
  role,
  starred: z.boolean(),
  folder: z.string().nullable(),
})
export type Listed = z.output<typeof listed>
export const folder = z.object({ id: z.string(), name: z.string() })
export type Folder = z.output<typeof folder>
export const list = z.object({
  boards: z.array(listed),
  deleted: z.array(z.object({ id: z.string(), title: z.string(), deleted: z.string() })),
  folders: z.array(folder),
})
export type Boards = z.output<typeof list>
export const made = z.object({ id: z.string() })
export const members = z.object({
  members: z.array(person.extend({ role })),
  /** Those that nobody has used yet. Only an owner is told. */
  invites: z.array(z.object({ email: z.string(), role, expires: z.string() })).default([]),
})
export const invited = z.object({ invite: z.string().optional() })
export const keys = z.object({
  keys: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      edits: z.boolean(),
      created: z.string(),
      used: z.string().nullable(),
    }),
  ),
})
export const found = z.object({ found: z.array(z.object({ id: z.string(), found: z.string().optional() })) })
export const moment = z.object({
  id: z.string(),
  revision: z.number(),
  by: z.string(),
  byName: z.string(),
  via: z.string(),
  at: z.string(),
  says: z.string(),
  undoes: z.array(z.string()),
})
export type Moment = z.output<typeof moment>
export const history = z.object({ changes: z.array(moment) })
export const versions = z.object({
  versions: z.array(z.object({ revision: z.number(), name: z.string(), byName: z.string(), at: z.string() })),
  authors: z.array(z.object({ by: z.string(), byName: z.string(), isAgent: z.boolean(), changes: z.number() })),
})
export const snapshot = z.object({ snapshot: z.string() })
export const changed = z.object({ change: z.object({ id: z.string(), revision: z.number() }) })
export type Changed = z.output<typeof changed>['change']
