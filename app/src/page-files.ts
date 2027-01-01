/** The page as `pnpm build` made it. Each file has one address, and nothing else in the folder has any. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { type Route, route } from '@agent-kit/product/effect'
import { embedOrigins } from '@agent-whiteboard/engine'
import { Effect } from 'effect'

const types: Readonly<Record<string, string>> = {
  ...{ html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', txt: 'text/plain; charset=utf-8' },
  ...{ js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', wasm: 'application/wasm' },
  ...{ json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json' },
  ...{ svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', webp: 'image/webp', woff2: 'font/woff2' },
  ...{ ttf: 'font/ttf', otf: 'font/otf' },
}
/** Fonts are shaped with WebAssembly, pictures on a board are data addresses, and links can show live from a few sites. */
const policy = `default-src 'none'; frame-src ${embedOrigins.join(' ')}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`

function headersOf(address: string): Readonly<Record<string, string>> {
  const type = types[extname(address).slice(1)] ?? 'application/octet-stream'
  if (type.startsWith('text/html'))
    return { 'Content-Type': type, 'Content-Security-Policy': policy, 'Cache-Control': 'no-cache' }
  if (address === '/sw.js') return { 'Content-Type': type, 'Cache-Control': 'no-cache' }
  // Their names say what is in them, so another content has another name.
  return address.startsWith('/assets/')
    ? { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable' }
    : { 'Content-Type': type }
}
/** Read once, when the server starts. */
export function pageFiles(folder: string): readonly Route[] {
  // Without a build there is no page, and the server still answers agents and programs.
  if (!existsSync(folder)) return []
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .flatMap((one) => {
      const at = join(one.parentPath, one.name),
        content = new Uint8Array(readFileSync(at)),
        address = `/${relative(folder, at).replaceAll(sep, '/')}` as const,
        // Said here, so that somebody who asks only for the head hears them too.
        headers = {
          ...headersOf(address),
          'Content-Length': String(content.byteLength),
          'Last-Modified': statSync(at).mtime.toUTCString(),
        }
      const page = () => Effect.succeed(new Response(content, { headers }))
      return (address === '/index.html' ? ([address, '/'] as const) : [address]).map((each) => route('GET', each, page))
    })
}
