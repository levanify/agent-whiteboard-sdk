import { expect, test } from 'vitest'
import type { BoardEdit } from '../index.ts'
import { asks } from '../pairs/asks.ts'
import { kinds } from '../pairs/kinds.ts'
import { ask, opened, refusal, said, saved } from '../pairs/walk.ts'

type Parts = ReadonlyMap<string, unknown>
/** Each part of a board by its place, such as "frames b_1 style fill". */
function partsOf(value: unknown, at = ''): Parts {
  if (typeof value !== 'object' || value === null) return new Map([[at, value]])
  const inside = Object.entries(value).flatMap(([name, part]) => {
    const { id } = (Array.isArray(value) ? part : undefined) ?? {}
    return [...partsOf(part, `${at} ${id ?? name}`.trim())]
  })
  if (inside.length === 0) return new Map([[at, value]])
  const order = Array.isArray(value) ? value.flatMap((one) => one?.id ?? []) : []
  return new Map([...inside, ...(order.length > 0 ? [[`${at} in order`, order.join(' ')] as const] : [])])
}
const short = (value: unknown) => {
  const text = JSON.stringify(value) ?? 'nothing'
  return text.length > 60 ? `${text.slice(0, 60)}... (${text.length})` : text
}
/** What an edit did, a line for each part that is another one now. */
function changesBetween(before: string, after: string): readonly string[] {
  const [old, now] = [before, after].map((board) => partsOf(JSON.parse(board))) as [Parts, Parts]
  return [...new Set([...old.keys(), ...now.keys()])]
    .filter((at) => short(old.get(at)) !== short(now.get(at)))
    .map((at) => `${at}: ${short(old.get(at))} -> ${short(now.get(at))}`)
}

/** Edits whose example does nothing yet on the boards of kinds.ts: what has to happen first, and then one that does. */
const prepared: Readonly<Record<string, readonly BoardEdit[]>> = {
  deleteFrame: [
    { edit: 'disconnectFrames', id: 'e_1' },
    { edit: 'deleteFrame', id: 'b_1' },
  ],
  dissolveFrame: [
    { edit: 'disconnectFrames', id: 'e_1' },
    { edit: 'dissolveFrame', id: 'b_1' },
  ],
  linkTasks: [
    { edit: 'unlinkTasks', id: 'b_1', from: 'r_1', to: 'r_2' },
    { edit: 'linkTasks', id: 'b_1', from: 'r_1', to: 'r_2' },
  ],
  moveConnectors: [
    { edit: 'connectFrames', id: 'e_9', from: { x: 0, y: 900 }, to: { x: 200, y: 900 }, label: '' },
    { edit: 'moveConnectors', ids: ['e_9'], x: 40, y: 0 },
  ],
  resizeLane: [{ edit: 'resizeLane', lanes: ['b_2', 'b_3'], axis: 'y', index: 0, size: 260, minimum: 40 }],
  styleBranch: [{ edit: 'styleBranch', id: 'b_1', branch: 'n_1', colour: '#e0457b' }],
}

/**
 * What each edit does to a board, written out in the file of snapshots. The tests of pairs show that every edit can be
 * undone and is the same for everybody. This one shows that it does what it is for.
 */
test.each(asks)('$name does what its line in the snapshot says', ({ name, usual }) => {
  const tries = prepared[name] === undefined ? usual.map((edit) => [edit]) : [prepared[name]]
  for (const [on, kind] of kinds)
    for (const edits of tries) {
      const file = opened(saved(kind)),
        first = edits.slice(0, -1)
      if (first.some((edit) => refusal(ask(file, [edit])) !== undefined)) continue
      const before = said(file)
      if (refusal(ask(file, edits.slice(-1))) !== undefined || said(file) === before) continue
      const does = changesBetween(before, said(file))
      expect(does).not.toEqual([])
      expect({ on, edit: JSON.stringify(edits.at(-1)), does }).toMatchSnapshot()
      return
    }
  expect.fail('Its example changes no kind of frame. Give it one in `prepared`')
})
