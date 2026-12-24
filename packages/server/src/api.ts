import { isRefusal } from '@agent-whiteboard/engine'
import { Hono } from 'hono'
import { z } from 'zod'
import { type Action, Drawn } from './action.ts'
import { actions } from './actions.ts'
import type { Parts } from './http.ts'
import { statusOf } from './refusals.ts'
import { version } from './version.ts'

/** Text stays text. Anything else in a query is JSON, such as region={"x":0,"y":0,"width":800,"height":600}. */
function valueIn(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
const textFields = ({ input }: Action): ReadonlySet<string> =>
  new Set(
    Object.entries(z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }).properties ?? {}).flatMap(
      ([name, field]) => (typeof field === 'object' && field.type === 'string' ? [name] : []),
    ),
  )

/** JSON in the few characters that a header may have. */
const inHeader = (about: object): string =>
  JSON.stringify(about).replace(/[^ -~]/g, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, '0')}`)

/** The same actions as the MCP tools, for programs. Every request brings a key and never a cookie. */
export function apiFor(parts: Parts): Hono {
  const api = new Hono()
  api.get('/openapi.json', (c) => c.json(describeApi(parts.origin)))
  for (const action of actions) {
    const { method, path, input, run } = action,
      texts = textFields(action)
    api.on(method, path, async (c) => {
      const key = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1],
        who = () => (key === undefined ? undefined : parts.people.byKey(key))
      // What is sent can take its time to arrive, and the key may be gone when it has.
      if (who() !== undefined && method !== 'GET') await c.req.text()
      const actor = who()
      if (actor === undefined)
        return c.json(
          { refused: 'signed_out', message: 'Send a key from the Agents page: Authorization: Bearer awb_...' },
          401,
        )
      const query = Object.entries(c.req.query()).map(([name, text]) => [
        name,
        texts.has(name) ? text : valueIn(text ?? ''),
      ])
      // A request without a body is one without fields.
      const given =
        method === 'GET'
          ? Object.fromEntries(query)
          : z.record(z.string(), z.unknown()).parse(JSON.parse((await c.req.text()).trim() || '{}'))
      const asked = input.safeParse({ ...given, ...c.req.param() })
      if (!asked.success) return c.json({ refused: 'invalid', message: z.prettifyError(asked.error) }, 400)
      const result = await run(parts, actor, asked.data)
      if (result instanceof Drawn)
        return c.body(new Uint8Array(result.png), 200, {
          'Content-Type': 'image/png',
          'Board-Picture': inHeader(result.about),
        })
      return isRefusal(result)
        ? c.json({ refused: result.refused, message: result.message }, statusOf(result))
        : c.json(result)
    })
  }
  api.all('*', (c) => c.json({ refused: 'not_there', message: 'There is nothing here. See /v1/openapi.json' }, 404))
  return api
}

function operation({ name, says, method, path, input, gives }: Action) {
  const schema = z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }),
    fields = Object.entries(schema.properties ?? {}),
    inPath = (field: string) => path.split('/').includes(`:${field}`)
  const isSimple = (field: unknown) =>
    typeof field === 'object' && field !== null && 'type' in field && field.type !== 'object' && field.type !== 'array'
  const parameters = fields
    .filter(([field]) => inPath(field) || method === 'GET')
    .map(([field, shape]) => ({
      name: field,
      in: inPath(field) ? 'path' : 'query',
      required: inPath(field) || (schema.required?.includes(field) ?? false),
      ...(isSimple(shape) ? { schema: shape } : { content: { 'application/json': { schema: shape } } }),
    }))
  const body = Object.fromEntries(fields.filter(([field]) => !inPath(field)))
  const required = schema.required?.filter((field) => !inPath(field)) ?? []
  return {
    operationId: name,
    summary: says,
    parameters,
    ...(method === 'GET'
      ? {}
      : {
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { type: 'object', properties: body, required, additionalProperties: false },
              },
            },
          },
        }),
    responses: {
      200:
        gives === undefined
          ? { description: 'Done', content: { 'application/json': { schema: { type: 'object' } } } }
          : {
              description: 'The picture',
              headers: {
                'Board-Picture': {
                  description: 'Its region, size, scale and revision, and a warning if letters are missing, as JSON',
                  schema: { type: 'string' },
                },
              },
              content: { [gives]: { schema: { type: 'string', format: 'binary' } } },
            },
      default: {
        description: 'Refused, with the reason',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Refusal' } } },
      },
    },
  }
}
export function describeApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const action of actions) {
    const path = action.path.replaceAll(/:(\w+)/g, '{$1}')
    paths[path] = { ...paths[path], [action.method.toLowerCase()]: operation(action) }
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Agent Whiteboard',
      version,
      description: 'Read and change boards. The MCP server at /mcp does the same.',
    },
    servers: [{ url: `${origin}/v1` }],
    security: [{ key: [] }],
    paths,
    components: {
      securitySchemes: { key: { type: 'http', scheme: 'bearer' } },
      schemas: {
        Refusal: {
          type: 'object',
          properties: { refused: { type: 'string' }, message: { type: 'string' } },
          required: ['refused', 'message'],
        },
      },
    },
  }
}
