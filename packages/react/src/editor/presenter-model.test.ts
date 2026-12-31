import { expect, test } from 'vitest'
import { begin, type Deck, type Message, type Model, placeIn, update, type Way } from './presenter-model.ts'

const box = (x: number) => ({ x, y: 0, width: 800, height: 600 })
const deck: Deck = {
  slides: [
    { id: 'b_1', box: box(0), parts: ['b_a', 'b_b'] },
    { id: 'b_2', box: box(1000), parts: [] },
  ],
}
const size = { width: 800, height: 600 },
  first = begin(size)
function went(start: Model, ...ways: readonly Way[]) {
  let model = start
  const said: string[] = []
  for (const way of ways) {
    const message: Message = { _tag: 'Went', way, deck },
      [next, commands] = update(model, message)
    model = next
    said.push(...commands.map((command) => `${command._tag} ${command.id}`))
  }
  return { model, said }
}

test('the parts of a slide appear one after another, then the next slide comes in', () => {
  const { model, said } = went(first, 'on', 'on', 'on')
  expect(said).toEqual(['SayPart b_a', 'SayPart b_b', 'SaySlide b_2'])
  expect(model.place).toEqual({ at: 1, shown: 0 })
  expect(model.move).toMatchObject({ x: expect.any(Number), scale: 1 })
  // There is nothing after the last one, and nothing moves.
  expect(update(model, { _tag: 'Went', way: 'on', deck })).toEqual([model, []])
})
test('back takes the last part away without a word, and shows a slide before whole', () => {
  const { model, said } = went(first, 'on', 'back')
  expect([model.place, said]).toEqual([{ at: 0, shown: 0 }, ['SayPart b_a']])
  expect(went(first, 'last', 'back').model.place).toEqual({ at: 0, shown: 2 })
  expect(went(first, 'back').model).toBe(first)
})
test('the first and the last slide are one step away', () => {
  const last = went(first, 'last')
  expect([last.model.place, last.said]).toEqual([{ at: 1, shown: 0 }, ['SaySlide b_2']])
  expect(went(last.model, 'first').model.place).toEqual({ at: 0, shown: 0 })
})
test('somebody deletes slides meanwhile', () => {
  const place = { at: 4, shown: 9 }
  expect(placeIn(deck, place)).toEqual({ at: 1, shown: 0 })
  expect(placeIn({ slides: [] }, place)).toEqual({ at: 0, shown: 0 })
  const [model, commands] = update({ ...first, place }, { _tag: 'Went', way: 'back', deck })
  expect([model.place, commands.length]).toEqual([{ at: 0, shown: 2 }, 1])
  expect(update(first, { _tag: 'Went', way: 'on', deck: { slides: [] } })).toEqual([first, []])
})
test('the screen has its size, and the notes open and close', () => {
  expect(update(first, { _tag: 'Measured', size: { ...size } })[0]).toBe(first)
  expect(update(first, { _tag: 'Measured', size: { width: 1, height: 2 } })[0].size).toEqual({ width: 1, height: 2 })
  const [notes] = update(first, { _tag: 'NotesTurned' })
  expect([notes.notes, update(notes, { _tag: 'NotesTurned' })[0].notes]).toEqual([true, false])
})
