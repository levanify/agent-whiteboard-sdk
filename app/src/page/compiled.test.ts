import { readdirSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformSync } from '@babel/core'
import compiler from 'babel-plugin-react-compiler'
import { expect, test } from 'vitest'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const sources = ['packages/react/src', 'app/src'].flatMap((folder) =>
  readdirSync(root + folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith('.test.ts'))
    .map((name) => `${root}${folder}/${name}`),
)

/** What the compiler gives up on. It says nothing in a build, and the component then draws everything on every press. */
function skipped(source: string, filename: string): readonly string[] {
  const found: string[] = []
  const logEvent = (_: string | null, event: Event) => {
    if (event.kind === 'CompileSuccess' || !('detail' in event)) return
    const { detail } = event,
      place = detail.primaryLocation?.() ?? event.fnLoc
    found.push(`${relative(root, filename)}:${place?.start?.line}: ${detail.reason}`)
  }
  transformSync(source, {
    filename,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: filename.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'] },
    plugins: [[compiler, { panicThreshold: 'none', logger: { logEvent } }]],
  })
  return [...new Set(found)]
}
interface Event {
  readonly kind: string
  readonly fnLoc?: Place
  readonly detail: { readonly reason: string; readonly primaryLocation?: () => Place }
}
type Place = { readonly start?: { readonly line: number } } | null

test('the React compiler keeps every component and hook', () => {
  expect(sources.length).toBeGreaterThan(50)
  expect(sources.flatMap((file) => skipped(readFileSync(file, 'utf8'), file))).toEqual([])
  // It compiles every file, which is slow beside other tests.
}, 300_000)
test('a ref that is read while drawing is caught', () => {
  const source = 'export function Bad() { const seen = useRef(0); return <p>{seen.current}</p> }'
  expect(skipped(source, `${root}bad.tsx`)).toEqual([expect.stringContaining('bad.tsx:1')])
})
