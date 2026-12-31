import { expect, test } from 'vitest'
import { begin, type Message, update } from './meeting-model.ts'

const after = (...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin())

test('one list of the bar is open at a time, and its button closes it again', () => {
  const reacts = after({ _tag: 'ListTurned', list: 'react' })
  expect(reacts.open).toBe('react')
  expect(update(reacts, { _tag: 'ListTurned', list: 'timer' })[0].open).toBe('timer')
  expect(update(reacts, { _tag: 'ListTurned', list: 'react' })[0].open).toBeUndefined()
  expect(update(reacts, { _tag: 'ListClosed' })[0].open).toBeUndefined()
})
test('a timer starts once, also with two presses', () => {
  const [started, commands] = update(after({ _tag: 'ListTurned', list: 'timer' }), { _tag: 'TimerSet', seconds: 60 })
  expect([started.open, commands]).toEqual([undefined, [{ _tag: 'StartTimer', seconds: 60 }]])
  expect(update(started, { _tag: 'TimerSet', seconds: 60 })[1]).toEqual([])
})
test('a vote begins with what is chosen, and frames are ticked and taken off', () => {
  const open: Message = { _tag: 'SetupTurned', frames: ['b_a'] }
  expect(after(open).setup).toEqual({ each: 3, frames: ['b_a'] })
  expect(after(open, open).setup).toBeUndefined()
  expect(after(open, { _tag: 'SetupLeft' }).setup).toBeUndefined()
  expect(after(open, { _tag: 'FrameTurned', id: 'b_b' }).setup?.frames).toEqual(['b_a', 'b_b'])
  expect(after(open, { _tag: 'FrameTurned', id: 'b_a' }).setup?.frames).toEqual([])
  const many = Array.from({ length: 300 }, (_, index) => `b_${index}`)
  expect(after(open, { _tag: 'FramesTicked', frames: many }).setup?.frames).toHaveLength(200)
  // Without a vote to put together there is nothing to tick.
  expect(after({ _tag: 'FrameTurned', id: 'b_b' })).toEqual(begin())
})
test('everybody has from one to twenty votes', () => {
  const open: Message = { _tag: 'SetupTurned', frames: [] }
  const each = [0, 2.4, 99, Number.NaN].map((asked) => after(open, { _tag: 'VotesWritten', each: asked }).setup?.each)
  expect(each).toEqual([1, 2, 20, 1])
})
test('a vote starts once, and not without frames', () => {
  const setup = after({ _tag: 'SetupTurned', frames: ['b_a'] }),
    [started, commands] = update(setup, { _tag: 'VoteReady' })
  expect(commands).toEqual([{ _tag: 'StartVote', frames: ['b_a'], each: 3 }])
  expect(update(started, { _tag: 'VoteReady' })[1]).toEqual([])
  expect(update(after({ _tag: 'SetupTurned', frames: [] }), { _tag: 'VoteReady' })[1]).toEqual([])
})
