import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import {
  boards,
  freshIds,
  groupExtent,
  groupOf,
  groupPicture,
  isRefusal,
  loadFonts,
  type Refusal,
  scene,
  templates,
} from '../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let turn = 0
const next = () => String(++turn)
const host = { context: () => ({ ids: { next }, author: 'u_1', now: '2026-04-01T00:00:00Z', upload: () => undefined }) }

test.each(templates.map((one) => [one.id, one] as const))(
  '%s comes in as one change, tidy, twice on the same board',
  async (_id, { content }) => {
    const session = boards.create('Board', host),
      blank = session.save()
    for (const x of [0, 5000]) {
      const { frames, connectors } = value(freshIds(content('2026-01-05'), next))
      value(session.edit([{ edit: 'insertFrames', frames, connectors, x, y: 0 }]))
    }
    const placed = scene(session.reader)
    expect(placed).toHaveLength(content('2026-01-05').frames.length * 2)
    for (const one of placed) {
      const parent = placed.find((other) => other.id === one.parent)
      if (parent !== undefined) {
        expect(one.x).toBeGreaterThanOrEqual(parent.x)
        expect(one.y).toBeGreaterThanOrEqual(parent.y)
        expect(one.x + one.width).toBeLessThanOrEqual(parent.x + parent.width)
        expect(one.y + one.height).toBeLessThanOrEqual(parent.y + parent.height)
      }
      const onIt = placed.filter(
        (other) =>
          other.id !== one.id &&
          other.parent === one.parent &&
          other.x < one.x + one.width &&
          other.x + other.width > one.x &&
          other.y < one.y + one.height &&
          other.y + other.height > one.y,
      )
      expect(onIt.map((other) => other.label)).toEqual([])
    }
    value(session.undo())
    value(session.undo())
    expect(session.save()).toEqual(blank)

    const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
    const picture = value(groupPicture(content('2026-01-05'), fonts))
    expect(picture.warnings).toEqual([])
    const words = content('2026-01-05').frames.flatMap((item) =>
      item.matrix ? [] : [...item.label.matchAll(/[a-z]{4,}/gi)].map(([word]) => word),
    )
    const svg = new TextDecoder().decode(picture.bytes)
    expect(words.filter((word) => !svg.includes(word))).toEqual([])
  },
)

test('a group of lines alone can be drawn and put on a board, and one undo takes it away', async () => {
  const session = boards.create('Board', host)
  value(
    session.edit([
      {
        edit: 'connectFrames',
        id: 'e_a',
        from: { x: 500, y: 300 },
        to: { x: 900, y: 340 },
        line: 'curved',
        label: 'a',
      },
      {
        edit: 'connectFrames',
        id: 'e_b',
        from: { x: 520, y: 500 },
        to: { x: 700, y: 480 },
        bends: [{ x: 600, y: 700 }],
      },
    ]),
  )
  const reader = session.reader
  if (reader === undefined) throw new Error('Closed')
  const group = groupOf(reader, ['e_a', 'e_b'])
  if (group === undefined) throw new Error('Not there')
  expect(group).toMatchObject({ frames: [], connectors: [{ id: 'e_a' }, { id: 'e_b' }] })
  const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
  const svg = new TextDecoder().decode(value(groupPicture(group, fonts)).bytes)
  expect(svg.match(/<path [^>]*stroke-linejoin/g)).toHaveLength(2)
  const reach = groupExtent(group)
  expect(reach?.x).toBeLessThan(0)
  expect(reach?.height).toBeGreaterThan(400)

  const before = session.save()
  value(session.edit([{ edit: 'insertFrames', ...value(freshIds(group, next)), x: 2000, y: 1000 }]))
  const [, , curve, bent] = [...reader.edges.values()]
  expect(curve).toMatchObject({ from: { x: 2000, y: 1000 }, to: { x: 2400, y: 1040 }, line: 'curved' })
  expect(bent?.via).toEqual(group.connectors[1]?.via)
  value(session.undo())
  expect(session.save()).toEqual(before)
})
