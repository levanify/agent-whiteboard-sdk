import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// node speed.mjs [the root of a tree] [jit]: how long that tree needs to open a large board and to make 10,000 edits.
const here = resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
  root = resolve(process.argv[2] ?? here),
  at = (path) => pathToFileURL(resolve(root, path)).href
if (process.argv.includes('jit'))
  await import(at('packages/engine/node_modules/effect/dist/schema/SchemaJITCompiler/enable.js'))
/** The work of this program alone, so that a busy computer changes little. */
const worked = () => process.cpuUsage().user / 1000
const began = worked(),
  { board, OpenArtifact } = await import(at('packages/engine/src/index.ts')),
  started = worked() - began
let ids = 0
const now = '2027-01-01T00:00:00.000Z',
  settle = { now, fresh: 'no' }
const context = { ids: { next: () => `n${++ids}` }, author: 'u_1', authorName: 'Ann', now, upload: () => undefined },
  bytes = (value) => new TextEncoder().encode(JSON.stringify(value))
const time = (times, run) =>
  Math.min(
    ...Array.from({ length: times }, () => {
      const from = worked()
      run()
      return worked() - from
    }),
  )
const style = { preset: 'rounded', fill: '#ffffff', colour: '#192738', size: 14, bold: false, italic: false }
const frames = Array.from({ length: 10_000 }, (_, n) => ({
  id: `b_${n + 1}`,
  parent: null,
  x: (n % 100) * 200,
  y: Math.floor(n / 100) * 160,
  width: 160,
  height: 120,
  label: `Step ${n}`,
  clip: false,
  locked: false,
  style: n % 3 === 0 ? { ...style, borderColour: '#cbd2db' } : style,
  ...(n % 5 === 0 ? { tags: [{ name: 'Later', colour: '#1f5eff' }], card: { status: 'Open', person: 'Ann' } } : {}),
}))
const edges = Array.from({ length: 5_000 }, (_, n) => ({
  id: `e_${n + 1}`,
  from: { id: `b_${n + 1}`, side: 'auto' },
  to: { id: `b_${n + 2}`, side: 'left' },
  label: 'Next',
}))
const empty = JSON.parse(new TextDecoder().decode(board.empty('Large')))
const large = bytes({ ...empty, frames, edges })
const kinds = [
  (n) => ({ edit: 'moveFrame', id: `b_${n}`, x: (n % 100) * 200 + 8, y: Math.floor(n / 100) * 160 + 8 }),
  (n) => ({ edit: 'renameFrame', id: `b_${n}`, label: `Renamed ${n}` }),
  (n) => ({ edit: 'restyleFrames', ids: [`b_${n}`], set: { fill: '#ffdd66' } }),
  (n) => ({ edit: 'resizeFrame', id: `b_${n}`, width: 170, height: 130 }),
]
const opening = time(9, () => new OpenArtifact(board, large)),
  file = new OpenArtifact(board, large),
  changes = [],
  drawing = worked()
for (let n = 1; n <= 10_000; n++) {
  const change = file.request([kinds[n % kinds.length](n)], context, settle)
  if (!('undo' in change)) throw new Error(JSON.stringify(change))
  changes.push(change)
}
const drawn = worked() - drawing
const other = new OpenArtifact(board, large),
  sending = worked()
for (const { edits } of changes) if (!('undo' in other.accept(edits, settle))) throw new Error('Not accepted')
const accepted = worked() - sending
const third = new OpenArtifact(board, large),
  replaying = worked()
for (const change of changes) third.replay(change)
const replayed = worked() - replaying
if (new TextDecoder().decode(third.save()) !== new TextDecoder().decode(file.save())) throw new Error('Unlike boards')
const broken = bytes({ ...empty, frames: frames.with(9_000, { ...frames[9_000], width: 'wide' }), edges })
const refusing = time(3, () => {
  try {
    new OpenArtifact(board, broken)
  } catch {
    // It has to refuse this.
  }
})
const [a, b, c, d, e, f] = [started, opening, drawn, accepted, replayed, refusing].map((ms) => `${ms.toFixed(0)} ms`)
console.log(
  `load ${a}; open 10,000 frames ${b}; 10,000 edits: make ${c}, accept ${d}, replay ${e}; refuse a board ${f}`,
)
