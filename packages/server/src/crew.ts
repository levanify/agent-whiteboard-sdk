import { type Pretender, pretendPeople } from '@agent-access/client/testing'
import { peopleOf } from './index.ts'

// biome-ignore lint/suspicious/noExplicitAny: each test looks at the part of an answer that it asked for
export type Said = any
export interface Reply {
  readonly status: number
  readonly body: Said
}
export const said = async (reply: Response): Promise<Said> => reply.json()

/** For tests: a company whose people have only what is shared with them. */
export function crew(origin: string) {
  const people = pretendPeople(peopleOf(origin)),
    home = people.organization('Studio')
  /** Shares as the dialog does. `by` is the cookie of an owner. */
  const share = async (
    app: { request: (path: string, init: RequestInit) => Response | Promise<Response> },
    by: string,
    board: string,
    who: Pretender,
    role: string | null,
  ): Promise<number> => {
    const { status } = await app.request(`/api/boards/${board}/sharing`, {
      method: role === null ? 'DELETE' : 'POST',
      headers: { Cookie: by, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ principal: who.in(home), ...(role === null ? {} : { role }) }),
    })
    return status
  }
  return { people, home, share, join: (name: string) => people.person(name, home) }
}
