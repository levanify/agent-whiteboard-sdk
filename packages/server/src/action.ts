import type { Outcome } from '@agent-access/client'
import type { KitTool } from '@agent-kit/product'
import { isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Parts } from './http.ts'
import type { Picture } from './looks.ts'
import { type Agent, mayOnlyRead } from './people.ts'

type Result = object | Refusal
/** What an action gives when it gives a picture. MCP and HTTP send it as an image, with a few words about it. */
export class Drawn {
  readonly png: Uint8Array
  readonly about: object
  constructor({ png, about }: Picture, more: object) {
    this.png = png
    this.about = { ...about, ...more }
  }
}
/** One thing an agent can do. The MCP tools, the HTTP API and its description are all made from these. */
export interface Action {
  readonly name: string
  readonly says: string
  readonly reads: boolean
  readonly method: 'GET' | 'POST'
  /** Under /v1. A part such as :board is taken from the input. */
  readonly path: string
  readonly gives?: 'image/png'
  /** Only for programs. Agents have another tool that does the same. */
  readonly isTool?: false
  /** What it takes away cannot be brought back. */
  readonly loses?: true
  /** It is not about what is on the board, so people there do not see the agent come. */
  readonly unseen?: true
  /** Agent Kit offers it too. What it does not say here, `kit.ts` works out. */
  readonly kit?: Omit<KitTool, 'v'>
  /** Chat apps show the panel with what it gives. */
  readonly opensPanel?: true
  /** Only the panel calls it, and chat apps keep it from the model. */
  readonly onlyPanel?: true
  readonly input: z.ZodObject
  /** What MCP and HTTP call with whatever they got. It checks that, and tells Agent Access how the call ended. */
  readonly run: (parts: Parts, agent: Agent, given: unknown) => Promise<Result>
}
const checked = <T extends z.ZodType>(input: T, given: unknown): z.output<T> | Refusal => {
  const read = input.safeParse(given)
  return read.success ? read.data : refuse('invalid', z.prettifyError(read.error))
}
export function action<const Name extends string, Shape extends z.ZodRawShape>(
  about: Omit<Action, 'name' | 'input' | 'run'> & { readonly name: Name },
  shape: Shape,
  run: (parts: Parts, agent: Agent, input: z.output<z.ZodObject<Shape, z.core.$strict>>) => Result | Promise<Result>,
): Action & { readonly name: Name } {
  const input = z.strictObject(shape)
  async function done(parts: Parts, agent: Agent, given: unknown): Promise<Result> {
    if (!about.reads && !agent.mayEdit) return refuse('not_allowed', mayOnlyRead)
    const asked = checked(input, given)
    if (isRefusal(asked)) return asked
    const board = 'board' in asked && typeof asked.board === 'string' ? asked.board : undefined
    if (board !== undefined) await parts.crowd.load(board)
    const result = await run(parts, agent, asked)
    if (about.unseen !== true && board !== undefined && !isRefusal(result))
      parts.rooms.agentAt(board, agent.person.id, agent.shownAs)
    return result
  }
  return {
    ...about,
    input,
    run: async (parts, agent, given) => {
      const began = performance.now()
      let outcome: Outcome = 'failed',
        result: Result | undefined
      try {
        result = await done(parts, agent, given)
        outcome = isRefusal(result) ? 'refused' : 'ok'
        return result
      } finally {
        // A panel that looks for news is not an agent that did something.
        const isNews = about.onlyPanel === true && about.reads
        const { trace } = agent,
          item = boardIn(given) ?? boardIn(result),
          ms = performance.now() - began
        if (!isNews) parts.people.record(agent.identity, { action: about.name, outcome, trace, item, ms })
      }
    },
  }
}
/** Which board it was about. An agent can send anything in its place, and that is not passed on. */
const boardIn = (said: unknown): string | null => {
  const board = typeof said === 'object' && said !== null && 'board' in said ? said.board : undefined
  return typeof board === 'string' && /^a_[0-9a-f]{24}$/.test(board) ? board : null
}

export const board = z.string().describe('The ID of a board, a_...')
export const region = z
  .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
  .describe('A part of the board, in board units')
export const revision = z.int().nonnegative()
export const title = z.string().trim().min(1).max(200)
export const changeId = z
  .string()
  .min(1)
  .max(100)
  .optional()
  .describe(
    'An ID of your own. To try again after a lost reply, send the same request with the same one: it happens once, and you hear what it made. Take a new one for anything else',
  )
export const earlier = revision
  .optional()
  .describe('An earlier revision, from board_history or list_versions. Leave it out for the board as it is')
export const framesAtOnce = 200
export const after = z.int().nonnegative().default(0).describe('How many to skip: "next" of the reply before')
const atOnce = 200
/** A part of a long list, how long it is, and where the next part begins. */
export function page<One>(all: readonly One[], after: number) {
  const next = after + atOnce
  return { shown: all.slice(after, next), more: { count: all.length, ...(next < all.length ? { next } : {}) } }
}
