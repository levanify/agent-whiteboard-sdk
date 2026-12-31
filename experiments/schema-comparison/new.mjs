import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { deserialize } from 'node:v8'
import { loadAll } from './load.mjs'

const [root, record, only, show = 12] = process.argv.slice(2)
const { Schema, Result } = await import(root + '/packages/engine/node_modules/effect/dist/index.js')
const { schemas, failed, files } = await loadAll(root, (v) => Schema.isSchema(v))
const { problemWith, problemsOf } = await import(root + '/packages/engine/src/kernel/define/input-problem.ts'),
  { readAs } = await import(root + '/packages/engine/src/kernel/define/read-as.ts'),
  { jsonSchema } = await import(root + '/packages/engine/src/kernel/define/json-schema.ts')
console.log(files, 'files', schemas.size, 'schemas', failed.length, 'not loaded')
console.log(failed.slice(0, 40).join('\n'))
const old = deserialize(readFileSync(record))
const kinds = {
  missing: [],
  input: [],
  output: [],
  accepts: [],
  refuses: [],
  value: [],
  text: [],
  issues: [],
  throws: [],
}
const sorted = (v) =>
  Array.isArray(v)
    ? v.map(sorted)
    : v !== null && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted(v[k])]),
        )
      : v
const said = (v) => {
  try {
    return JSON.stringify(v, (_, x) =>
      x === undefined
        ? '~undefined'
        : typeof x === 'number' && !Number.isFinite(x)
          ? `~${x}`
          : typeof x === 'function'
            ? '~fn'
            : x,
    )?.slice(0, 260)
  } catch {
    return '?'
  }
}
const firstDiff = (a, b, at = '') => {
  if (isDeepStrictEqual(a, b)) return
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
    return `${at}: ${said(a)} => ${said(b)}`
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!isDeepStrictEqual(a[k], b[k])) return firstDiff(a[k], b[k], `${at}/${k}`)
  }
  return `${at}: order or kind`
}
/** Files whose schemas have gone to another one. */
const movedTo = { 'packages/react/src/live-board.ts': 'packages/react/src/answers.ts' }
let compared = 0,
  same = 0,
  order = 0
for (const { key, as, input, output, samples } of old) {
  if (only && !key.includes(only)) continue
  const s = schemas.get(key) ?? schemas.get(movedTo[key.split('#')[0]] + '#' + key.split('#')[1])
  if (s === undefined) {
    kinds.missing.push([key, ''])
    continue
  }
  if (as !== undefined) continue
  for (const [side, was] of [
    ['input', input],
    ['output', output],
  ]) {
    let is
    try {
      is = jsonSchema(s, side)
    } catch (e) {
      kinds.throws.push([key, String(e).slice(0, 200)])
      continue
    }
    if (typeof was === 'string') continue
    const a = JSON.parse(JSON.stringify(was)),
      b = JSON.parse(JSON.stringify(is))
    delete a['~standard']
    if (!isDeepStrictEqual(sorted(a), sorted(b))) kinds[side].push([key, firstDiff(a, b)])
    else if (JSON.stringify(a) !== JSON.stringify(b)) {
      order++
    }
  }
  for (const x of samples) {
    if (x.throws) continue
    const given = deserialize(x.given)
    let r
    try {
      r = readAs(s, given)
    } catch (e) {
      kinds.throws.push([key, `${said(given)} ${String(e).slice(0, 150)}`])
      continue
    }
    compared++
    if (Result.isSuccess(r) !== x.ok) {
      kinds[x.ok ? 'refuses' : 'accepts'].push([
        key,
        `${said(given)} ${x.ok ? `now: ${problemWith(r.failure)}` : `was: ${x.problem}`}`,
      ])
      continue
    }
    if (x.ok) {
      const was = deserialize(x.made)
      if (!isDeepStrictEqual(was, r.success)) {
        kinds.value.push([key, `${said(given)} was ${said(was)} is ${said(r.success)}`])
        continue
      }
    } else {
      let p
      try {
        p = problemWith(r.failure)
      } catch (e) {
        kinds.throws.push([key, `problem of ${said(given)} was ${x.problem} ${String(e?.cause ?? e).slice(0, 300)}`])
        continue
      }
      if (p !== x.problem) {
        kinds.text.push([key, `${said(given)} was ${x.problem} | is ${p}`])
        continue
      }
      const i = JSON.stringify(problemsOf(r.failure).map((q) => [q.path, q.message]))
      if (i !== x.issues) {
        kinds.issues.push([key, `${said(given)} was ${x.issues.slice(0, 200)} | is ${i.slice(0, 200)}`])
        continue
      }
    }
    same++
  }
}
console.log(compared, 'compared', same, 'the same', order, 'JSON Schemas in another order')
for (const [kind, list] of Object.entries(kinds)) {
  const keys = new Set(list.map(([k]) => k))
  console.log(`\n## ${kind} ${list.length} in ${keys.size}`)
  const seen = new Set()
  for (const [k, w] of list) {
    if (seen.has(k)) continue
    seen.add(k)
    if (seen.size > show) break
    console.log(`${k}  ${w}`)
  }
}
process.exit(kinds.accepts.length + kinds.refuses.length > 0 ? 1 : 0)
