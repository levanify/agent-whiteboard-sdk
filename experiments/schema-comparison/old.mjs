import { writeFileSync } from 'node:fs'
import { serialize } from 'node:v8'
import { loadAll } from './load.mjs'

const [root, record] = process.argv.slice(2)
const { z } = await import(root + '/packages/engine/node_modules/zod/index.js')
const { schemas, failed, files } = await loadAll(
  root,
  (v) => typeof v === 'object' && v._zod !== undefined && typeof v.safeParse === 'function',
)
const { problemWith } = await import(root + '/packages/engine/src/kernel/define/input-problem.ts')
console.log(files, 'files', schemas.size, 'schemas', failed.length, 'not loaded')
console.log(failed.slice(0, 30).join('\n'))
const words = [
  'a',
  'b_1',
  'b_Ann1',
  'c_1',
  'u_1',
  't_1',
  'v_1',
  '#1f5eff',
  '2026-07-02T00:00:00Z',
  'M0 0L10 10Z',
  'mailto:a@b.c',
  'data:image/png;base64,iVBORw0KGgo=',
  '1.5',
  'iVBORw0KGgo=',
  'r_1',
  'Revenue!B3',
  'Slide 1',
  'w_1',
  'a_1',
  '#FF0000',
  'ff0000',
  'FF0000',
  '2026-12-01',
  '2026-02-30',
  '2026-12-01T10:00:00Z',
  '2026-12-01T10:00:00.000Z',
  '2026-12-01T10:00',
  'https://a.example/x',
  'http://a.example',
  ' https://a.example ',
  'ftp://a',
  'Sheet1!A1:B2',
  'A1',
  'B:C',
  'person:ann',
  '1',
  '0',
  'Text 1',
  'en',
  'en-US',
  'USD',
  'name_1',
  'f_1',
  'g1-x',
  'h_1',
  'e_1',
  'q_1.1',
  'p_1',
  'k_1',
  'm_1',
  'all',
  'accent1',
  '1cm',
  '0'.repeat(64),
  'a'.repeat(32),
  '\ta\n',
  '',
  ' ',
  'é',
  'x\0y',
]
const deep = Array.from({ length: 300 }).reduce((inside) => [inside], 'x')
const wrong = [undefined, null, 0, 'zz', true, [], {}, NaN, 'z'.repeat(70_000), deep, new Date(0), [undefined, 1]]
const cut = (list, most) => {
  if (list.length <= most) return list
  const out = []
  for (let i = 0; i < most; i++) out.push(list[Math.floor((i * list.length) / most)])
  return out
}
const memo = new Map()
function gen(s, depth) {
  if (memo.has(s)) return memo.get(s)
  memo.set(s, { good: undefined, all: wrong })
  const d = s._zod.def,
    fits = (v) => {
      try {
        return s.safeParse(v).success
      } catch {
        return false
      }
    }
  let all = []
  const g = (x) => gen(x, depth + 1)
  switch (d.type) {
    case 'string': {
      const min = s.minLength ?? s._zod.bag.minimum,
        max = s.maxLength ?? s._zod.bag.maximum
      all = [...words]
      const prefix = [...(s._zod.bag.patterns ?? [])]
        .map((p) => /^\^\(?([A-Za-z]+_)/.exec(p.source)?.[1])
        .filter(Boolean)
      all.push(...prefix.map((p) => `${p}1`))
      if (d.checks) for (const c of d.checks) if (c._zod.def.prefix) all.push(`${c._zod.def.prefix}1`)
      if (min) all.push('a'.repeat(min - 1), 'a'.repeat(min))
      if (max && max < 50000) all.push('a'.repeat(max), 'a'.repeat(max + 1))
      break
    }
    case 'number': {
      const b = s._zod.bag
      all = [0, 1, 2, -1, 0.5, 1.5, 100, 1e9, 2 ** 53, -(2 ** 53), 1e300, Infinity]
      for (const m of [b.minimum, b.maximum, b.exclusiveMinimum, b.exclusiveMaximum])
        if (typeof m === 'number' && Number.isFinite(m)) all.push(m, m - 1, m + 1, m + 0.5)
      break
    }
    case 'boolean':
      all = [true, false]
      break
    case 'literal':
      all = [...d.values]
      break
    case 'enum':
      all = cut(Object.values(d.entries), 60)
      break
    case 'null':
      all = [null]
      break
    case 'unknown':
    case 'any':
      all = ['x', 1, { a: 1 }]
      break
    case 'optional':
    case 'nullable':
    case 'catch':
    case 'readonly':
    case 'default':
    case 'prefault':
    case 'nonoptional': {
      const x = g(d.innerType)
      all = [x.good, ...x.all, undefined, null]
      break
    }
    case 'pipe': {
      const x = g(d.in),
        y = d.out._zod.def.type === 'transform' ? x : g(d.out)
      all = [x.good, y.good, ...x.all, ...y.all]
      break
    }
    case 'transform':
      all = [...words, 1, '1', {}]
      break
    case 'array': {
      const x = g(d.element),
        min = s._zod.bag.minimum ?? 0,
        max = s._zod.bag.maximum
      all = [
        Array(Math.max(1, min)).fill(x.good),
        [],
        ...cut(x.all, 40).map((v) => [x.good, v]),
        [x.good, x.good, x.good],
      ]
      if (min > 0) all.push(Array(min - 1).fill(x.good))
      if (max && max < 3000) all.push(Array(max).fill(x.good), Array(max + 1).fill(x.good))
      break
    }
    case 'tuple': {
      const xs = d.items.map(g),
        base = xs.map((x) => x.good)
      all = [base, base.slice(0, -1), [...base, 1], ...xs.flatMap((x, i) => cut(x.all, 20).map((v) => base.with(i, v)))]
      if (d.rest) all.push([...base, g(d.rest).good])
      break
    }
    case 'record': {
      const kx = g(d.keyType),
        x = g(d.valueType)
      const key = kx.good ?? 'a'
      all = [
        { [key]: x.good },
        {},
        ...cut(x.all, 30).map((v) => ({ [key]: v })),
        ...cut(kx.all, 20)
          .filter((k) => typeof k === 'string')
          .map((k) => ({ [k]: x.good })),
      ]
      if (kx.all.length && d.keyType._zod.def.type === 'enum')
        all.unshift(Object.fromEntries(Object.values(d.keyType._zod.def.entries).map((k) => [k, x.good])))
      break
    }
    case 'union': {
      const xs = d.options.map(g)
      all = [...xs.map((x) => x.good), ...xs.flatMap((x) => cut(x.all, Math.max(8, Math.floor(240 / xs.length))))]
      break
    }
    case 'intersection': {
      const a = g(d.left),
        b = g(d.right)
      all = [{ ...a.good, ...b.good }, a.good, b.good]
      break
    }
    case 'object': {
      const keys = Object.keys(d.shape),
        xs = Object.fromEntries(keys.map((k) => [k, g(d.shape[k])])),
        has = (k) => {
          try {
            return d.shape[k].safeParse(undefined).success
          } catch {
            return false
          }
        }
      const full = Object.fromEntries(keys.map((k) => [k, xs[k].good])),
        least = Object.fromEntries(keys.filter((k) => !has(k)).map((k) => [k, xs[k].good])),
        each = Math.max(6, Math.floor(400 / Math.max(1, keys.length)))
      all = [
        least,
        full,
        JSON.parse(`{"__proto__":{"odd":1},${JSON.stringify(least).slice(1)}`.replace(',}', '}')),
        { ...least, constructor: 1 },
        { ...least, notKnown: 1 },
        { ...least, one: 1, two: 2 },
        ...keys.map((k) => {
          const { [k]: _, ...rest } = full
          return rest
        }),
        ...keys.map((k) => {
          const { [k]: _, ...rest } = least
          return rest
        }),
        ...keys.flatMap((k) => cut(xs[k].all, each).map((v) => ({ ...least, [k]: v }))),
      ]
      if (keys.length > 1)
        all.push({ ...least, [keys[0]]: Symbol.for('x').description, [keys[1]]: { a: 1 }, notKnown: 1 })
      break
    }
    case 'lazy': {
      const x = g(d.getter())
      all = [x.good, ...x.all]
      break
    }
    case 'date':
      all = [new Date(0), new Date(NaN)]
      break
    case 'custom':
      all = [new Uint8Array(3), () => 1, {}, 'x']
      break
    case 'map': {
      const a = g(d.keyType),
        b = g(d.valueType)
      all = [new Map([[a.good, b.good]]), new Map([[1, 2]])]
      break
    }
    case 'set':
      all = [new Set([g(d.valueType).good]), new Set([1, {}])]
      break
    default:
      console.log('no samples for', d.type)
  }
  all = [...all, ...wrong]
  const out = { good: all.find(fits), all: cut(all, 500) }
  memo.set(s, out)
  return out
}
const plain = (v) => {
  try {
    return serialize(v)
  } catch {
    return undefined
  }
}
const print = (s, io) => {
  try {
    return z.toJSONSchema(s, { io, unrepresentable: 'any' })
  } catch (e) {
    return `throws ${String(e).slice(0, 80)}`
  }
}
const out = [],
  done = new Map()
let count = 0,
  good = 0
for (const [key, s] of schemas) {
  if (done.has(s)) {
    out.push({ key, as: done.get(s) })
    continue
  }
  done.set(s, key)
  const samples = [],
    { all, good: ok } = gen(s, 0)
  if (ok !== undefined) good++
  for (const v of all) {
    const given = plain(v)
    if (given === undefined) continue
    let read
    try {
      read = s.safeParse(v)
    } catch {
      samples.push({ given, throws: true })
      continue
    }
    const made = read.success ? plain(read.data) : undefined
    if (read.success && made === undefined) continue
    samples.push(
      read.success
        ? { given, ok: true, made }
        : {
            given,
            ok: false,
            problem: problemWith(read.error),
            issues: JSON.stringify(read.error.issues.map((i) => [i.path, i.message])),
          },
    )
  }
  count += samples.length
  out.push({ key, input: print(s, 'input'), output: print(s, 'output'), samples })
}
writeFileSync(record, serialize(out))
console.log(out.length, 'keys', done.size, 'different', count, 'samples', good, 'with a good one')
process.exit(0)
