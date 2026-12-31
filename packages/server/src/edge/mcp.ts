/** The address for agents. The product answers every message, and says what is wrong with one in the words of its clients. */
import { mcpRoute, type Route } from '@agent-kit/product/effect'
import { named, problemsOf, readAs, type Unread } from '@agent-whiteboard/engine'
import { Effect, Result, Schema } from 'effect'
import { Sent } from './answers.ts'
import { Entrance } from './doors.ts'
import { panel } from './panel.ts'
import { whiteboard } from './programs.ts'

const message = Schema.Struct({
  jsonrpc: Schema.Literal('2.0'),
  id: Schema.Union([Schema.String, Schema.Number]),
  method: Schema.Literals(['tools/call', 'resources/read']),
  params: Schema.optional(Schema.Unknown),
})
const read = Schema.decodeUnknownResult(Schema.fromJsonString(message))
const called = Schema.Struct({
  name: Schema.String,
  arguments: Schema.optional(named(Schema.String, Schema.Unknown)),
})
const resource = Schema.Struct({ uri: Schema.String })
/** What a client reads before it calls. */
const listed = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Struct({ method: Schema.Literals(['initialize', 'tools/list', 'resources/list']) })),
)
const about = Schema.decodeUnknownResult(
  Schema.Struct({
    result: Schema.Struct({
      protocolVersion: Schema.optionalKey(Schema.Json),
      capabilities: Schema.optionalKey(
        Schema.Struct({ resources: Schema.optionalKey(Schema.Json), tools: Schema.optionalKey(Schema.Json) }),
      ),
      serverInfo: Schema.optionalKey(Schema.Json),
      instructions: Schema.optionalKey(Schema.Json),
      tools: Schema.optionalKey(Schema.Json),
      resources: Schema.optionalKey(
        Schema.Array(Schema.Struct({ uri: Schema.String, name: Schema.String, mimeType: Schema.String })),
      ),
    }),
    jsonrpc: Schema.Json,
    id: Schema.Json,
  }),
  { onExcessProperty: 'error' },
)
/** The version whose requests say by themselves what a client can. It has texts of its own. */
const isNewest = (params: unknown) => JSON.stringify(params ?? {}).includes('"io.modelcontextprotocol/protocolVersion"')

interface Wrong {
  readonly message: string
  readonly data?: object
}
const unfit = (what: string, unread: Unread): Wrong => {
  const problems = problemsOf(unread).map(({ path, message }) => ({
    expected: /expected (\w+)/.exec(message)?.[1],
    code: 'invalid_type',
    path: ['params', ...path],
    message,
  }))
  return { message: `${what}: ${JSON.stringify(problems, null, 2)}` }
}
/** What is wrong with the params of a method, in the words that clients know from the releases before. */
const wrongIn = ({ method, params }: typeof message.Type): Wrong | undefined =>
  method === 'tools/call'
    ? Result.match(readAs(called, params), {
        onFailure: (unread) => unfit('Invalid tools/call request', unread),
        onSuccess: ({ name }) =>
          whiteboard.tools.some(({ tool }) => tool.name === name) ? undefined : { message: `Tool ${name} not found` },
      })
    : Result.match(readAs(resource, params), {
        onFailure: (unread) => unfit('Invalid params for resources/read', unread),
        onSuccess: ({ uri }) =>
          uri === panel.resource.uri ? undefined : { message: `Resource not found: ${uri}`, data: { uri } },
      })

/** The parts of an answer in the order in which they were released. */
const inOrder = Effect.fnUntraced(function* (answer: Response) {
  const said = answer.status === 200 ? about(yield* Effect.promise(() => answer.clone().json())) : undefined
  return said !== undefined && Result.isSuccess(said)
    ? Response.json(said.success, { headers: answer.headers })
    : answer
})

const { handler, ...route } = mcpRoute(whiteboard, { path: '/mcp', by: () => Entrance })
export const mcp: Route<Effect.Services<ReturnType<typeof handler>> | Sent> = {
  ...route,
  handler: Effect.fnUntraced(function* (ask) {
    const { text } = yield* Sent,
      asked = read(text),
      wrong = Result.isSuccess(asked) && !isNewest(asked.success.params) ? wrongIn(asked.success) : undefined
    if (wrong === undefined || Result.isFailure(asked)) {
      const answer = yield* handler({ ...ask, text: Effect.succeed(text) })
      return Result.isSuccess(listed(text)) ? yield* inOrder(answer) : answer
    }
    // Without its params it is refused too, unless something about the request is wrong already.
    const without = JSON.stringify({ ...asked.success, params: {} }),
      refused = yield* handler({ ...ask, text: Effect.succeed(without) })
    return refused.status === 200
      ? Response.json({ jsonrpc: '2.0', id: asked.success.id, error: { code: -32602, ...wrong } })
      : refused
  }),
}
