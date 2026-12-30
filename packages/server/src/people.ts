import type { AgentIdentity, Identity } from '@agent-access/client'

export interface Person {
  readonly id: string
  readonly name: string
  readonly email: string
}
/**
 * Who asks: a person in the browser, or an agent that acts for one. The identity says what lets them in, as it was a
 * moment ago. `boards.ts` decides with it.
 */
export type Actor = Visitor | Agent
interface Someone {
  readonly identity: Identity
  readonly person: Person
  /** What others see beside a change. */
  readonly shownAs: string
  readonly mayEdit: boolean
}
interface Visitor extends Someone {
  readonly via: 'web'
}
export interface Agent extends Someone {
  readonly via: 'agent'
  readonly identity: AgentIdentity
  /** Joins what Agent Kit and this server say about one call. */
  readonly trace: string | null
}
export function personOf(identity: Identity): Visitor {
  const { id, name, email } = identity.person
  return { identity, person: { id, name, email }, via: 'web', shownAs: name, mayEdit: true }
}
export function agentOf(identity: AgentIdentity, trace: string | null): Agent {
  const { agent, scopes } = identity,
    { person } = personOf(identity)
  return {
    ...{ identity, person, via: 'agent', trace },
    shownAs: `${agent.name} for ${person.name}`,
    mayEdit: scopes.includes('write'),
  }
}
/** Behind /mcp and /v1, where only agents get. */
export function agentIn(actor: Actor): Agent {
  if (actor.via !== 'agent') throw new Error('Only agents get here')
  return actor
}
export const mayOnlyRead = 'This agent is for reading only. Its person can connect it again and let it change boards'
