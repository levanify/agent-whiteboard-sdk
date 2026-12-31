/** What an agent or a program can do. The MCP tools, the HTTP API and its description are all made from these. */
import type { KitTool } from '@agent-kit/product'
import { action, type Reply } from '@agent-kit/product/effect'
import { exactly, jsonSchema, problemsInFull, readAs } from '@agent-whiteboard/engine'
import { Context, Effect, Result, Schema } from 'effect'
import { type Fails, inTheirWords, refusals, refused } from '../data/refusals.ts'
import { type Agent as AgentShape, mayOnlyRead } from '../rules/people.ts'
import { Crowd } from '../services/crowd.ts'
import { Rooms } from '../services/rooms.ts'

/** Who calls. Only the doors for agents and programs give one. */
export class Agent extends Context.Service<Agent, AgentShape>()('whiteboard/Agent') {}

type Fields = Readonly<Record<string, Schema.Codec<unknown, unknown>>>
interface Definition<Name extends string, Shape extends Fields, Answer extends Schema.Constraint, R> {
  readonly name: Name
  /** An agent chooses the tool by this text. */
  readonly description: string
  /** `read` changes nothing. */
  readonly scope: 'read' | 'write'
  readonly method: 'GET' | 'POST'
  /** Under /v1. A part such as :board is taken from the input. */
  readonly path: `/${string}`
  /** Only for programs. Agents have another tool that does the same. */
  readonly tool?: false
  /** What it takes away cannot be brought back. */
  readonly destructive?: true
  /** It is not about what is on the board, so people there do not see the agent come. */
  readonly unseen?: true
  /** Agent Kit offers it too. What it does not say here is worked out. */
  readonly kit?: Omit<KitTool, 'v' | 'scope'>
  /** Chat apps show the panel with what it gives. */
  readonly opensPanel?: true
  /** Only the panel calls it, and chat apps keep it from the model. */
  readonly hidden?: true
  readonly input: Shape
  readonly answer: Answer
  /** Left out: any of them, for a rule of the engine can end in each. */
  readonly errors?: readonly (typeof refusals)[number][]
  readonly run: (
    input: Schema.Struct<Shape>['Type'],
    agent: AgentShape,
  ) => Effect.Effect<Answer['Type'] | Reply<Answer['Type']>, Fails, R>
}

export function act<
  const Name extends string,
  const Shape extends Fields,
  Answer extends Schema.Constraint,
  R = never,
>({ kit, unseen, input: fields, errors = refusals, run, ...about }: Definition<Name, Shape, Answer, R>) {
  const { scope } = about,
    input = exactly(fields)
  /** An agent that may not change anything hears that first, and then what is wrong with what it sent. */
  const work = Effect.fnUntraced(function* (given: unknown) {
    const agent = yield* Agent
    if (scope === 'write' && !agent.mayEdit) return yield* refused('not_allowed', mayOnlyRead)
    const read = readAs(input, given)
    if (Result.isFailure(read)) return yield* refused('invalid', problemsInFull(read.failure))
    const asked = read.success,
      board = 'board' in asked && typeof asked.board === 'string' ? asked.board : undefined
    // Whom a board can name is known elsewhere, and what follows cannot wait for it.
    if (board !== undefined) yield* (yield* Crowd).load(board)
    const answer = yield* run(asked, agent)
    if (unseen !== true && board !== undefined) yield* (yield* Rooms).agentAt(board, agent.person.id, agent.shownAs)
    return answer
  })
  const offered: Omit<KitTool, 'v' | 'scope'> | false = kit !== undefined && {
    actionVersion: 1,
    retry: scope === 'read' ? 'read' : 'reconcile',
    ...kit,
  }
  const made = action({
    ...about,
    kit: offered,
    // The words for what is wrong with it are those of the engine, so `work` reads it.
    input: Schema.Unknown,
    errors,
    // Whoever hangs up while it reads need not wait for the end. A change that has begun is made and told of.
    run: (given: unknown) =>
      (scope === 'read' ? Effect.interruptible : Effect.uninterruptible)(
        work(given).pipe(
          Effect.catchTags({
            AccessRefused: inTheirWords,
            AccessUnreachable: inTheirWords,
            // Only pictures and files are stored, and each has a smaller limit of its own.
            FileTooLarge: (error) => Effect.die(error),
          }),
        ),
      ),
  })
  let schema: Readonly<Record<string, unknown>> | undefined
  return {
    ...about,
    ...{ name: made.name, kit: offered, method: made.method, answer: made.answer, errors, run: made.run },
    input,
    get inputSchema() {
      schema ??= { ...jsonSchema(input, 'input') }
      return schema
    },
  }
}
