import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RawEdit } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { Browser, box, Copy, closing, origin, shared, staff, start } from './bench.testing.ts'
import { createWhiteboard } from './index.ts'

test('somebody outside gets a board by their address, sees only that one, and loses it again', async () => {
  const { app, ann, bob, board } = await shared()
  await ann.send('POST', '/api/boards', { title: 'Secret' })
  const path = `/api/boards/${board}/sharing`,
    asked = { email: 'Cy@example.com', role: 'viewer' }
  // Whoever is no owner lets nobody in.
  expect((await bob.send('POST', path, asked)).status).toBe(403)
  const { share, url } = (await ann.send('POST', path, asked)).body
  expect(url).toContain(share.principal.replace('invite:', ''))
  expect(share).toMatchObject({ waiting: true, role: 'viewer' })

  const cy = new Browser(app).signIn('cy')
  staff.people.leave(cy.who?.id ?? '', staff.home)
  expect((await cy.send('GET', '/api/boards')).body.boards).toEqual([])
  staff.people.accept(share.principal, cy.who?.id ?? '')
  expect((await cy.send('GET', '/api/boards')).body.boards).toMatchObject([{ id: board, role: 'viewer' }])
  await ann.send('DELETE', path, { principal: share.principal })
  expect((await cy.send('GET', `/api/boards/${board}`)).status).toBe(404)
})
test('one person sees what another does, and undo takes back only their own step', async () => {
  const { ann, bob, board } = await shared()
  const hears = await bob.live(board)
  const mine = await Copy.open(ann, board),
    theirs = await Copy.open(bob, board)
  await mine.edit(box)
  const { change } = await hears('changed')
  theirs.take(change)
  const [frame] = theirs.frames
  expect(frame).toMatchObject({ label: 'Box' })
  const moved = await theirs.edit({ edit: 'moveFrame', id: frame.id, x: 50, y: 60 })
  expect(moved.body.change).toMatchObject({ revision: 2, byName: 'bob' })
  const undo = (who: Browser, undoes: string) =>
    who.send('POST', `/api/boards/${board}/undo`, { changeId: `undo-${crypto.randomUUID()}`, connection: 'c', undoes })
  expect((await undo(ann, moved.body.change.id)).status).toBe(403)
  expect((await undo(ann, change.id)).body.message).toContain('changed this afterwards')
  expect((await undo(bob, moved.body.change.id)).status).toBe(200)
  expect((await undo(bob, moved.body.change.id)).status).toBe(409)
  expect((await Copy.open(ann, board)).frames[0]).toMatchObject({ x: 0, y: 0 })
})

test('taking back a reply leaves the discussion as the other one left it, closed and with their words', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const { change } = (await mine.edit({ edit: 'addComment', at: mine.frames[0].id, text: 'Is this right?' })).body
  const comment = change.recorded.edits[0].recorded.id
  const reply = await mine.edit({ edit: 'replyToComment', comment, text: 'From Ann' })
  const theirs = await Copy.open(bob, board)
  await theirs.edit({ edit: 'replyToComment', comment, text: 'From Bob' }, { edit: 'resolveComment', comment })
  const undone = await ann.send('POST', `/api/boards/${board}/undo`, {
    changeId: `undo-${crypto.randomUUID()}`,
    connection: 'c',
    undoes: reply.body.change.id,
  })
  expect(undone.status).toBe(200)
  const { snapshot } = (await ann.send('GET', `/api/boards/${board}`)).body
  const [left] = JSON.parse(snapshot).comments
  expect(left).toMatchObject({ open: false, replies: [{ text: 'From Bob' }] })
  expect(left.replies).toHaveLength(1)
})

test('of two changes to the same thing the second is refused, and one sent twice happens once', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box, { ...box, x: 400 })
  const theirs = await Copy.open(bob, board),
    [first, second] = theirs.frames
  const late = theirs.prepare({ edit: 'renameFrame', id: first.id, label: 'Late' })
  const beside = (await Copy.open(bob, board)).prepare({ edit: 'renameFrame', id: second.id, label: 'Beside' })
  await mine.edit({ edit: 'renameFrame', id: first.id, label: 'First' })
  const path = `/api/boards/${board}/changes`
  expect(await bob.send('POST', path, late)).toMatchObject({ status: 409, body: { refused: 'changed_since' } })
  const once = await bob.send('POST', path, beside),
    twice = await bob.send('POST', path, beside)
  expect(once.status).toBe(200)
  expect(twice.body).toEqual(once.body)
  expect((await Copy.open(ann, board)).frames.map((frame) => frame.label)).toEqual(['First', 'Beside'])
})

test('viewers only look, commenters only comment, strangers learn nothing', async () => {
  const { app, ann, bob, board } = await shared('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames
  const asBob = async (...edits: RawEdit[]) => (await Copy.open(bob, board)).edit(...edits)
  const comment = { edit: 'addComment', at: frame.id, text: 'Why?' }
  expect((await asBob(comment)).status).toBe(403)
  await ann.share(board, bob, 'commenter')
  expect((await asBob(comment)).status).toBe(200)
  expect((await asBob(box)).status).toBe(403)
  expect((await bob.send('DELETE', `/api/boards/${board}`)).status).toBe(403)
  expect(await bob.share(board, new Browser(app).signIn('eve'), 'owner')).toBe(403)

  const other = (await bob.send('POST', '/api/boards', { title: 'Mine' })).body.id
  expect(await ann.send('GET', `/api/boards/${other}`)).toEqual(await ann.send('GET', '/api/boards/a_none'))
  expect((await new Browser(app).send('GET', '/api/boards')).status).toBe(401)
})

test('nobody can sign with another name or rewrite the words of others', async () => {
  const { ann, bob, board } = await shared()
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames
  const said = await mine.edit({ edit: 'addComment', at: frame.id, text: 'From Ann' })
  const words = said.body.change.recorded.edits[0].recorded
  const theirs = await Copy.open(bob, board)
  const forged = theirs.prepare({ edit: 'addComment', at: frame.id, text: 'From Bob' })
  const [step] = forged.edits
  const asAnn = {
    ...forged,
    edits: [{ ...step, recorded: { ...(step?.recorded as object), by: words.by, byName: 'ann' } }],
  }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, asAnn)).status).toBe(403)
  const rewritten = {
    ...forged,
    edits: [{ edit: 'editComment', version: 1, recorded: { comment: words.id, part: words.id, text: 'No' } }],
  }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, rewritten)).status).toBe(403)
  const note = {
    edit: 'styleFrame',
    id: frame.id,
    preset: 'note',
    fill: '#ffdd66',
    colour: '#102040',
    size: 16,
    bold: false,
    italic: false,
    note: { width: 200, height: 100, owner: 'self' },
  }
  const claim = theirs.prepare(note)
  const text = JSON.stringify(claim).replaceAll(/usr_[0-9]{4}/g, words.by)
  expect((await bob.send('POST', `/api/boards/${board}/changes`, JSON.parse(text))).status).toBe(403)
  expect((await (await Copy.open(bob, board)).edit(note)).status).toBe(200)
  // The same claim, hidden in a list of new frames.
  const item = { id: 'b_new', parent: null, x: 0, y: 900, width: 90, height: 90, label: '', clip: true, locked: false }
  const group = (await Copy.open(bob, board)).prepare({
    edit: 'insertFrames',
    frames: [item],
    connectors: [],
    x: 0,
    y: 900,
  })
  const [insert] = group.edits
  const signed = { insert: true, frames: [{ ...item, noteOwner: words.by }], edges: [] }
  const crafted = { ...group, edits: [{ ...insert, recorded: signed }] }
  expect((await bob.send('POST', `/api/boards/${board}/changes`, crafted)).status).toBe(403)
  expect((await bob.send('POST', `/api/boards/${board}/changes`, group)).status).toBe(200)
})

test('a reaction is signed by the server, and undo and delete leave the ones of others alone', async () => {
  const { ann, bob, board } = await shared('commenter')
  const mine = await Copy.open(ann, board)
  await mine.edit(box)
  const [frame] = mine.frames,
    path = `/api/boards/${board}/changes`
  const theirs = await Copy.open(bob, board)
  const thumb = { edit: 'reactToFrame', id: frame.id, emoji: '👍', on: true }
  const asAnn = JSON.stringify(theirs.prepare(thumb))
    .replaceAll(/usr_[0-9]{4}/g, (await ann.send('GET', '/api/me')).body.person.id)
    .replaceAll('"byName":"bob"', '"byName":"ann"')
  expect((await bob.send('POST', path, JSON.parse(asAnn))).status).toBe(403)
  const onlyName = JSON.stringify((await Copy.open(bob, board)).prepare(thumb)).replaceAll('"bob"', '"ann"')
  expect((await bob.send('POST', path, JSON.parse(onlyName))).status).toBe(403)

  // Both react to the same version of the board, and neither is refused.
  const ours = (await Copy.open(ann, board)).prepare(thumb),
    his = (await Copy.open(bob, board)).prepare(thumb)
  const reacted = await ann.send('POST', path, ours)
  expect(reacted.status).toBe(200)
  expect((await bob.send('POST', path, his)).status).toBe(200)
  const seen = async () =>
    (await Copy.open(ann, board)).frames[0].reactions?.map((one: { byName: string }) => one.byName).sort()
  expect(await seen()).toEqual(['ann', 'bob'])
  const undo = (who: Browser) =>
    who.send('POST', `/api/boards/${board}/undo`, {
      changeId: `undo-${crypto.randomUUID()}`,
      connection: 'c',
      undoes: reacted.body.change.id,
    })
  expect((await undo(bob)).status).toBe(403)
  expect((await undo(ann)).status).toBe(200)
  expect(await seen()).toEqual(['bob'])

  // A browser cannot bring reactions of others in with a new frame, and a frame with some can be deleted.
  const forged = JSON.stringify((await Copy.open(ann, board)).prepare({ ...box, x: 900 })).replace(
    '"clip":true',
    '"clip":true,"reactions":[{"emoji":"👍","by":"u_1","byName":"bob"}]',
  )
  expect((await ann.send('POST', path, JSON.parse(forged))).status).toBeGreaterThanOrEqual(400)
  expect((await (await Copy.open(ann, board)).edit({ edit: 'deleteFrame', id: frame.id })).status).toBe(200)
})

test('a board can be open to a team or to the whole organization, and the best way in counts', async () => {
  const { app, ann, bob, board } = await shared('viewer'),
    path = `/api/boards/${board}/sharing`,
    cat = new Browser(app).signIn('cat'),
    design = staff.people.group('Design', staff.home, bob.who?.id ?? '')
  const roles = async () =>
    Promise.all([bob, cat].map(async (one) => (await one.send('GET', `/api/boards/${board}`)).body.role))
  expect(await roles()).toEqual(['viewer', undefined])
  await ann.send('POST', path, { principal: design, role: 'editor' })
  await ann.send('POST', path, { principal: `organization:${staff.home}`, role: 'commenter' })
  expect(await roles()).toEqual(['editor', 'commenter'])
  expect((await bob.send('GET', '/api/boards')).body.boards).toMatchObject([{ id: board, role: 'editor' }])
  // Nobody has to be named to be mentioned.
  const line = await ann.live(board)
  const { members } = await line('members')
  expect(members.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(['ann', 'bob', 'cat']))
  // It is never open to the internet.
  expect((await ann.send('POST', path, { principal: 'everyone', role: 'viewer' })).status).toBe(403)

  staff.people.leave(cat.who?.id ?? '', staff.home)
  expect(await roles()).toEqual(['editor', undefined])
})

test('access that is taken away ends at once, and a board keeps an owner', async () => {
  const { ann, bob, board } = await shared()
  const hears = await bob.live(board)
  expect(await ann.share(board, ann, null)).toBe(409)
  expect(await ann.share(board, bob, null)).toBe(200)
  expect(await hears('closed')).toMatchObject({ why: 'no_access' })
  expect((await bob.send('GET', `/api/boards/${board}`)).status).toBe(404)
})

test('a page at another address cannot act with the cookie', async () => {
  const { ann } = await shared()
  expect((await ann.send('POST', '/api/boards', { title: 'Evil' }, 'https://evil.example')).status).toBe(403)
})

test('boards survive a restart, and an earlier version can be brought back and undone', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-')),
    file = join(folder, 'boards.db')
  try {
    const before = createWhiteboard({ database: file, origin, people: staff.people })
    const ann = new Browser(before.app).signIn('ann')
    const board = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
    const copy = await Copy.open(ann, board)
    await copy.edit(box)
    const [frame] = copy.frames
    for (let x = 1; x <= 60; x++) await copy.edit({ edit: 'moveFrame', id: frame.id, x, y: 0 })
    await before.close()

    const again = new Browser(start(file).app)
    again.cookie = ann.cookie
    const at = async () => (await Copy.open(again, board)).frames.map((one) => one.x)
    expect(await at()).toEqual([60])
    const restore = (revision: number) =>
      again.send('POST', `/api/boards/${board}/restore`, { revision, changeId: `restore-${revision}` })
    const back = await restore(11)
    expect(back.body.change).toMatchObject({ revision: 62 })
    expect(await at()).toEqual([10])
    await restore(0)
    expect(await at()).toEqual([])
    await restore(62)
    expect(await at()).toEqual([10])
  } finally {
    for (const close of closing.splice(0)) close()
    rmSync(folder, { recursive: true })
  }
})

test('what each person has seen of the comments is kept for them alone', async () => {
  const { ann, bob, board } = await shared('viewer')
  const mine = await Copy.open(ann, board)
  await mine.edit(box, { edit: 'addComment', at: 'board/5/5', text: 'First' })
  await mine.edit({ edit: 'addComment', at: 'board/9/9', text: 'Second' })
  const { comments } = JSON.parse((await ann.send('GET', `/api/boards/${board}`)).body.snapshot),
    [first, second] = comments.map(({ id }: { id: string }) => id),
    path = `/api/boards/${board}/seen-comments`
  expect((await bob.send('GET', path)).body).toEqual({ ids: [] })
  // One that never was on the board is not kept.
  expect((await bob.send('PUT', path, { ids: [first, 'm_nowhere'] })).body).toEqual({ ids: [first] })
  expect((await bob.send('PUT', path, { ids: [second] })).body.ids.toSorted()).toEqual([first, second].toSorted())
  expect((await bob.send('GET', path)).body.ids).toHaveLength(2)
  expect((await ann.send('GET', path)).body).toEqual({ ids: [] })
  await mine.edit({ edit: 'deleteComment', comment: first })
  expect((await bob.send('GET', path)).body).toEqual({ ids: [second] })
})

test('reactions to a comment are signed by whoever gives them', async () => {
  const { ann, bob, board } = await shared('commenter')
  const mine = await Copy.open(ann, board)
  await mine.edit({ edit: 'addComment', at: 'board/5/5', text: 'Ship it?' })
  const theirs = await Copy.open(bob, board),
    comment = JSON.parse((await bob.send('GET', `/api/boards/${board}`)).body.snapshot).comments[0].id
  const sent = theirs.prepare({ edit: 'reactToComment', comment, emoji: '👍', on: true }),
    path = `/api/boards/${board}/changes`
  const forged = JSON.parse(JSON.stringify(sent).replaceAll('"byName":"bob"', '"byName":"ann"'))
  expect(await bob.send('POST', path, { ...forged, changeId: 'forged-1' })).toMatchObject({
    status: 403,
    body: { refused: 'not_allowed' },
  })
  expect((await bob.send('POST', path, sent)).status).toBe(200)
  const [now] = JSON.parse((await ann.send('GET', `/api/boards/${board}`)).body.snapshot).comments
  expect(now.reactions).toMatchObject([{ emoji: '👍', byName: 'bob' }])
})
