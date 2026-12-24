import { expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  describeBoard,
  freshIds,
  groupOf,
  OpenArtifact,
  routes,
  scene,
} from '../../index.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let turn = 0
const next = () => `x${++turn}`
const host = {
  context: () => ({ ids: { next }, author: 'u_1', now: '2026-04-01T00:00:00Z', upload: () => undefined }),
}
const box = { edit: 'addFrame', x: 0, y: 0, width: 300, height: 200, label: 'Plan', clip: true } satisfies BoardEdit
/** Two connected frames, one with a mind map in it, and a sticky note of somebody. */
function drawn() {
  const session = boards.create('Source', host)
  value(
    session.edit([
      { ...box, id: 'b_a', x: 100, y: 50 },
      { ...box, id: 'b_b', x: 600, y: 90, label: 'Next' },
      { ...box, id: 'b_c', x: 120, y: 60, width: 80, height: 40, label: 'Map' },
      { edit: 'reparentFrame', id: 'b_c', parent: 'b_a' },
      { edit: 'addBranch', id: 'b_c', parent: null, position: 0, label: 'Branch' },
      { edit: 'connectFrames', from: { id: 'b_a', side: 'right' }, to: { id: 'b_b', side: 'left' }, label: 'then' },
      {
        edit: 'styleFrame',
        id: 'b_b',
        preset: 'note',
        fill: '#ffe27a',
        colour: '#192738',
        size: 14,
        bold: false,
        italic: false,
        note: { width: 200, height: 200, owner: 'self' },
      },
      { edit: 'lockFrame', id: 'b_b', locked: true },
    ]),
  )
  const reader = session.reader
  if (reader === undefined) throw new Error('Closed')
  return { session, group: { frames: [...reader.frames.values()], connectors: [...reader.edges.values()] } }
}
const inserting = (group: Pick<Extract<BoardEdit, { edit: 'insertFrames' }>, 'frames' | 'connectors'>) =>
  ({ edit: 'insertFrames', ...group, x: 1000, y: 500 }) satisfies BoardEdit

test('a group comes in as it is, at its new place, and one undo takes all of it away', () => {
  const { session, group } = drawn(),
    before = session.save()
  const copy = value(freshIds(group, next))
  value(session.edit([inserting(copy)]))
  const [plan, map, note] = scene(session.reader).slice(3)
  expect(plan).toMatchObject({ x: 1000, y: 500, label: 'Plan' })
  expect(map).toMatchObject({ x: 1020, y: 510, parent: plan?.id, branches: [{ label: 'Branch' }] })
  expect(note).toMatchObject({ x: 1500, y: 540, label: 'Next', locked: false })
  expect(note?.noteOwner).toBeUndefined()
  expect([...(session.reader?.edges.values() ?? [])][1]).toMatchObject({ from: { id: plan?.id }, to: { id: note?.id } })
  const names = (frames: typeof copy.frames) =>
    frames.flatMap((one) => [one.id, ...(one.branches ?? []).map((n) => n.id)])
  expect(names(copy.frames).filter((id) => names(group.frames).includes(id))).toEqual([])
  const reopened = value(boards.open(value(session.save()), host))
  expect(scene(reopened.reader)).toHaveLength(6)
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  expect(scene(session.reader)).toHaveLength(6)
})

test('what somebody has built on since is not taken away by the undo', () => {
  const { session, group } = drawn(),
    copy = value(freshIds(group, next)),
    id = copy.frames[0]?.id ?? ''
  const later = [
    { edit: 'addComment', at: id, text: 'Keep this' },
    { edit: 'renameFrame', id, label: 'Better' },
    { edit: 'reparentFrame', id: 'b_c', parent: id },
    { edit: 'connectFrames', from: { id: 'b_a', side: 'top' }, to: { id, side: 'top' }, label: '' },
  ] satisfies BoardEdit[]
  const settle = { now: '2026-04-01T00:00:00Z', fresh: 'no' as const }
  for (const more of later) {
    const file = new OpenArtifact(board, value(session.save()))
    const inserted = file.request([inserting(copy)], host.context(), settle)
    if ('refusal' in inserted) throw new Error(inserted.refusal.message)
    expect(file.request([more], host.context(), settle)).toHaveProperty('undo')
    expect(file.accept(inserted.undo, settle, {}, 'undo')).toMatchObject({
      refusal: { refused: 'changed_since', message: expect.stringContaining('built on it since') },
    })
    expect(file.reader.frames.size).toBe(6)
  }
})

test('a crafted stored change can neither sign a note for somebody else nor bring in a locked frame', () => {
  const { session, group } = drawn(),
    copy = value(freshIds(group, next)),
    file = new OpenArtifact(board, value(session.save()))
  const settle = { now: '2026-04-01T00:00:00Z', fresh: 'no' as const }
  const sent = (more: object) => ({
    edit: 'insertFrames',
    version: 1,
    recorded: {
      insert: true,
      frames: copy.frames.map((item) => ({ ...item, locked: false, ...more })),
      edges: copy.connectors,
    },
  })
  expect(file.accept([sent({ noteOwner: 'u_2' })], settle)).toHaveProperty('refusal')
  expect(file.accept([sent({ locked: true })], settle)).toHaveProperty('refusal')
  expect(file.accept([sent({})], settle)).toHaveProperty('undo')
})

test('frames of a board are copied with what is in them, their picture and their own group', () => {
  const { session } = drawn()
  const picture = {
    kind: 'picture',
    type: 'image/png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    across: 1,
    down: 1,
  }
  const saved = JSON.parse(new TextDecoder().decode(value(session.save())))
  saved.frames.push(
    { ...saved.frames[2], id: 'b_p', branches: undefined, width: 40, height: 40, artwork: picture, group: 'g_1' },
    { ...saved.frames[2], id: 'b_q', branches: undefined, group: 'g_1' },
  )
  const file = value(boards.open(new TextEncoder().encode(JSON.stringify(saved)), host)),
    before = file.save()
  value(file.edit([{ edit: 'duplicateFrames', ids: ['b_a', 'b_p', 'b_b'], x: 0, y: 900 }]))
  const made = scene(file.reader).filter((one) => !saved.frames.some((old: { id: string }) => old.id === one.id))
  expect(made.map((one) => one.label)).toEqual(['Plan', 'Map', 'Map', 'Map', 'Next'])
  expect(made[0]).toMatchObject({ x: 0, y: 900, parent: null })
  const copies = made.filter((one) => one.group !== undefined)
  expect(copies.map((one) => one.artwork)).toEqual([picture, undefined])
  expect(new Set(copies.map((one) => one.group)).size).toBe(1)
  expect(copies[0]?.group).not.toBe('g_1')
  expect(file.reader?.edges.size).toBe(2)
  value(file.undo())
  expect(file.save()).toEqual(before)
  // A frame from inside another one stands on the board where it is asked to.
  value(file.edit([{ edit: 'duplicateFrames', ids: ['b_c'], x: 5, y: 6 }]))
  expect(scene(file.reader).at(-1)).toMatchObject({ parent: null, x: 5, y: 6, branches: [{ label: 'Branch' }] })
  expect(file.edit([{ edit: 'duplicateFrames', ids: ['b_gone'], x: 0, y: 0 }])).toMatchObject({ refused: 'deleted' })
})

test('a group that cannot stand on the board is refused with the reason', () => {
  const { session, group } = drawn(),
    before = session.save()
  const { frames, connectors } = value(freshIds(group, next))
  const [plan, note, map] = frames
  if (plan === undefined || note === undefined || map === undefined) throw new Error('Nothing copied')
  const refusal = (input: Parameters<typeof inserting>[0]) => {
    const result = session.edit([inserting(input)])
    return isRefusal(result) ? result.message : undefined
  }
  expect(refusal(group)).toContain('The ID b_a is taken')
  expect(refusal({ frames: [plan, plan], connectors: [] })).toContain('unique IDs')
  expect(refusal({ frames: [map], connectors: [] })).toContain('among these frames')
  expect(refusal({ frames: [plan], connectors })).toContain('among these frames')
  expect(refusal({ frames: [{ ...plan, parent: map.id }, map, note], connectors: [] })).toContain('unique IDs')
  expect(
    refusal({ frames, connectors: connectors.map((edge) => ({ ...edge, semantic: { kind: 'association' } })) }),
  ).toContain('compatible')
  const many = Array.from({ length: 1001 }, (_, i) => ({ ...plan, id: `b_many${i}` }))
  expect(refusal({ frames: many, connectors: [] })).toContain('at most 1000 frames')
  expect(refusal({ frames: many.slice(1), connectors: [] })).toBeUndefined()
  value(session.undo())
  expect(session.save()).toEqual(before)
})

/** A frame with a line that ends in an empty place, a bent line between two frames, and a line that stands alone. */
function lined() {
  const { session } = drawn(),
    look = { colour: '#d92d20', dash: 'dotted' } as const
  value(
    session.edit([
      { edit: 'lockFrame', id: 'b_b', locked: false },
      { edit: 'connectFrames', id: 'e_half', from: { id: 'b_a' }, to: { x: 20, y: 400 }, ...look },
      { edit: 'connectFrames', id: 'e_bent', from: { id: 'b_a' }, to: { id: 'b_b' }, bends: [{ x: 480, y: 300 }] },
      {
        edit: 'connectFrames',
        id: 'e_free',
        from: { x: 0, y: 10 },
        to: { x: 90, y: 30 },
        bends: [{ x: 40, y: 80 }],
        line: 'straight',
      },
    ]),
  )
  const { reader } = session
  if (reader === undefined) throw new Error('Closed')
  return { session, reader }
}
const linesIn = (session: ReturnType<typeof drawn>['session']) => describeBoard(session.reader as never).connectors

test('lines with an end on the board are copied with their frame, and one that stands alone when it is asked for', () => {
  const { session, reader } = lined()
  const ids = (...asked: string[]) => groupOf(reader, asked)?.connectors.map((edge) => edge.id)
  expect(ids('b_a')).toEqual(['e_half'])
  expect(ids('b_a', 'b_b')).toHaveLength(3)
  expect(ids('b_a', 'b_b')).not.toContain('e_free')
  expect(ids('e_free')).toEqual(['e_free'])
  expect(ids('e_bent')).toEqual([])
  expect(ids('e_half')).toEqual(['e_half'])
  expect(groupOf(reader, ['e_gone'])).toBeUndefined()
  const before = session.save()
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_a', 'b_b', 'e_free'], x: 1000, y: 1010 }]))
  // The line alone starts at 0, 10, further left and higher than any frame.
  const [half, bent, free] = linesIn(session).slice(5)
  expect(half).toMatchObject({ to: { x: 1020, y: 1400 }, colour: '#d92d20', dash: 'dotted' })
  expect(bent?.bends).toEqual([{ x: 1480, y: 1300 }])
  expect(free).toMatchObject({ from: { x: 1000, y: 1010 }, to: { x: 1090, y: 1030 }, bends: [{ x: 1040, y: 1080 }] })
  value(session.undo())
  expect(session.save()).toEqual(before)
  value(session.redo())
  const reopened = value(boards.open(value(session.save()), host))
  expect(reopened.reader?.edges.size).toBe(8)
})

test('lines can be copied without any frame, and nothing at all is refused', () => {
  const { session } = lined(),
    before = session.save()
  value(session.edit([{ edit: 'duplicateFrames', ids: ['e_free'], x: 5, y: 5 }]))
  expect(linesIn(session).at(-1)).toMatchObject({ from: { x: 5, y: 5 }, bends: [{ x: 45, y: 75 }] })
  value(session.undo())
  expect(session.save()).toEqual(before)
  expect(session.edit([{ edit: 'duplicateFrames', ids: ['e_bent'], x: 5, y: 5 }])).toMatchObject({ refused: 'invalid' })
  expect(session.edit([{ edit: 'insertFrames', frames: [], connectors: [], x: 0, y: 0 }])).toMatchObject({
    refused: 'invalid',
  })
})

test('a line with one end on a frame is copied without that frame, and comes loose where it touched it', () => {
  const { session } = lined(),
    half = linesIn(session).find((line) => String(line.id) === 'e_half')
  const lines = routes(session.reader as never)
  if (isRefusal(lines) || half === undefined) throw new Error('No lines')
  const start = lines.find((line) => String(line.id) === 'e_half')?.points[0]
  if (start === undefined) throw new Error('No start')
  const before = session.save()
  value(session.edit([{ edit: 'duplicateFrames', ids: ['e_half'], x: 1000, y: 1000 }]))
  const copy = linesIn(session).at(-1)
  if (copy === undefined || !('x' in copy.from) || !('x' in copy.to)) throw new Error('Not loose')
  expect(copy).toMatchObject({ colour: '#d92d20', dash: 'dotted' })
  expect([copy.to.x - copy.from.x, copy.to.y - copy.from.y]).toEqual([20 - start.x, 400 - start.y])
  expect(linesIn(session).find((line) => String(line.id) === 'e_half')).toEqual(half)
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('an agent gives the bends of a line as it reads them, and they come along to the new place', () => {
  const session = boards.create('New', host),
    frame = { parent: null, width: 100, height: 100, label: '', clip: true, locked: false }
  value(
    session.edit([
      {
        edit: 'insertFrames',
        frames: [
          { ...frame, id: 'b_1', x: 0, y: 0 },
          { ...frame, id: 'b_2', x: 400, y: 0 },
        ],
        connectors: [
          {
            id: 'e_1',
            from: { id: 'b_1', side: 'auto' },
            to: { id: 'b_2', side: 'auto' },
            label: '',
            bends: [{ x: 250, y: 200 }],
          },
        ],
        x: 1000,
        y: 0,
      },
    ]),
  )
  expect(linesIn(session)[0]?.bends).toEqual([{ x: 1250, y: 200 }])
})
