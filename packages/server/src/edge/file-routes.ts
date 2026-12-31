/** Answers that are files, and requests that bring one. */
import { Effect } from 'effect'
import * as files from '../actions/page/files.ts'
import { body, json, on, part, Sent } from './answers.ts'
import { Person } from './doors.ts'
import { drawn } from './page-routes.ts'

export const takeRoute = on(
  'POST',
  '/api/boards/:id/file',
  Effect.fnUntraced(function* (ask) {
    const { bytes, type, name, leftOut } = yield* files.take(yield* Person, part(ask, 'id'), yield* body(files.wanted))
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...drawn(type),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Left-Out': encodeURIComponent(JSON.stringify(leftOut)),
      },
    })
  }),
)
export const openRoute = on(
  'POST',
  '/api/board-files',
  Effect.fnUntraced(function* ({ query: { beside, organization } }) {
    return json(yield* files.open(yield* Person, (yield* Sent).text, { beside, organization }))
  }),
)
export const nothingHere = () =>
  new Response('404 Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=UTF-8' } })
export const fontRoute = on(
  'GET',
  '/fonts/:file',
  Effect.fnUntraced(function* (ask) {
    const file = part(ask, 'file'),
      font = yield* files.font(file)
    if (font === undefined) return nothingHere()
    return new Response(font, {
      headers: {
        'Content-Type': file.endsWith('.otf') ? 'font/otf' : 'font/ttf',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  }),
)
