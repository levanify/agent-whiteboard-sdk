import { expect, test } from 'vitest'
import { box, Copy, shared, withKeys } from './bench.testing.ts'
import { type Reply, type Said, said } from './crew.ts'

test('an agent works through its key, is named, and is held to the same rules', async () => {
  const { app, ann, bob, board } = await shared()
  const key = bob.allow('Claude')
  const reading = bob.allow('Reader', false)
  const call = async (name: string, input: object, token = key) => {
    const response = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }),
    })
    const { result } = await said(response)
    return { failed: result.isError === true, text: result.content[0].text as string }
  }
  expect((await app.request('/mcp', { method: 'POST' })).status).toBe(401)
  const { revision, mayEdit } = JSON.parse((await call('read_board', { board })).text)
  expect(mayEdit).toBe(true)
  const done = await call('edit_board', { board, revision, says: 'Start a plan', edits: [box, { edit: 'nonsense' }] })
  expect(done).toMatchObject({ failed: true })
  const { made } = JSON.parse((await call('edit_board', { board, revision, says: 'Start a plan', edits: [box] })).text)
  expect((await ann.send('GET', `/api/boards/${board}/history`)).body.changes).toMatchObject([
    { byName: 'Claude for bob', via: 'agent', says: 'Start a plan' },
  ])
  await (await Copy.open(ann, board)).edit({ edit: 'renameFrame', id: made[0], label: 'By Ann' })
  const over = await call('edit_board', {
    board,
    revision: 1,
    says: 'Rename',
    edits: [{ edit: 'renameFrame', id: made[0], label: 'Mine' }],
  })
  expect(over).toMatchObject({ failed: true })
  expect(over.text).toContain('ann changed this')
  expect((await call('edit_board', { board, revision: 2, says: 'More', edits: [box] }, reading)).text).toContain(
    'reading only',
  )
  expect((await call('export_file', { board, format: 'svg' })).text).toContain('By Ann')
  const formula = { edit: 'addFormula', source: '\\sqrt{x}', x: 0, y: 300 }
  const dressed = [{ edit: 'setTheme', theme: 'forest' }, formula, { edit: 'flipFrames', ids: [made[0]], axis: 'x' }]
  const same = await call('edit_board', { board, revision: 2, says: 'Look', edits: dressed })
  expect(same.text).toContain('looks the same when it is flipped')
  const look = await call('edit_board', { board, revision: 2, says: 'Look', edits: dressed.slice(0, 2) })
  expect(look.failed).toBe(false)
  expect(JSON.parse((await call('read_board', { board })).text)).toMatchObject({
    theme: { name: 'Forest' },
    frames: [{ label: 'By Ann' }, { formula: '\\sqrt{x}' }],
  })
  expect(JSON.parse((await call('list_edits', { names: ['addFrame'] })).text).edits[0].input.properties).toHaveProperty(
    'width',
  )
  const some = JSON.parse((await call('list_edits', { names: ['addSection', 'addFrame'] })).text)
  expect(some).toMatchObject({ edits: [{ edit: 'addFrame' }], unknown: ['addSection'] })
  expect((await call('list_edits', { names: ['addSection'] })).text).toContain('There is no edit addSection')
  const direct = await app.request('/api/boards', { headers: { Authorization: `Bearer ${key}` } })
  expect(direct.status).toBe(401)
})

test('an agent writes a formula, reads what it gives and takes the table as a CSV file', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(`/v1/boards/${board}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
  const columns = ['City', 'Orders'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 90 })),
    rows = [
      { id: 'r_1', height: 24, cells: ['East', 12] },
      { id: 'r_2', height: 24, cells: ['West', 30] },
      { id: 'r_3', height: 24, cells: ['Total', '=SUM(B1:B2)'] },
      { id: 'r_4', height: 24, cells: ['Share', '=B1/B9'] },
    ]
  const edits = [
    { ...box, id: 'b_t', label: 'Orders' },
    { edit: 'setBoardTable', id: 'b_t', columns, rows },
  ]
  expect((await send('POST', '/edits', { revision: 0, says: 'Add orders', edits })).status).toBe(200)
  const { frames } = (await send('GET', '')).body
  expect(frames[0].table.rows.map(({ cells }: { cells: unknown[] }) => cells[1])).toEqual([
    12,
    30,
    { formula: '=SUM(B1:B2)', value: 42 },
    { formula: '=B1/B9', fault: 'No cell B9' },
  ])
  const file = (await send('POST', '/file', { format: 'csv' })).body
  expect(file).toMatchObject({
    text: 'City,Orders\r\nEast,12\r\nWest,30\r\nTotal,42\r\nShare,No cell B9\r\n',
    leftOut: ['Formulas. The file has their results'],
  })
  const second = { ...box, id: 'b_u', x: 900 }
  await send('POST', '/edits', { revision: 1, says: 'One more', edits: [second, { ...edits[1], id: 'b_u' }] })
  expect((await send('POST', '/file', { format: 'csv' })).body.message).toContain('Choose one table')
  expect((await send('POST', '/file', { format: 'csv', ids: ['b_u'] })).status).toBe(200)
  const section = [
    { ...box, id: 'b_s', x: 880, y: -40, width: 400, height: 400, label: 'Numbers' },
    { edit: 'reparentFrame', id: 'b_u', parent: 'b_s' },
  ]
  expect((await send('POST', '/edits', { revision: 2, says: 'Put it in a section', edits: section })).status).toBe(200)
  expect((await send('POST', '/file', { format: 'csv', ids: ['b_s'] })).body.text).toContain('East,12')
})

test('a refused agent hears what to do next, and a reply that got lost can be asked for again', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    path = `/boards/${board}`
  const post = async (body: object) =>
    (await (await send(key, 'POST', `${path}/edits`, { says: 'Try', ...body })).json()) as Record<string, unknown>
  const first = { revision: 0, changeId: 'first-change', says: 'Draw', edits: [{ ...box, id: 'b_1' }] }
  const done = await post(first)
  expect(done).toMatchObject({ revision: 1, made: ['b_1'] })
  expect(await post(first)).toEqual(done)
  const said = async (body: object) => String((await post(body))['message'])
  expect(await said({ ...first, says: 'Something else' })).toContain('Give each change an ID of its own')
  expect(await said({ revision: 7, edits: [box] })).toContain('is at revision 1')

  const at1 = (edit: object) => said({ revision: 1, edits: [edit] })
  expect(await at1({ ...box, text: 'Plan' })).toBe(
    '"text" is not known. It takes id, x, y, width, height, label, clip, preset, parent',
  )
  expect(await at1({ edit: 'restyleFrames', ids: ['b_1'], set: { fill: 'red' } })).toMatch(/^fill .*#ffdd66/)
  expect(await post({ revision: 1, edits: [{ edit: 'moveFrame', id: 'b_1', x: 9, y: 9 }] })).toHaveProperty(
    'revision',
    2,
  )
  expect(await at1({ edit: 'moveFrame', id: 'b_1', x: 0, y: 0 })).toMatch(/changed this in the meantime.*read_board/)
  const undone = await send(key, 'POST', `${path}/undo`, { change: 'h_nothing' })
  expect(((await undone.json()) as { message: string }).message).toContain('board_history')
})

test('a template or an import that is sent again tells what is on the board, and another one is refused', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const post = async (path: string, body: object) =>
    (await (await send(key, 'POST', `/boards/${board}/${path}`, body)).json()) as { made: string[]; message?: string }
  const frames = async () =>
    ((await (await send(key, 'GET', `/boards/${board}`)).json()) as { frames: { id: string }[] }).frames.map(
      ({ id }) => id,
    )
  const template = { revision: 0, template: 'org-chart', changeId: 'my-template' },
    table = { kind: 'table', source: 'City,Trips\nRome,3', changeId: 'my-table' }
  const first = await post('templates', template)
  expect(await post('templates', template)).toEqual(first)
  expect(first.made).toEqual(expect.arrayContaining(await frames()))
  const second = await post('imports', table)
  expect(await post('imports', table)).toEqual(second)
  expect(await frames()).toEqual(expect.arrayContaining(second.made))
  const other = 'Give each change an ID of its own'
  expect((await post('templates', { ...template, template: 'swot' })).message).toContain(other)
  expect((await post('imports', { ...table, source: 'City,Trips\nOslo,4' })).message).toContain(other)
})

test('an agent hears what of a Mermaid text is not drawn, and deletes a lane with all that is in it', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const edit = async (revision: number, ...edits: object[]) => {
    const reply = await send(key, 'POST', `/boards/${board}/edits`, { revision, says: 'Try', edits })
    return (await reply.json()) as { revision?: number; message?: string; leftOut?: string[] }
  }
  const draw = (source: string) => ({ edit: 'importDiagram', x: 0, y: 0, source })
  const first = await edit(0, draw('flowchart TD; A --> B; A --> A'))
  expect(first.leftOut).toEqual([expect.stringContaining('The arrow from “A” to itself')])
  expect(await edit(1, draw('flowchart TD; C --> D'))).not.toHaveProperty('leftOut')
  const lanes = [
    { id: 'b_l1', title: 'Shop' },
    { id: 'b_l2', title: 'Bank' },
  ]
  const made = await edit(
    2,
    { edit: 'addSwimlanes', id: 'b_flow', x: 2000, y: 0, title: 'Returns', lanes },
    { ...box, id: 'b_step', x: 2200, y: 40, parent: 'b_l1' },
  )
  expect(made.message).toBeUndefined()
  expect((await edit(3, { edit: 'deleteFrame', id: 'b_l1' })).message).toContain('deleteFrames')
  expect((await edit(3, { edit: 'deleteFrames', ids: ['b_l1'] })).revision).toBe(4)
})

test('an agent hears at once that a formula has no result, and how cells and columns are named', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  let revision = 0
  const edit = async (...edits: object[]) => {
    const reply = await send(key, 'POST', `/boards/${board}/edits`, { revision, says: 'Try', edits })
    const said = (await reply.json()) as { revision?: number; message?: string; noResult?: string[]; hint?: string }
    revision = said.revision ?? revision
    return said
  }
  const cell = (value: string) => ({ edit: 'setBoardCell', id: 'b_t', row: 'r_2', column: 'c_n', value })
  const table = {
    ...{ edit: 'setBoardTable', id: 'b_t' },
    columns: [
      { id: 'c_city', label: 'City', width: 90 },
      { id: 'c_n', label: 'Trips', width: 90 },
    ],
    rows: [
      { id: 'r_1', height: 24, cells: ['Rome', 3] },
      { id: 'r_2', height: 24, cells: ['All', '=SUM(B1:B1)'] },
    ],
  }
  expect(await edit({ ...box, id: 'b_t' }, table)).not.toHaveProperty('noResult')
  const wrong = await edit(cell('=SUM(c_n)'))
  expect(wrong.noResult).toEqual(['r_2/c_n in b_t: What is C_N?'])
  expect(wrong.hint).toMatch(/B1:B3.*SUM, AVERAGE.*CONCAT/)
  expect((await edit(cell('=MEDIAN(B1:B1)'))).noResult).toEqual(['r_2/c_n in b_t: No function MEDIAN'])
  // Only what an edit was about is worth telling again.
  expect(await edit({ ...box, x: 900 })).not.toHaveProperty('noResult')
  expect((await edit({ edit: 'sortBoardRows', id: 'b_t', column: 'Trips' })).message).toBe(
    'This table has no such row or column. Read it again for the IDs. The columns of b_t are c_city (City), c_n (Trips) and its rows r_1, r_2',
  )
  expect((await edit({ edit: 'mergeBoardCells', id: 'b_t', from: 'A1', to: 'B1' })).message).toContain(
    'For example {"edit":"mergeBoardCells","id":"b_1","from":{"row":"r_1","column":"c_1"}',
  )
})

test('arrows that lie on each other are found, also when only their frames or that part of the board is asked about', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    ends = (from: string, to: string, sides: string[]) => ({
      ...{ edit: 'connectFrames', from: { id: from, side: sides[0] }, to: { id: to, side: sides[1] } },
    })
  const edits = [
    { ...box, id: 'b_1' },
    { ...box, id: 'b_2', x: 600 },
    { ...box, id: 'b_3', x: 1_200 },
    ends('b_1', 'b_2', ['right', 'left']),
    ends('b_2', 'b_1', ['left', 'right']),
  ]
  await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Draw', edits })
  const count = async (query: string) =>
    ((await (await send(key, 'GET', `/boards/${board}/check${query}`)).json()) as { count: number }).count
  const about = (value: unknown) => encodeURIComponent(JSON.stringify(value))
  expect(await count('')).toBe(1)
  expect(await count(`?ids=${about(['b_1'])}`)).toBe(1)
  expect(await count(`?region=${about({ x: 550, y: 0, width: 200, height: 100 })}`)).toBe(1)
  expect(await count(`?ids=${about(['b_3'])}`)).toBe(0)
})

test('a tag that is a number is still a tag over plain HTTP', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true),
    tag = { edit: 'tagFrames', ids: ['b_1'], add: [{ name: '2026' }] }
  await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Tag', edits: [{ ...box, id: 'b_1' }, tag] })
  expect(await (await send(key, 'GET', `/boards/${board}?tag=2026`)).json()).toMatchObject({ frames: [{ id: 'b_1' }] })
})

test('a program does the same over plain HTTP', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
  const batch = {
    revision: 0,
    says: 'Draw two steps',
    changeId: 'my-first-change',
    edits: [
      { ...box, id: 'b_first', label: 'First' },
      { ...box, id: 'b_second', label: 'Second', x: 400 },
      {
        edit: 'connectFrames',
        from: { id: 'b_first', side: 'right' },
        to: { id: 'b_second', side: 'left' },
        label: 'then',
      },
    ],
  }
  const done = await send('POST', `/boards/${board}/edits`, batch)
  expect(done.body.made).toEqual(['b_first', 'b_second', expect.stringMatching(/^e_/)])
  expect((await send('POST', `/boards/${board}/edits`, batch)).body.change).toBe(done.body.change)
  const read = await send(
    'GET',
    `/boards/${board}?region=${encodeURIComponent('{"x":300,"y":0,"width":200,"height":50}')}`,
  )
  expect(read.body).toMatchObject({ revision: 1, frames: [{ id: 'b_second' }], connectors: [{ label: 'then' }] })
  expect(
    (await send('POST', `/boards/${board}/edits`, { ...batch, changeId: 'another-change', edits: [] })).status,
  ).toBe(400)
  const picture = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const { upload } = (await send('POST', '/uploads', { data: picture.toString('base64') })).body
  const pasted = {
    revision: 1,
    says: 'Add a picture',
    edits: [{ edit: 'insertPicture', upload, label: 'Dot', x: 0, y: 300, width: 50 }],
  }
  expect((await send('POST', `/boards/${board}/edits`, pasted)).status).toBe(200)
  expect((await send('GET', `/boards/${board}/svg`)).body.svg).toContain('data:image/png')
  expect((await send('POST', `/boards/${board}/undo`, { change: done.body.change })).status).toBe(200)
  // An action without fields needs no body.
  expect((await send('POST', `/boards/${board}/private-notes`)).status).toBe(200)
  expect((await send('POST', `/boards/${board}/title`)).body.message).toContain('title')
  // The cookie of a browser is not enough, so a page elsewhere cannot use it.
  expect((await ann.send('GET', '/v1/boards')).status).toBe(401)
  const described = (await send('GET', '/openapi.json')).body
  expect(Object.keys(described.paths)).toContain('/boards/{board}/edits')
})

test('a program draws a line that is not on any frame, reads it and sees it in the picture', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown) =>
    (
      await app.request(`/v1/boards/${board}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).json()
  const line = { id: 'e_loose', from: { x: 0, y: 0 }, to: { x: 500, y: 0 }, bends: [{ x: 250, y: 120 }] }
  await send('POST', '/edits', { revision: 0, says: 'Draw', edits: [{ edit: 'connectFrames', ...line, width: 4 }] })
  expect((await send('GET', '')).connectors).toMatchObject([{ ...line, width: 4 }])
  const [, width, height] = /viewBox="0 0 (\S+) (\S+)"/.exec((await send('GET', '/svg')).svg) ?? []
  expect(Number(width)).toBeGreaterThan(500)
  expect(Number(height)).toBeGreaterThan(120)
})

/** The size that a PNG says it has. */
test('an agent hears which edit of a batch was refused, and what it named that is not there', async () => {
  const { ann, board, keyOf, send } = await withKeys('editor')
  const key = await keyOf(ann, true)
  const batch = async (...edits: object[]) =>
    (await (await send(key, 'POST', `/boards/${board}/edits`, { revision: 0, says: 'Try', edits })).json()) as {
      message: string
    }
  const kanban = {
      edit: 'addKanban',
      x: 0,
      y: 0,
      title: 'Launch',
      columns: ['To do', { id: 'b_done', title: 'Done' }],
    },
    card = { edit: 'addCard', id: 'b_card', title: 'Test it' }
  expect(
    (await batch(kanban, { ...card, column: 'b_done' }, { ...card, id: 'b_two', column: 'b_doing' })).message,
  ).toBe('Edit 3 of 3, addCard: Choose an existing frame. This board has no b_doing')
  expect((await batch({ edit: 'moveFrames', ids: ['b_1'] })).message).toBe(
    'There is no edit moveFrames. Did you mean moveFrame? list_edits shows them all',
  )
  expect((await batch({ edit: 'addNotes', texts: ['One'] })).message).toContain('Did you mean insertNotes?')
  const table = {
    edit: 'setBoardTable',
    id: 'b_t',
    columns: [{ id: 'c_1', label: 'City', width: 90 }],
    rows: [{ id: 'r_1', height: 24, cells: ['Rome'] }],
  }
  const chart = { edit: 'addChart', table: 'b_t', kind: 'line', labels: 'City', values: ['Sales'] }
  const { message } = await batch({ ...box, id: 'b_t' }, table, chart)
  expect(message).toContain('Edit 3 of 3, addChart: ')
  // Nothing of a refused batch stays.
  expect(((await (await send(key, 'GET', `/boards/${board}`)).json()) as { frames: unknown[] }).frames).toEqual([])
})

test('an agent lists the open comments with where they are, and answers them', async () => {
  const { app, ann, board } = await shared()
  const key = ann.allow('Script')
  const send = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/v1/boards/${board}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return await said(response)
  }
  const at = (id: string, x: number) => ({ ...box, id, x, y: 0, width: 100, height: 60, label: id.slice(2) })
  const edits = [
    ...[at('b_one', 0), at('b_two', 300)],
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_one' }, to: { id: 'b_two' }, line: 'straight' },
    { edit: 'addComment', at: 'e_1/0.25', text: 'Why this way?' },
    { edit: 'addComment', at: 'board/500/400', text: 'More here' },
    { edit: 'addComment', at: 'b_one', text: 'Fine' },
  ]
  const { made } = await send('POST', '/edits', { revision: 0, says: 'Plan', edits })
  const all = (await send('GET', '/comments')).comments
  expect(all).toHaveLength(3)
  expect(made.filter((id: string) => id.startsWith('m_')).toSorted()).toEqual(all.map((one: Said) => one.id).toSorted())
  const [why, more, fine] = ['Why this way?', 'More here', 'Fine'].map((text) =>
    all.find((one: Said) => one.text === text),
  )
  expect(why).toMatchObject({ at: 'e_1/0.25', on: 'the connector from “one” to “two”', x: 150, y: 30 })
  expect(more).toMatchObject({ at: 'board/500/400', on: 'the board', x: 500, y: 400 })
  expect(fine).toMatchObject({ on: '“one”', x: 50, y: 30 })
  const answer = [
    { edit: 'reactToComment', comment: why.id, emoji: '👍', on: true },
    { edit: 'replyToComment', comment: more.id, text: 'Here it is' },
    { edit: 'resolveComment', comment: fine.id },
  ]
  const { made: replies } = await send('POST', '/edits', { revision: 1, says: 'Answer', edits: answer })
  const answered = (await send('GET', '/comments')).comments.find((one: Said) => one.id === more.id)
  expect(replies).toEqual([answered.replies[0].id])
  expect((await send('GET', '/comments')).comments).toHaveLength(2)
  expect((await send('GET', '/comments?which=resolved')).comments).toMatchObject([{ text: 'Fine', open: false }])
  expect((await send('GET', '/comments?which=all')).comments).toHaveLength(3)
  expect((await send('GET', '')).comments).toHaveLength(3)
})
