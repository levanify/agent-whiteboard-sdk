import { board as boardType } from '@agent-whiteboard/engine'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, test } from 'vitest'
import { box, Copy, closing, origin, pngSize, withKeys } from './bench.testing.ts'
import { type Said, said } from './crew.ts'
import { Looks } from './looks.testing.ts'

test('an agent draws a process, looks at it, checks it and puts right what is wrong', { timeout: 60_000 }, async () => {
  const { app, bob, board, keyOf } = await withKeys('editor')
  const key = await keyOf(bob, true)
  const client = new Client({ name: 'test-agent', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      fetch: async (url, init) => app.request(url.toString(), init),
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  )
  closing.push(() => void client.close())
  const call = async (name: string, input: Record<string, unknown>): Promise<Said> => {
    const { content, isError } = (await client.callTool({ name, arguments: input })) as Said
    if (isError) throw new Error(content[0].text)
    const text = content.find((one: Said) => one.type === 'text').text
    return { ...JSON.parse(text), picture: content.find((one: Said) => one.type === 'image') }
  }
  const lane = (id: string, y: number) => ({ ...box, id, y, width: 1_200, height: 160, label: '' })
  const step = (id: string, label: string, x: number, y: number, parent: string) => [
    { ...box, id, label, x, y, width: 150, height: 60 },
    { edit: 'reparentFrame', id, parent },
  ]
  const arrow = (from: string, to: string) => ({
    edit: 'connectFrames',
    from: { id: from, side: 'right' },
    to: { id: to, side: 'left' },
    label: '',
  })
  // What Agent Kit goes by: docs/product-contract.md there.
  const forKit = async (name: string, input: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: input }))._meta?.['kit']
  const { tools } = await client.listTools()
  expect(tools.find(({ name }) => name === 'list_boards')?._meta?.['kit']).toEqual({
    v: 1,
    actionVersion: 1,
    retry: 'read',
    home: { search: 'text' },
  })
  expect(tools.find(({ name }) => name === 'edit_board')?._meta?.['kit']).toEqual({
    v: 1,
    actionVersion: 1,
    retry: 'key',
  })
  expect(tools.find(({ name }) => name === 'trash_board')?._meta).toBeUndefined()
  expect(await forKit('list_boards', {})).toMatchObject({
    items: [{ id: board, type: 'board', at: expect.any(String), open: { tool: 'read_board', arguments: { board } } }],
  })
  expect(await forKit('edit_board', { board, revision: 0, says: 'x', edits: [{ edit: 'noSuchEdit' }] })).toEqual({
    refused: 'request',
  })
  expect(await forKit('read_board', { board: 'a_notmine' })).toBeUndefined()
  const hidden = await client.callTool({ name: 'read_object', arguments: { board, object: 'missing' } })
  expect(hidden.isError).toBe(true)
  expect(hidden.structuredContent).toMatchObject({ refused: 'not_there' })
  const { made } = await call('edit_board', {
    board,
    revision: 0,
    says: 'Draw the order process',
    edits: [
      lane('b_sales', 0),
      lane('b_store', 160),
      ...step('b_order', 'Take the order', 40, 50, 'b_sales'),
      ...step('b_credit', 'Check the credit', 100, 60, 'b_sales'),
      ...step('b_pick', 'Pick the goods', 500, 210, 'b_store'),
      arrow('b_order', 'b_credit'),
      arrow('b_credit', 'b_pick'),
    ],
  })
  expect(made).toHaveLength(7)
  const { picture, ...about } = await call('look_at_board', { board, size: 600 })
  expect(picture.mimeType).toBe('image/png')
  expect(pngSize(Buffer.from(picture.data, 'base64'))).toEqual([600, about.height])
  expect(about).toMatchObject({ region: { x: -24, y: -24, width: 1_248, height: 368 }, revision: 1 })

  const { findings, revision } = await call('check_board', { board })
  expect(findings).toMatchObject([{ fault: 'overlap', ids: ['b_credit', 'b_order'] }])
  await call('edit_board', { board, revision, says: 'Fix it', edits: findings.flatMap((one: Said) => one.fix) })
  expect((await call('check_board', { board })).findings.filter((one: Said) => one.fault === 'overlap')).toEqual([])
  const steps = { edit: 'layoutFrames', ids: ['b_order', 'b_credit', 'b_pick'], layout: 'flow' }
  const { change } = await call('edit_board', { board, revision: 2, says: 'Lay it out', edits: [steps] })
  expect(await call('check_board', { board })).toMatchObject({ findings: [], count: 0, revision: 3 })
  const seen = async () => (await call('read_board', { board, ids: ['b_order', 'b_credit', 'b_pick'] })).frames
  const after = await seen()
  expect(await call('undo_change', { board, change, changeId: 'S4undo' })).toMatchObject({ change: expect.any(String) })
  expect(await seen()).not.toEqual(after)
})

test('a picture over HTTP shows the region or the frames asked for, and is never larger than allowed', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  await (await Copy.open(ann, board)).edit({ ...box, id: 'b_left' }, { ...box, id: 'b_far', x: 3_000 })
  const look = (query: string) => send(key, 'GET', `/boards/${board}/picture${query}`)
  const whole = await look('')
  expect(whole.headers.get('Content-Type')).toBe('image/png')
  expect(pngSize(new Uint8Array(await whole.arrayBuffer()))[0]).toBe(1_400)
  const some = await look(`?ids=${encodeURIComponent('["b_far"]')}&size=300`)
  const { region, width } = JSON.parse(some.headers.get('Board-Picture') ?? '')
  expect({ region, width }).toEqual({ region: { x: 2_976, y: -24, width: 248, height: 148 }, width: 300 })
  const part = await look(`?region=${encodeURIComponent('{"x":0,"y":0,"width":100,"height":50}')}&size=2400`)
  // Never more than twice its own size.
  expect(pngSize(new Uint8Array(await part.arrayBuffer()))).toEqual([200, 100])
  expect((await look('?size=9000')).status).toBe(400)
  expect((await look(`?ids=${encodeURIComponent('["b_none"]')}`)).status).toBe(404)
  const both = `?ids=${encodeURIComponent('["b_far"]')}&region=${encodeURIComponent('{"x":0,"y":0,"width":9,"height":9}')}`
  expect((await look(both)).status).toBe(400)
  const described = await said(await send(key, 'GET', '/openapi.json'))
  expect(Object.keys(described.paths['/boards/{board}/picture'].get.responses[200].content)).toEqual(['image/png'])
})

test('an agent sees, checks and lays out only what its person may', async () => {
  const { app, ann, bob, board, keyOf, send } = await withKeys('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit({ ...box, id: 'b_one' }, { ...box, id: 'b_two', x: 50 })
  const viewer = await keyOf(bob, true),
    reader = await keyOf(ann, false),
    path = `/boards/${board}`
  const lay = (key: string) =>
    send(key, 'POST', `${path}/edits`, {
      revision: 1,
      says: 'Tidy up',
      edits: [{ edit: 'layoutFrames', ids: ['b_one', 'b_two'], layout: 'grid' }],
    })
  for (const key of [viewer, reader]) {
    expect((await send(key, 'GET', `${path}/picture`)).status).toBe(200)
    expect((await said(await send(key, 'GET', `${path}/check`))).count).toBe(1)
    expect((await lay(key)).status).toBe(403)
  }
  const secret = (await ann.send('POST', '/api/boards', { title: 'Secret' })).body.id
  const answers = async (key: string, id: string) =>
    Promise.all(
      ['picture', 'check'].map(async (what) => {
        const reply = await send(key, 'GET', `/boards/${id}/${what}`)
        return [reply.status, await reply.text()]
      }),
    )
  // A board of others looks the same as one that does not exist.
  expect(await answers(viewer, secret)).toEqual(await answers(viewer, 'a_none'))
  expect((await answers(viewer, secret)).map(([status]) => status)).toEqual([404, 404])
  await ann.share(board, bob, null)
  expect((await answers(viewer, board)).map(([status]) => status)).toEqual([404, 404])
  expect((await app.request(`/v1${path}/picture`, { headers: { Cookie: ann.cookie } })).status).toBe(401)
  expect((await mine.edit({ edit: 'moveFrame', id: 'b_two', x: 300, y: 0 })).status).toBe(200)
})

test('a picture that takes too long is given up, and the next one is made', async () => {
  const looks = new Looks(1)
  const empty = boardType.empty('Plan')
  try {
    expect(await looks.picture('u_1', { board: () => empty, size: 200 })).toMatchObject({ refused: 'too_large' })
  } finally {
    looks.close()
  }
  const patient = new Looks()
  try {
    const all = await Promise.all(
      Array.from({ length: 5 }, () => patient.picture('u_1', { board: () => empty, size: 200 })),
    )
    expect(all.map((one) => ('png' in one ? 'png' : one.refused)).sort()).toEqual([
      'png',
      'png',
      'png',
      'too_many',
      'too_many',
    ])
    expect(await patient.picture('u_1', { board: () => new Uint8Array([1, 2]), size: 200 })).toMatchObject({
      refused: 'unsupported',
    })
    expect(await patient.picture('u_1', { board: () => empty, size: 200 })).toHaveProperty('png')
  } finally {
    patient.close()
  }
})

test('people take turns, however many pictures one of them asks for', async () => {
  const looks = new Looks(),
    done: string[] = []
  const ask = async (person: string, name: string) => {
    const found = await looks.check(person, { board: () => boardType.empty('Plan') })
    done.push('refused' in found ? `${name} ${found.refused}` : name)
  }
  try {
    await Promise.all([
      ...['a1', 'a2', 'a3', 'a4'].map((name) => ask('u_a', name)),
      ...['b1', 'b2'].map((name) => ask('u_b', name)),
      ask('u_c', 'c1'),
    ])
    expect(done).toEqual(['a4 too_many', 'a1', 'b1', 'c1', 'a2', 'b2', 'a3'])
  } finally {
    looks.close()
  }
})

test('changes of others do not wait for the picture of a large board', { timeout: 60_000 }, async () => {
  const { ann, bob, board, keyOf, send } = await withKeys('editor')
  const mine = await Copy.open(ann, board)
  for (let part = 0; part < 4; part++)
    await mine.edit(
      ...Array.from({ length: 1_000 }, (_, i) => ({
        ...box,
        id: `b_f${part}x${i}`,
        x: (i % 50) * 240,
        y: (part * 20 + Math.floor(i / 50)) * 160,
      })),
    )
  const other = (await bob.send('POST', '/api/boards', { title: 'Mine' })).body.id,
    copy = await Copy.open(bob, other),
    key = await keyOf(ann, false)
  let isBusy = true
  const pictures = Promise.all(
    ['picture', 'svg', 'check'].map(async (what) => (await send(key, 'GET', `/boards/${board}/${what}`)).status),
  ).finally(() => {
    isBusy = false
  })
  let count = 0
  while (isBusy) {
    expect((await copy.edit({ ...box, id: `b_n${count}` })).status).toBe(200)
    count++
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  expect(await pictures).toEqual([200, 200, 200])
  // If the server drew them itself, one change at most would come between two of them.
  expect(count).toBeGreaterThan(10)
})

test('a picture shows other scripts and emoji, and says for which letters it has boxes', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, false),
    mine = await Copy.open(ann, board)
  const about = async () =>
    JSON.parse((await send(key, 'GET', `/boards/${board}/picture`)).headers.get('Board-Picture') ?? '')
  await mine.edit({ ...box, id: 'b_plain', label: 'Caf\u00e9 \u20ac5 \u2713' })
  expect(await about()).not.toHaveProperty('warning')
  await mine.edit({ ...box, id: 'b_tea', x: 300, label: 'Tea \u8336 \u{1f680}' })
  expect(await about()).not.toHaveProperty('warning')
  await mine.edit({ ...box, id: 'b_rare', x: 600, label: '\u8336 \u{20bb7}' })
  expect((await about()).warning).toMatch(/lack \u{20bb7}, so they show as empty boxes/u)
})
