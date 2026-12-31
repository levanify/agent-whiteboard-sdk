import type { Identity, Principal, Share } from '@agent-access/client'
import { atLeast, type Member, type Role } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

/** What is kept of somebody who writes a private note: under which name, and what let them in. */
export const Writer = Schema.Struct({ name: Schema.String, principals: Schema.Array(Schema.String) })
export type Writer = typeof Writer.Type
export const writerIn = ({ person, principals }: Identity): Writer => ({
  name: person.name,
  principals: [...principals],
})

export interface OneOfThem extends Member {
  readonly role: Role
}
/** All who come in through these shares, each with the best role that they have, by name. */
export function everybody(
  shares: readonly Share[],
  behind: (principal: Principal) => readonly Member[],
  met: readonly { readonly id: string; readonly writer: Writer | null }[],
): readonly OneOfThem[] {
  const all = new Map<string, OneOfThem>()
  const add = ({ id, name }: Member, role: Role) => {
    const before = all.get(id)
    if (before === undefined || !atLeast(before.role, role)) all.set(id, { id, name, role })
  }
  for (const { principal, role } of shares) for (const one of behind(principal)) add(one, role)
  for (const { id, writer } of met)
    if (writer !== null)
      for (const { principal, role } of shares)
        if (writer.principals.includes(principal)) add({ id, name: writer.name }, role)
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
}
