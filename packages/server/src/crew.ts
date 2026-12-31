import { type Pretender, pretendPeople } from '@agent-access/client/testing'
import { peopleOf } from './index.ts'
import { type Actor, type Agent, agentOf } from './rules/people.ts'

// biome-ignore lint/suspicious/noExplicitAny: each test looks at the part of an answer that it asked for
export type Said = any
export interface Reply {
  readonly status: number
  readonly body: Said
}
export const said = async (reply: Response): Promise<Said> => reply.json()

/** An agent of this person, for tests that call no server. */
export const agentFor = (
  { identity }: Actor,
  name = 'Claude',
  scopes: readonly ('read' | 'write')[] = ['read', 'write'],
): Agent => agentOf({ ...identity, agent: { id: 'con_1', name }, scopes: [...scopes], organization: null }, null)

type App = { request: (path: string, init: RequestInit) => Response | Promise<Response> }
/** MCP as an agent with this key speaks it. */
export function mcp(app: App, key: string, headers: Readonly<Record<string, string>> = {}) {
  const ask = async (method: string, params: object = {}): Promise<Said> => {
    const reply = await app.request('/mcp', {
      method: 'POST',
      headers: {
        ...headers,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    return (await said(reply)).result
  }
  return { ask, call: (name: string, given: object = {}) => ask('tools/call', { name, arguments: given }) }
}

/** For tests: a company whose people have only what is shared with them. */
export function crew(origin: string) {
  const people = pretendPeople(peopleOf(origin)),
    home = people.organization('Studio')
  /** Shares as the dialog does. `by` is the cookie of an owner. */
  const share = async (app: App, by: string, board: string, who: Pretender, role: string | null): Promise<number> => {
    const { status } = await app.request(`/api/boards/${board}/sharing`, {
      method: role === null ? 'DELETE' : 'POST',
      headers: { Cookie: by, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ principal: who.in(home), ...(role === null ? {} : { role }) }),
    })
    return status
  }
  return { people, home, share, join: (name: string) => people.person(name, home) }
}
