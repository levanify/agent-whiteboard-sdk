import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import {
  board,
  isRefusal,
  loadFonts,
  OpenArtifact,
  pdf,
  pptx,
  type Refusal,
  readBoardFile,
  saveBoardFile,
  sheetsOf,
  vector,
} from '../index.ts'

function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
const bytes = (text: string) => new TextEncoder().encode(text)
/** What version 0.1.0 wrote for a new board, for a diamond on it and for its colour. */
const empty = '{"version":1,"title":"Old board","frames":[]}',
  item =
    '{"id":"b_diamond","parent":null,"x":220,"y":0,"width":180,"height":110,"label":"Diamond","clip":true,"locked":false}',
  look = '{"preset":"diamond","fill":"#ffe27a","colour":"#102040","size":16,"degrees":0,"bold":false,"italic":false}',
  steps = [
    `{"edits":[{"edit":"addFrame","version":1,"recorded":{"kind":"create","item":${item}}}],"undo":[{"edit":"restoreFrame","version":1,"recorded":{"kind":"remove","item":${item}}}]}`,
    `{"edits":[{"edit":"styleFrame","version":1,"recorded":{"kind":"style","id":"b_diamond","before":null,"after":${look}}}],"undo":[{"edit":"restoreFrame","version":1,"recorded":{"kind":"style","id":"b_diamond","before":${look},"after":null}}]}`,
  ].map((text) => JSON.parse(text))

test('a board of the first version, whose shapes have no outline or flip, opens, is in every file and goes back', async () => {
  const fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url))),
    open = new OpenArtifact(board, bytes(empty))
  for (const step of steps) open.replay(step)
  const [diamond] = open.reader.frames.values()
  expect(diamond).toMatchObject({ label: 'Diamond', style: { preset: 'diamond', fill: '#ffe27a' } })

  const { sheets } = value(await sheetsOf(open.reader, {}, 'one')),
    { state, area } = value(sheets[0])
  expect(new TextDecoder().decode(value(vector(state, area, fonts)).bytes)).toContain('fill="#ffe27a"')
  expect(value(await pdf(sheets, 'Old', fonts)).leftOut).toEqual([])
  expect(value(await pptx(sheets, 'Old', fonts)).leftOut).toEqual([])
  const file = value(readBoardFile(new TextDecoder().decode(value(saveBoardFile(open.reader, 'Old')))))
  expect([...new OpenArtifact(board, file.bytes).reader.frames.values()]).toEqual([diamond])

  for (const step of steps.toReversed()) open.takeBack(step)
  expect(open.reader.frames.size).toBe(0)
})
