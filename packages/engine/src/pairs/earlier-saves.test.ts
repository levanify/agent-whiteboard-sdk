import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { saveBoard } from '../file/snapshot.ts'
import { board, boards, isRefusal, OpenArtifact, type Refusal, readBoardFile } from '../index.ts'
import type { Recorded } from '../kernel/changes/change.ts'
import { person } from './walk.ts'

/**
 * What the released versions 0.1.1 and 0.2.0 saved. What is saved has the same shapes since 0.2.0. A line has what
 * it is, the version, the number of its board, the digest of what comes out, the digest of what is there after that is
 * taken back, and the saved text.
 */
const lines = readFileSync(new URL('../../fixtures/earlier-boards.txt', import.meta.url), 'utf8')
  .trim()
  .split('\n')
const kept = lines.map((line) => {
  const [, what = '', version = '', at = '', digest = '', back = '', text = ''] =
    /^(\w+) (\S+) (\d+) (?:(\S{12}) )?(?:(\S{12}) )?([[{].*)$/.exec(line) ?? []
  return { what, version, at, digest, back, text }
})
const all = (what: string) => kept.filter((one) => one.what === what),
  beginnings = new Map(all('board').map(({ version, at, text }) => [`${version} ${at}`, text])),
  beginning = ({ version, at }: { version: string; at: string }) => beginnings.get(`${version} ${at}`) ?? '',
  digestOf = (text: string) => createHash('sha256').update(text).digest('base64url').slice(0, 12),
  opened = (text: string) => new OpenArtifact(board, new TextEncoder().encode(text)),
  textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
type Change = Pick<Recorded, 'edits' | 'undo'>

test('every board of an earlier version opens and is saved letter for letter', () => {
  expect(beginnings.size).toBeGreaterThan(100)
  for (const [name, text] of beginnings) expect(textOf(opened(text).save()), name).toBe(text)
})

test('every change of an earlier version is played again and taken back', () => {
  const played = new Set<string>()
  for (const change of all('change')) {
    const recorded: Change = JSON.parse(change.text),
      open = opened(beginning(change)),
      name = `${change.version} ${recorded.edits.map(({ edit }) => edit).join()} on ${change.at}`
    open.replay(recorded)
    expect(digestOf(textOf(open.save())), name).toBe(change.digest)
    open.takeBack(recorded)
    expect(digestOf(textOf(open.save())), `${name} and back`).toBe(change.back)
    for (const { edit, version } of [...recorded.edits, ...recorded.undo]) played.add(`${edit} ${version}`)
  }
  // Each edit and each way back, also in the shapes that no version writes any more.
  const known = [...board.edits, ...board.inverses].flatMap(({ name, version, older }) =>
    [version, ...older.map((shape) => shape.version)].map((one) => `${name} ${one}`),
  )
  expect(known.filter((one) => !played.has(one))).toEqual([])
})

test('a long history of an earlier version is played again and taken back to its beginning', () => {
  for (const history of all('history')) {
    const changes: readonly Change[] = JSON.parse(history.text),
      open = opened(beginning(history))
    for (const change of changes) open.replay(change)
    expect(digestOf(textOf(open.save())), history.version).toBe(history.digest)
    for (const change of changes.toReversed()) open.takeBack(change)
    expect(digestOf(textOf(open.save())), `${history.version} and back`).toBe(history.back)
  }
})

test('what somebody did offline in an earlier version still waits, and board files of then open', () => {
  const access = () => ({ artifact: 'a_1', subject: 'u_1', role: 'editor' })
  for (const { version, digest, text } of all('offline')) {
    const open = value(boards.resume(new TextEncoder().encode(text), { context: () => person('Ann') }, access))
    expect(digestOf(textOf(saveBoard(value(open.read())))), version).toBe(digest)
    expect(value(open.pending()).map(({ changeId }) => changeId)).toEqual(['q_1', 'q_2', 'q_3'])
  }
  for (const { at, digest, text } of all('file'))
    expect(digestOf(textOf(value(readBoardFile(text)).bytes)), at).toBe(digest)
})
