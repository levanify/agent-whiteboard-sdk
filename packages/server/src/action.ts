import { isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Parts } from './http.ts'
import type { ForKit } from './kit.ts'
import type { Picture } from './looks.ts'
import { type Actor, mayOnlyRead } from './people.ts'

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
  /** Agent Kit offers it too. */
  readonly kit?: ForKit
  readonly input: z.ZodObject
  readonly run: (parts: Parts, actor: Actor, input: unknown) => Result | Promise<Result>
}
export function action<Shape extends z.ZodRawShape>(
  about: Omit<Action, 'input' | 'run'>,
  shape: Shape,
  run: (parts: Parts, actor: Actor, input: z.output<z.ZodObject<Shape, z.core.$strict>>) => Result | Promise<Result>,
): Action {
  const input = z.strictObject(shape)
  return {
    ...about,
    input,
    run: async (parts, actor, given) => {
      if (!about.reads && !actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
      const asked = input.parse(given)
      if ('board' in asked && typeof asked.board === 'string') await parts.crowd.load(asked.board)
      const result = await run(parts, actor, asked)
      if (about.unseen !== true && 'board' in asked && typeof asked.board === 'string' && !isRefusal(result))
        parts.rooms.agentAt(asked.board, actor.person.id, actor.shownAs)
      return result
    },
  }
}

export const board = z.string().describe('The ID of a board, a_...')
export const region = z
  .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
  .describe('A part of the board, in board units')
export const after = z.int().nonnegative().default(0).describe('How many to skip: "next" of the reply before')
const atOnce = 200
/** A part of a long list, how long it is, and where the next part begins. */
export function page<One>(all: readonly One[], after: number) {
  const next = after + atOnce
  return { shown: all.slice(after, next), more: { count: all.length, ...(next < all.length ? { next } : {}) } }
}
