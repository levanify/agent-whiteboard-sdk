import { isRefusal, mustBe } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import type { Hono } from 'hono'
import { formats, pages } from './exports.ts'
import type { Env, Parts } from './http.ts'
import { openBoardFile } from './imports.ts'
import { statusOf } from './refusals.ts'
import { takeFile } from './take-file.ts'

const asked = Schema.Struct({
  format: Schema.Literals(formats),
  pages: Schema.optional(Schema.Literals(pages)),
  clear: Schema.optional(Schema.Boolean),
  ids: Schema.optional(Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(5_000))),
})

/** The files that a browser takes from here and brings back. A drawing or a table is an edit like any other. */
export function addFileRoutes(app: Hono<Env>, parts: Parts): void {
  app.post('/api/boards/:id/file', async (c) => {
    const file = await takeFile(parts, c.get('actor'), c.req.param('id'), mustBe(asked, await c.req.json()))
    if (isRefusal(file)) return c.json({ refused: file.refused, message: file.message }, statusOf(file))
    return c.body(new Uint8Array(file.bytes), 200, {
      'Content-Type': file.type,
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Left-Out': encodeURIComponent(JSON.stringify(file.leftOut)),
    })
  })
  app.post('/api/board-files', async (c) => {
    const beside = c.req.query('beside'),
      may = beside === undefined ? undefined : await parts.boards.access(c.get('actor'), beside)
    if (isRefusal(may)) return c.json({ refused: may.refused, message: may.message }, statusOf(may))
    const made = await openBoardFile(parts.boards, c.get('actor'), await c.req.text(), {
      organization: c.req.query('organization'),
      beside,
    })
    return isRefusal(made)
      ? c.json({ refused: made.refused, message: made.message }, statusOf(made))
      : c.json({ id: made })
  })
}
