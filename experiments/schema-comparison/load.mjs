import { readdirSync, readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Every name that a file gives a value at its top, exported or not. The formatter puts them at the start of a line. */
const namesIn = (text) =>
  [...text.matchAll(/^(?:export )?const ([^\n]*(?:\n(?: {2}\S| {4,}| {2}[})\]]|[})\]])[^\n]*)*)/gm)].flatMap(
    ([, said]) => [
      ...(/^(\w+)/.exec(said)?.[1] === undefined ? [] : [/^(\w+)/.exec(said)[1]]),
      ...(/^[[{]([^\]}]*)[\]}] =/.exec(said)?.[1].match(/\w+/g) ?? []),
      ...[...said.matchAll(/^ {2}(\w+) =/gm)].map(([, name]) => name),
    ],
  )

/** All schemas at the top of the files below root, and those in lists and objects there, by file and name. */
export async function loadAll(root, isSchema) {
  const vite = createRequire(join(root, 'app/package.json')).resolve('vite')
  const { transformSync } = await import(pathToFileURL(createRequire(vite).resolve('rolldown/experimental')).href)
  const found = new Map()
  globalThis.__found = found
  registerHooks({
    load(url, context, next) {
      if (/\.(css|woff2?|svg|png)(\?|$)/.test(url))
        return { format: 'module', shortCircuit: true, source: 'export default ""' }
      const path = url.startsWith('file:') ? fileURLToPath(url) : ''
      if (path.endsWith('.tsx'))
        return { format: 'module', shortCircuit: true, source: transformSync(path, readFileSync(path, 'utf8')).code }
      if (!/\/(packages|app)\/.*src\/.*\.ts$/.test(path) || path.includes('node_modules')) return next(url, context)
      const names = [...new Set(namesIn(readFileSync(path, 'utf8')))]
      const loaded = next(url, { ...context, format: 'module-typescript' })
      const own = names.map((name) => `${JSON.stringify(name)}: () => ${name}`).join(', ')
      return {
        ...loaded,
        source: `${loaded.source}\n;globalThis.__found.set(${JSON.stringify(relative(root, path))}, { ${own} })`,
      }
    },
  })
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !/\.test\.|\.testing\.|\.d\.ts$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .filter((path) => /^(packages\/[^/]+|app)\/src\//.test(relative(root, path)))
    .filter((path) => /from '(zod|effect)'/.test(readFileSync(path, 'utf8')))
    .toSorted()
  const failed = []
  for (const file of files)
    await import(pathToFileURL(file).href).catch((error) =>
      failed.push(`${relative(root, file)}: ${String(error).slice(0, 200)}`),
    )
  const schemas = new Map(),
    seen = new Set()
  const look = (key, value, depth) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return
    if (isSchema(value)) {
      schemas.set(key, value)
      return
    }
    if (depth === 0 || typeof value === 'function' || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value))
      for (const [i, one] of value.slice(0, 400).entries()) look(`${key}[${one?.name ?? i}]`, one, depth - 1)
    else if (value instanceof Map) for (const [name, one] of value) look(`${key}<${String(name)}>`, one, depth - 1)
    else for (const name of Object.keys(value).slice(0, 400)) look(`${key}.${name}`, value[name], depth - 1)
  }
  for (const [file, names] of [...found].toSorted(([a], [b]) => (a < b ? -1 : 1)))
    for (const [name, get] of Object.entries(names)) {
      try {
        look(`${file}#${name}`, get(), 3)
      } catch (error) {
        if (!(error instanceof ReferenceError)) throw error
      }
    }
  return { schemas, failed, files: files.length }
}
