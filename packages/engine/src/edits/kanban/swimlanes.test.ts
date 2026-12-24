import { expect, test } from 'vitest'
import {
  type BoardEdit,
  board,
  boards,
  deletionOf,
  describeBoard,
  find,
  isRefusal,
  OpenArtifact,
  type Refusal,
  routes,
  scene,
} from '../../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample(direction: 'across' | 'down' = 'across') {
  let id = 0
  const host = {
    context: () => ({
      ids: { next: () => `x${++id}` },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  }
  const session = boards.create('Orders', host)
  const lanes = [
    { id: 'b_customer', title: 'Customer' },
    { id: 'b_sales', title: 'Sales' },
    { id: 'b_store', title: 'Store' },
  ]
  value(session.edit([{ edit: 'addSwimlanes', id: 'b_pool', x: 100, y: 50, title: 'Orders', direction, lanes }]))
  const reader = () => {
    if (session.reader === undefined) throw new Error('No board')
    return session.reader
  }
  const frame = (key: string) => {
    const found = scene(reader()).find((one) => one.id === key)
    if (found === undefined) throw new Error(`No ${key}`)
    return found
  }
  const place = (key: string) => {
    const { x, y, width, height } = frame(key)
    return [x, y, width, height]
  }
  const edit = (...edits: readonly BoardEdit[]) => session.edit(edits)
  /** Does it, and shows that undo and redo give the very same boards, also after saving. */
  const does = (...edits: readonly BoardEdit[]) => {
    const before = session.save()
    value(edit(...edits))
    const after = value(session.save())
    value(boards.open(after, host))
    value(session.undo())
    expect(session.save()).toEqual(before)
    value(session.redo())
    expect(session.save()).toEqual(after)
  }
  const step = (id: string, lane: string, x: number, y = 40, width = 140, height = 60) =>
    [
      { edit: 'addFrame', id, x: frame(lane).x + x, y: frame(lane).y + y, width, height, label: id.slice(2) },
      { edit: 'reparentFrame', id, parent: lane },
    ] as const
  return { reader, frame, place, edit, does, step }
}

const line = (from: string, to: string) =>
  ({ edit: 'connectFrames', from: { id: from, side: 'auto' }, to: { id: to, side: 'auto' }, label: '' }) as const

test('lanes across lie edge to edge below one another, and their frame is as large as all of them', () => {
  const { place } = sample()
  expect(place('b_pool')).toEqual([100, 50, 960, 480])
  expect(place('b_customer')).toEqual([100, 50, 960, 160])
  expect(place('b_sales')).toEqual([100, 210, 960, 160])
  expect(place('b_store')).toEqual([100, 370, 960, 160])
})

test('lanes down stand side by side', () => {
  const { place } = sample('down')
  expect(place('b_pool')).toEqual([100, 50, 780, 560])
  expect(place('b_sales')).toEqual([360, 50, 260, 560])
})

test('a new lane gets the length of the others and makes the frame larger', () => {
  const { does, place } = sample()
  does({ edit: 'addKanbanColumn', id: 'b_bank', kanban: 'b_pool', title: 'Bank', before: 'b_store' })
  expect(place('b_bank')).toEqual([100, 370, 960, 160])
  expect(place('b_store')).toEqual([100, 530, 960, 160])
  expect(place('b_pool')).toEqual([100, 50, 960, 640])
})

test('a lane moves with the steps in it', () => {
  const { does, place, step } = sample()
  does(...step('b_pay', 'b_store', 200))
  expect(place('b_pay')).toEqual([300, 410, 140, 60])
  does({ edit: 'moveKanbanColumn', id: 'b_store', before: 'b_customer' })
  expect(place('b_store')).toEqual([100, 50, 960, 160])
  expect(place('b_customer')).toEqual([100, 210, 960, 160])
  expect(place('b_pay')).toEqual([300, 90, 140, 60])
})

test('a larger lane moves the ones after it, and all lanes get the same length', () => {
  const { does, place } = sample()
  does({ edit: 'sizeLane', id: 'b_customer', width: 1200, height: 260 })
  expect(place('b_customer')).toEqual([100, 50, 1200, 260])
  expect(place('b_sales')).toEqual([100, 310, 1200, 160])
  expect(place('b_pool')).toEqual([100, 50, 1200, 580])
  does({ edit: 'sizeLane', id: 'b_pool', height: 700 })
  expect(place('b_store')).toEqual([100, 470, 1200, 280])
})

test('a lane never gets smaller than what is in it', () => {
  const { edit, does, step, place } = sample()
  does(...step('b_pay', 'b_sales', 700, 80))
  expect(edit({ edit: 'sizeLane', id: 'b_sales', height: 100 })).toMatchObject({
    refused: 'invalid',
    message: expect.stringContaining('840 x 140'),
  })
  expect(edit({ edit: 'sizeLane', id: 'b_customer', width: 500 })).toHaveProperty('refused', 'invalid')
  does({ edit: 'sizeLane', id: 'b_sales', height: 140 })
  expect(place('b_store')).toEqual([100, 350, 960, 160])
})

test('a deleted lane leaves no gap', () => {
  const { reader, does, step, place } = sample()
  does(...step('b_pay', 'b_sales', 200))
  does(...deletionOf(reader(), 'b_sales'))
  expect(place('b_store')).toEqual([100, 210, 960, 160])
  expect(place('b_pool')).toEqual([100, 50, 960, 320])
  expect(scene(reader()).some(({ id }) => String(id) === 'b_pay')).toBe(false)
})

test('tidying a flow keeps every step in its lane, and lanes grow where they have to', () => {
  const { does, step, frame, place } = sample()
  does(
    ...[...step('b_ask', 'b_customer', 700), ...step('b_check', 'b_sales', 200), ...step('b_price', 'b_sales', 200)],
    ...[...step('b_offer', 'b_sales', 200), ...step('b_send', 'b_store', 130)],
    ...[line('b_ask', 'b_check'), line('b_ask', 'b_price'), line('b_ask', 'b_offer')],
    ...[line('b_check', 'b_send'), line('b_price', 'b_send')],
  )
  does({ edit: 'layoutFrames', ids: ['b_pool'], layout: 'flow' })
  const lanes = { b_ask: 'b_customer', b_check: 'b_sales', b_price: 'b_sales', b_offer: 'b_sales', b_send: 'b_store' }
  for (const [id, lane] of Object.entries(lanes)) {
    const [one, home] = [frame(id), frame(lane)]
    expect(one.parent).toBe(lane)
    expect(one.x).toBeGreaterThanOrEqual(home.x + 120)
    expect(one.x + one.width).toBeLessThanOrEqual(home.x + home.width)
    expect(one.y).toBeGreaterThanOrEqual(home.y)
    expect(one.y + one.height).toBeLessThanOrEqual(home.y + home.height)
  }
  expect(frame('b_ask').x).toBeLessThan(frame('b_check').x)
  expect(frame('b_check').x).toBeLessThan(frame('b_send').x)
  expect(frame('b_sales').height).toBe(300)
  expect(place('b_store')).toEqual([100, 510, 960, 160])
  expect(frame('b_pool').height).toBe(620)
})

test('a flow through lanes that stand side by side goes down, and the lanes get longer', () => {
  const { does, step, frame } = sample('down')
  const ids = Array.from({ length: 8 }, (_, i) => `b_s${i}`)
  does(
    ...ids.flatMap((id, i) => step(id, i % 2 === 0 ? 'b_customer' : 'b_sales', 20)),
    ...ids.slice(1).map((id, i) => line(`b_s${i}`, id)),
  )
  does({ edit: 'layoutFrames', ids: ['b_customer', 'b_sales'], layout: 'flow' })
  const tops = ids.map((id) => frame(id).y)
  expect(tops).toEqual([...tops].sort((a, b) => a - b))
  expect(frame('b_store').height).toBe(frame('b_customer').height)
  expect(frame('b_s7').y + 60).toBeLessThanOrEqual(frame('b_sales').y + frame('b_sales').height)
  expect(frame('b_s0').y).toBeGreaterThanOrEqual(frame('b_customer').y + 40)
  expect(ids.map((id) => frame(id).parent)).toEqual(ids.map((_, i) => (i % 2 === 0 ? 'b_customer' : 'b_sales')))
})

test('a line goes across the lanes between two steps, and not over the name of any lane', () => {
  const { reader, does, step } = sample()
  const ways = () => value(routes(reader())).map(({ points }) => points.map(({ x }) => x))
  does(...step('b_a', 'b_store', 200), ...step('b_b', 'b_customer', 500), line('b_a', 'b_b'))
  expect(Math.min(...(ways()[0] ?? []))).toBeGreaterThanOrEqual(300)
  // The way back is shorter over the names on the left.
  does(...step('b_c', 'b_store', 150), {
    ...line('b_b', 'b_c'),
    from: { id: 'b_b', side: 'left' },
    to: { id: 'b_c', side: 'left' },
  })
  expect(Math.min(...(ways()[1] ?? []))).toBeGreaterThanOrEqual(220)
})

test('lanes and the frame around them stand straight, and flipping leaves them as they are', () => {
  const { edit, does, step, place } = sample()
  for (const id of ['b_pool', 'b_sales'])
    expect(edit({ edit: 'restyleFrames', ids: [id], set: { degrees: 20 } })).toHaveProperty('refused', 'invalid')
  does(...step('b_pay', 'b_sales', 130), {
    edit: 'addFrame',
    id: 'b_note',
    x: 2000,
    y: 0,
    width: 100,
    height: 100,
    label: '',
  })
  does({ edit: 'flipFrames', ids: ['b_pool', 'b_note'], axis: 'x' })
  const [pool = 0, pay = 0, sales = 0] = [place('b_pool')[0], place('b_pay')[0], place('b_sales')[0]]
  expect([pool, pay - sales]).toEqual([1140, 130])
})

test('a lane stays a lane', () => {
  const { edit } = sample()
  expect(edit({ edit: 'convertFrames', ids: ['b_pool'], to: 'note' })).toHaveProperty('refused', 'invalid')
  expect(edit({ edit: 'convertFrames', ids: ['b_sales'], to: 'ellipse' })).toHaveProperty('refused', 'invalid')
  expect(edit({ edit: 'restyleFrames', ids: ['b_sales'], set: { preset: 'diamond' } })).toHaveProperty(
    'refused',
    'invalid',
  )
})

test('an agent reads which way the lanes lie, and search finds a lane by its name', () => {
  const { reader, does } = sample('down')
  does({ edit: 'renameFrame', id: 'b_sales', label: 'Sales team' })
  expect(JSON.stringify(describeBoard(reader()))).toContain('"lane":"down"')
  expect(find(reader(), { text: 'sales team' }).map(({ on }) => on)).toEqual(['b_sales'])
})

test('a tidying saved before there were swimlanes opens and replays, and nothing is saved about lanes', () => {
  const host = {
      context: () => ({
        ids: { next: () => 'x' },
        author: 'u_1',
        now: '2026-01-01T00:00:00Z',
        upload: () => undefined,
      }),
    },
    before = boards.create('Old', host)
  const at = { y: 0, width: 160, height: 80, clip: false, label: '' }
  value(before.edit([{ edit: 'addFrame', id: 'b_a', x: 0, ...at }]))
  const file = new OpenArtifact(board, value(before.save()))
  file.replay({
    edits: [
      {
        edit: 'layoutFrames',
        version: 1,
        recorded: { moves: [{ id: 'b_a', before: { x: 0, y: 0 }, after: { x: 240, y: 40 } }], edges: [] },
      },
    ],
    results: undefined,
  })
  const saved = file.save()
  expect(new TextDecoder().decode(saved)).not.toMatch(/lane|rooms/)
  const again = value(boards.open(saved, host))
  expect(scene(value(again.reader))).toMatchObject([{ id: 'b_a', x: 240, y: 40 }])
})
