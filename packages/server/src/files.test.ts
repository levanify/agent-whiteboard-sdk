import { readFile } from 'node:fs/promises'
import { loadFonts } from '@agent-whiteboard/engine'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { afterEach, expect, test } from 'vitest'
import { z } from 'zod'
import { createWhiteboard } from './index.ts'
import { fontAt } from './picture.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
type App = ReturnType<typeof createWhiteboard>['app']
const session = (response: Response) => response.headers.get('Set-Cookie')?.split(';')[0] ?? ''
async function person(app: App, name: string, invite?: string) {
  const headers = { Origin: origin, 'Content-Type': 'application/json' }
  const account = { name, email: `${name}@example.com`, password: 'long enough 1', invite }
  const cookie = session(await app.request('/api/sign-up', { method: 'POST', headers, body: JSON.stringify(account) }))
  return (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...headers, Cookie: cookie },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
}
type Person = Awaited<ReturnType<typeof person>>
/** A program that acts as this person through a key. */
async function program(app: App, by: Person, edits = true) {
  const { key } = z
    .object({ key: z.string() })
    .parse(await (await by('POST', '/api/keys', { name: 'Script', edits })).json())
  return async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: z.record(z.string(), z.unknown()).parse(await response.json()) }
  }
}
async function start() {
  const { app, close } = createWhiteboard({ database: ':memory:', origin })
  closing.push(close)
  const ann = await person(app, 'ann')
  const { id } = z
    .object({ id: z.string() })
    .parse(await (await ann('POST', '/api/boards', { title: 'Plan: ž' })).json())
  return { app, ann, board: id }
}
const table = { kind: 'table', source: 'City,People\nEast,12', label: 'Cities' }

test('a program brings a table in, takes files out, and opens a board file as a new board', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const made = await script('POST', `/boards/${board}/imports`, table)
  expect(made).toMatchObject({ status: 200, body: { revision: 1, leftOut: [] } })
  const again = await script('POST', `/boards/${board}/imports`, { kind: 'excalidraw', source: 'no' })
  expect(again).toMatchObject({ status: 400, body: { refused: 'invalid' } })

  const starts = { pdf: '%PDF-', jpeg: '\xff\xd8\xff', pptx: 'PK', svg: '<', board: '{"format":"agent-whiteboard"' }
  for (const [format, first] of Object.entries(starts)) {
    const file = await script('POST', `/boards/${board}/file`, { format })
    expect(file.status).toBe(200)
    const inside = file.body['text'] ?? Buffer.from(String(file.body['data']), 'base64').toString('latin1')
    expect(String(inside).startsWith(first)).toBe(true)
  }
  const { body } = await script('POST', `/boards/${board}/file`, { format: 'board' }),
    opened = await script('POST', '/board-files', { file: body['text'], title: 'Second' })
  expect(opened.status).toBe(200)
  const seen = await (await ann('GET', `/api/boards/${String(opened.body['board'])}`)).text()
  expect(seen).toContain('Cities')
})

test('the background of the board is in the files, and a drawing can be had without it', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const edits = [
    { edit: 'addFrame', x: 0, y: 0, width: 100, height: 60, label: 'Plan', clip: false },
    { edit: 'setBackground', colour: '#102040', pattern: 'lines' },
  ]
  const made = await script('POST', `/boards/${board}/edits`, { revision: 0, says: 'Night', edits })
  expect(made.status).toBe(200)
  const read = await script('GET', `/boards/${board}`)
  expect(read.body['background']).toEqual({ colour: '#102040', pattern: 'lines' })
  const drawing = async (more: object) =>
    String((await script('POST', `/boards/${board}/file`, { format: 'svg', ...more })).body['text'])
  expect(await drawing({})).toContain('fill="#102040"')
  expect(await drawing({ clear: true })).not.toContain('#102040')

  const { body } = await script('POST', `/boards/${board}/file`, { format: 'jpeg' }),
    picture = await loadImage(Buffer.from(String(body['data']), 'base64'))
  expect(body).toMatchObject({ name: 'Plan  ž.jpg', type: 'image/jpeg', leftOut: [] })
  // Twice as large as on the board, with a margin of 24 around the frame.
  expect([picture.width, picture.height]).toEqual([296, 216])
  const pen = createCanvas(296, 216).getContext('2d')
  pen.drawImage(picture, 0, 0)
  const [red = 0, green = 0, blue = 0] = pen.getImageData(20, 22, 1, 1).data
  expect(Math.max(Math.abs(red - 0x10), Math.abs(green - 0x20), Math.abs(blue - 0x40))).toBeLessThan(12)
})

test('a program brings in slides as one change, and hears why a PDF or a broken file cannot come in', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann),
    bring = (source: string, more = {}) =>
      script('POST', `/boards/${board}/imports`, { kind: 'office', source, ...more })
  await script('POST', `/boards/${board}/imports`, table)
  const { body: file } = await script('POST', `/boards/${board}/file`, { format: 'pptx' }),
    office = String(file['data'])
  const made = await bring(office)
  expect(made).toMatchObject({ status: 200, body: { revision: 2 } })
  const seen = await (await ann('GET', `/api/boards/${board}`)).text()
  expect(seen).toContain('Slide 1')

  const slides = [9]
  expect(await bring(office, { slides })).toMatchObject({
    body: { message: 'This presentation has the slides 1 to 1' },
  })
  const said = async (source: string, more: object) => (await bring(source, more)).body['message']
  expect(await said(office, { sheet: 'Sales' })).toContain('Only a workbook has a sheet')
  expect(await said(office, { kind: 'table' })).toContain('Send it with the kind office')
  expect(await said(Buffer.from('a,b').toString('base64'), {})).toContain('goes in as CSV')
  const whole = await bring(`data:application/octet-stream;base64,${office}`, { slides: [9] })
  expect(whole.body['message']).toContain('the slides 1 to 1')
  const broken = Buffer.from('PK and then nothing').toString('base64')
  expect(await bring(broken)).toMatchObject({ status: 400, body: { refused: 'invalid' } })
  const pdf = Buffer.from('%PDF-1.7').toString('base64')
  expect(await bring(pdf)).toMatchObject({
    body: { refused: 'unsupported', message: expect.stringContaining('upload_picture') },
  })
  expect((await script('GET', `/boards/${board}`)).body).toMatchObject({ revision: 2 })
})

test('a browser gets the file itself, with its name and what is not in it', async () => {
  const { ann, board, app } = await start()
  await (await program(app, ann))('POST', `/boards/${board}/imports`, table)
  const response = await ann('POST', `/api/boards/${board}/file`, { format: 'board' })
  expect(response.headers.get('Content-Disposition')).toBe("attachment; filename*=UTF-8''Plan%20%20%C5%BE.whiteboard")
  expect(JSON.parse(decodeURIComponent(response.headers.get('X-Left-Out') ?? ''))).toEqual([
    'Comments, reactions and the history of the board',
  ])
  const opened = await ann('POST', '/api/board-files', await response.text())
  expect(opened.status).toBe(200)
  expect((await ann('POST', '/api/board-files', '{}')).status).toBe(400)
  const gone = await ann('POST', `/api/boards/${board}/file`, { format: 'pdf', ids: ['b_gone'] })
  expect(gone.ok).toBe(false)
})

test('someone who may only look takes files but brings nothing in, and strangers learn nothing', async () => {
  const { app, ann, board } = await start()
  await (await program(app, ann))('POST', `/boards/${board}/imports`, table)
  const invited = await ann('POST', `/api/boards/${board}/members`, { email: 'bob@example.com', role: 'viewer' })
  const { invite } = z.object({ invite: z.string() }).parse(await invited.json())
  const bob = await person(app, 'bob', new URL(invite).searchParams.get('invite') ?? ''),
    script = await program(app, bob)
  expect((await bob('POST', `/api/boards/${board}/file`, { format: 'pdf' })).status).toBe(200)
  expect(await script('POST', `/boards/${board}/imports`, table)).toMatchObject({ body: { refused: 'not_allowed' } })

  const reads = await program(app, ann, false)
  expect((await reads('POST', `/boards/${board}/file`, { format: 'svg' })).status).toBe(200)
  const saved = await (await ann('POST', `/api/boards/${board}/file`, { format: 'board' })).text()
  expect((await reads('POST', '/board-files', { file: saved })).status).not.toBe(200)
  expect((await reads('POST', `/boards/${board}/imports`, table)).status).not.toBe(200)

  const other = z.object({ id: z.string() }).parse(await (await ann('POST', '/api/boards', { title: 'Own' })).json())
  expect((await bob('POST', `/api/boards/${other.id}/file`, { format: 'pdf' })).status).toBe(404)
  expect((await app.request(`/api/boards/${board}/file`, { method: 'POST', headers: { Origin: origin } })).status).toBe(
    401,
  )
})

test('an agent takes the hidden part of a cropped picture off the board, and can undo it', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const paint = createCanvas(40, 20),
    pen = paint.getContext('2d')
  pen.fillStyle = '#c01010'
  pen.fillRect(0, 0, 20, 20)
  const photo = (await paint.encode('png')).toString('base64')
  const { body } = await script('POST', '/uploads', { data: photo })
  const edit = (revision: number, edits: readonly object[]) =>
    script('POST', `/boards/${board}/edits`, { revision, says: 'Photo', edits })
  const put = await edit(0, [
    { edit: 'insertPicture', upload: body['upload'], x: 0, y: 0, width: 200, label: 'Photo', alt: 'Two halves' },
  ])
  const [made] = z.array(z.string()).parse(put.body['made'])
  const remove = (revision: number) => script('POST', `/boards/${board}/hidden-parts/remove`, { revision, frame: made })
  expect(await remove(1)).toMatchObject({ status: 400, body: { message: expect.stringContaining('not cropped') } })
  await edit(1, [{ edit: 'setPicture', id: made, crop: { x: 20, y: 0, width: 20, height: 20 } }])
  const seen = async () => (await ann('GET', `/api/boards/${board}`)).text()
  expect(await seen()).toContain(photo)
  // An agent gets the whole file that somebody put on the board, and hears which part of it shows.
  expect(await script('GET', `/boards/${board}/frames/${made}/picture`)).toMatchObject({
    status: 200,
    body: { type: 'image/png', data: photo, across: 40, alt: 'Two halves', crop: { x: 20, width: 20 } },
  })
  expect((await script('GET', `/boards/${board}/frames/b_none/picture`)).body).toMatchObject({ refused: 'deleted' })
  const removed = await remove(2)
  expect(removed).toMatchObject({ status: 200, body: { revision: 3 } })
  expect(await seen()).not.toContain(photo)
  const { body: after } = await script('GET', `/boards/${board}`)
  expect(after).toMatchObject({ frames: [{ width: 100, picture: { across: 20, down: 20, alt: 'Two halves' } }] })
  expect((await script('POST', `/boards/${board}/undo`, { change: removed.body['change'] })).status).toBe(200)
  expect(await seen()).toContain(photo)
})

test('a file has no private notes and says so, while a file of chosen things has nothing to say', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const made = await script('POST', `/boards/${board}/imports`, table),
    ids = z.array(z.string()).parse(made.body['made'])
  await script('POST', `/boards/${board}/private-notes`, {})
  const says = 'Private notes. They are in a file once they are revealed'
  const leftOut = async (asked: object) => {
    const response = await ann('POST', `/api/boards/${board}/file`, asked)
    expect(await response.text()).not.toContain('PLUM')
    return z.array(z.string()).parse(JSON.parse(decodeURIComponent(response.headers.get('X-Left-Out') ?? '')))
  }
  expect(await leftOut({ format: 'svg' })).toEqual([])
  await script('POST', `/boards/${board}/private-notes/note`, { x: 0, y: -300, words: 'PLUM' })
  for (const format of ['svg', 'pdf', 'pptx', 'board']) expect(await leftOut({ format })).toContain(says)
  expect(await leftOut({ format: 'csv' })).toEqual([])
  expect(await leftOut({ format: 'svg', ids })).toEqual([])
  expect((await script('POST', `/boards/${board}/file`, { format: 'svg' })).body['leftOut']).toEqual([says])
  expect((await script('GET', `/boards/${board}/svg`)).body['leftOut']).toEqual([says])
})

test('all texts come as a table with the section, the tags and the author, and a plan leaves the board alone', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const box = { edit: 'addFrame', x: 0, y: 0, width: 400, height: 300 },
    look = { preset: 'note', fill: '#ffe27a', colour: '#192738', size: 16, bold: false, italic: false }
  const added = await script('POST', `/boards/${board}/edits`, {
    revision: 0,
    says: 'Add',
    edits: [
      { ...box, id: 'b_s', label: 'Ideas' },
      { edit: 'restyleFrames', ids: ['b_s'], set: { preset: 'section' } },
      { ...box, id: 'b_n', x: 40, y: 40, width: 180, height: 180, label: '=Faster, "please"' },
      { edit: 'styleFrame', id: 'b_n', ...look, note: { width: 180, height: 180, owner: 'self' } },
      { edit: 'reparentFrame', id: 'b_n', parent: 'b_s' },
      { edit: 'tagFrames', ids: ['b_n'], add: [{ name: 'Urgent', colour: '#ffdd66' }] },
      { ...box, id: 'b_far', x: 900, label: 'Far' },
      { edit: 'describeFrame', id: 'b_far', alt: 'Far away' },
      {
        edit: 'connectFrames',
        from: { id: 'b_s', side: 'auto' },
        to: { id: 'b_far', side: 'auto' },
        label: 'leads to',
      },
    ],
  })
  expect(added).toMatchObject({ status: 200 })
  const made = await script('POST', `/boards/${board}/file`, { format: 'texts' })
  expect(made).toMatchObject({ status: 200, body: { leftOut: [] } })
  expect(String(made.body['text']).split('\r\n')).toEqual([
    'Kind,Text,Section,Tags,Author',
    'section,Ideas,,,',
    `note,"'=Faster, ""please""",Ideas,Urgent,ann`,
    'shape,Far,,,',
    'description,Far away,,,',
    'line,leads to,,,',
    '',
  ])
  const some = await script('POST', `/boards/${board}/file`, { format: 'texts', ids: ['b_far'] })
  expect(some.body['text']).not.toContain('Ideas')
  const plan = await script('POST', `/boards/${board}/layout-plan`, { ids: ['b_s', 'b_far'], layout: 'flow', gap: 50 })
  expect(plan).toMatchObject({ status: 200, body: { revision: 1, frames: [{ id: 'b_far' }] } })
  expect((await script('GET', `/boards/${board}`)).body).toMatchObject({ revision: 1 })
})

test('an SVG brings the letters it uses, so that it looks like the board where its fonts are missing', async () => {
  const { app, ann, board } = await start(),
    script = await program(app, ann)
  const add = async (revision: number, id: string, label: string, style: object) =>
    expect(
      await script('POST', `/boards/${board}/edits`, {
        revision,
        says: 'Add',
        edits: [
          { edit: 'addFrame', id, x: 0, y: 0, width: 300, height: 100, label, clip: true },
          { edit: 'restyleFrames', ids: [id], set: style },
        ],
      }),
    ).toMatchObject({ status: 200 })
  const svg = async () => String((await script('GET', `/boards/${board}/svg`)).body['svg'])
  await add(0, 'b_a', 'Zoë & <co> 中', { font: 'Calibri', bold: true })
  const one = await svg(),
    [, look, data] = /<style>@font-face\{([^}]*)url\(data:font\/ttf;base64,([^)]+)\)/.exec(one) ?? []
  expect(look).toContain('"Carlito"')
  expect(look).toContain('700')
  const bytes = Buffer.from(data ?? '', 'base64'),
    fonts = await loadFonts((file) => readFile(fontAt(file)), ['Carlito'])
  expect(bytes.length).toBeLessThan(40_000)
  const wide = (family: string) => fonts.width('Zoë & <co>', { family, bold: true, italic: false })
  const before = wide('Calibri')
  fonts.add({ family: 'Cut down', bold: true, italic: false, file: '', bytes })
  expect(wide('Cut down')).toBe(before)
  await add(1, 'b_b', 'More', { font: 'Calibri' })
  expect((await svg()).match(/@font-face/g)).toHaveLength(2)
})
