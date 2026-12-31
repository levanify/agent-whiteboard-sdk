import { expect, test } from 'vitest'
import { begin, isWritingIn, type Message, type Model, update, withRange } from './table-model.ts'
import { finished, type Grid, lineOf, spans } from './table-pull.ts'
import { names } from './table-range.ts'

const at = { row: 'r_1', column: 'c_1' },
  cell = { at, value: 'old', revision: 4 }
/** The model after all of these, and everything that is left to do. */
function after(...messages: readonly Message[]) {
  let model = begin()
  const all: object[] = []
  for (const message of messages) {
    const [next, commands] = update(model, message)
    model = next
    all.push(...commands)
  }
  return { model, all }
}
const writes = (text: string): Message => ({ _tag: 'Written', ...cell, text }),
  keeps: Message = { _tag: 'Kept', at, value: 'old' },
  fill = (text: string) => ({ _tag: 'Fill', at, text, since: 4 }),
  safe = { _tag: 'Remember', text: undefined }
const kept = (...messages: readonly Message[]) => update(after(...messages).model, keeps)[1]

test('what is written in a cell is remembered until it is on the board, once', () => {
  const { model, all } = after(writes('new'))
  expect([isWritingIn(model, at), isWritingIn(model, { ...at, row: 'r_2' }), all]).toEqual([
    ...[true, false],
    [{ _tag: 'Remember', text: 'new' }],
  ])
  const [done, commands] = update(model, keeps)
  expect([done, commands]).toEqual([begin(), [safe, fill('new')]])
  // The field loses the focus after Enter, and that keeps it as well.
  expect(update(done, keeps)).toEqual([done, []])
})
test('nothing is sent for the same words, for words from before, and for a heading without any', () => {
  expect(kept(writes('old'))).toEqual([safe])
  // Somebody else wrote `old` there meanwhile, and this person put back what they found.
  expect(kept({ _tag: 'Began', ...cell, value: 'first' }, writes('first'))).toEqual([safe])
  const heading = { ...cell, at: { ...at, row: names } },
    { model } = after({ _tag: 'Written', ...heading, text: ' ' })
  expect(update(model, { _tag: 'Kept', at: heading.at, value: 'old' })[1]).toEqual([safe])
})
test('writing goes on from the revision that it began with', () => {
  const { model } = after(writes('n'), { _tag: 'Written', ...cell, value: 'theirs', revision: 9, text: 'ne' })
  expect(model.draft).toEqual({ at, text: 'ne', was: 'old', since: 4 })
  const other = { ...at, column: 'c_2' }
  expect(update(model, { _tag: 'Written', at: other, value: '', revision: 9, text: 'x' })[0].draft).toEqual({
    ...{ at: other, text: 'x', was: '', since: 9 },
  })
  expect(after(writes('n'), { _tag: 'Left', at, value: 'old' })).toEqual({
    model: begin(),
    all: [{ _tag: 'Remember', text: 'n' }, safe],
  })
})
test('words that the board does not take stay until somebody lets them go', () => {
  const refused = after(writes('new'), keeps, { _tag: 'Refused', text: 'new' })
  expect([refused.model.stranded, refused.all.at(-1)]).toEqual(['new', { _tag: 'Remember', text: 'new' }])
  const [changed] = update(refused.model, { _tag: 'LostWritten', text: 'newer' })
  expect(changed.stranded).toBe('newer')
  expect(update(changed, { _tag: 'LostLeft' })).toEqual([begin(), [safe]])
})
test('what a formula gives is said with the step away from it, and not after the next one', () => {
  const { model } = after(writes('=1+1'), keeps, { _tag: 'Filled', at, text: '=1+1' }, { _tag: 'Moved', wrote: true })
  expect(model.result).toEqual(at)
  expect(update(model, { _tag: 'Moved', wrote: false })[0].result).toBeUndefined()
  expect(after({ _tag: 'Filled', at, text: '2' }).model.result).toBeUndefined()
})
test('a press on a cell puts its name in a formula, and a drag makes it a range', () => {
  const naming = { before: '=SUM(', after: ')', row: 0, column: 0 }
  const { model } = after(writes('=SUM()'), { _tag: 'Named', ...cell, text: '=SUM(A1)', naming })
  expect([model.draft?.text, model.naming]).toEqual(['=SUM(A1)', naming])
  expect([withRange(naming, naming), withRange(naming, { row: 2, column: 1 })]).toEqual(['=SUM(A1)', '=SUM(A1:B3)'])
  expect(update(model, { _tag: 'NamingEnded' })[0].naming).toBeUndefined()
  expect(update(model, writes('=SUM(A1)+'))[0].naming).toBeUndefined()
})

const grid: Grid = {
  zoom: 2,
  columns: spans(['c_1', 'c_2', 'c_3'].map((id) => ({ id, size: 100 }))),
  rows: spans([names, 'r_1', 'r_2'].map((id) => ({ id, size: 30 }))),
}
const pulled = (what: NonNullable<Model['pull']>['what'], id: string, by: number) => ({ what, id, from: 10, by })
test('a pull counts from where it began, and ends once', () => {
  const { model } = after({ _tag: 'PullBegan', pull: pulled('width', 'c_1', 0) }, { _tag: 'PullMoved', to: 50 })
  expect(model.pull?.by).toBe(40)
  const [ended, commands] = update(model, { _tag: 'PullEnded' })
  expect([ended.pull, commands]).toEqual([undefined, [{ _tag: 'Finish', pull: pulled('width', 'c_1', 40) }]])
  expect(update(ended, { _tag: 'PullEnded' })).toEqual([ended, []])
  expect(update(model, { _tag: 'PullLeft' })).toEqual([begin(), []])
})
test('an edge changes the size, and never below what can be used', () => {
  expect(finished(pulled('width', 'c_1', 0), grid, 'b_t')).toEqual({})
  expect(finished(pulled('width', 'c_1', 40), grid, 'b_t').step?.[0]).toMatchObject({ column: 'c_1', width: 120 })
  expect(finished(pulled('height', 'r_1', -900), grid, 'b_t').step?.[0]).toMatchObject({ row: 'r_1', height: 20 })
  expect(lineOf(pulled('width', 'c_1', 40), grid)).toEqual({ isUpright: true, at: 240 })
})
test('a grip chooses its row or column, and moves it when it was pulled past another one', () => {
  const column = { at: { row: names, column: 'c_1' }, to: { row: 'r_2', column: 'c_1' } }
  expect(finished(pulled('moveColumn', 'c_1', 2), grid, 'b_t')).toEqual({ range: column })
  expect(finished(pulled('moveColumn', 'c_1', 30), grid, 'b_t')).toEqual({ range: column })
  expect(finished(pulled('moveColumn', 'c_1', 250), grid, 'b_t')).toEqual({
    range: column,
    step: [{ edit: 'moveBoardColumn', id: 'b_t', column: 'c_1', before: 'c_3' }, 'Move column'],
  })
  // Nothing goes above the names of the columns.
  expect(finished(pulled('moveRow', 'r_2', -900), grid, 'b_t').step?.[0]).toMatchObject({ row: 'r_2', before: 'r_1' })
  expect(lineOf(pulled('moveRow', 'r_1', 900), grid)).toEqual({ isUpright: false, at: 180 })
})
