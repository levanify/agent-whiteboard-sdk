import { expect, test } from 'vitest'
import { begin, type Message, update } from './diagram-model.ts'

const after = (mode: string, ...messages: readonly Message[]) =>
  messages.reduce((model, message) => update(model, message)[0], begin(mode))
const submitted: Message = { _tag: 'Submitted', isPointed: false }
const named: readonly Message[] = [
  { _tag: 'PersonWritten', index: 0, name: 'Shop' },
  { _tag: 'PersonWritten', index: 1, name: 'Bank' },
]

test('the form becomes one change with only what its kind of diagram has', () => {
  const [model, commands] = update(after('er', ...named), { _tag: 'Submitted', isPointed: true })
  expect([model.error, commands]).toMatchObject([
    '',
    [{ _tag: 'Put', says: 'Insert diagram', isPointed: true, missing: undefined }],
  ])
  const relationOf = (mode: string) => {
    const [put] = update(after(mode, ...named), submitted)[1]
    return put?.step.edit === 'insertDiagram' ? put.step.relations[0] : undefined
  }
  expect(relationOf('er')).toMatchObject({ from: 'p1', to: 'p2', kind: 'er', start: 'one', end: 'zeroOrMany' })
  expect(relationOf('class')).toMatchObject({ kind: 'association' })
  expect(relationOf('class')).not.toHaveProperty('start')
  expect(relationOf('sequence')).toMatchObject({ kind: 'message' })
})
test('what is wrong is said and nothing is put down, and another kind starts without that', () => {
  const [wrong, none] = update(after('class'), submitted)
  expect([wrong.error, none]).toEqual(['Check participant names, and links.', []])
  expect(update(wrong, { _tag: 'ModePicked', mode: 'er' })[0].error).toBe('')
  const own = { from: 'p1', to: 'p1', start: 'one', end: 'one', label: '', kind: 'association' },
    [itself] = update(after('class', ...named, { _tag: 'LinkChanged', index: 0, link: own }), submitted)
  expect(itself.error).toBe('Each link needs two different participants.')
  expect(update(after('mermaid', { _tag: 'SourceWritten', source: 'no diagram' }), submitted)).toMatchObject([
    { error: expect.stringMatching(/./) },
    [],
  ])
})
test('a Mermaid text goes on the board once, also when some of it could not be drawn', () => {
  const written = after('mermaid', { _tag: 'SourceWritten', source: 'flowchart LR; A --> B' })
  expect(update(written, submitted)[1]).toMatchObject([{ step: { edit: 'importDiagram' }, says: 'Import diagram' }])
  const [arrived] = update(written, { _tag: 'Arrived', leftOut: 'Not drawn: click' })
  expect(update(arrived, submitted)).toEqual([arrived, []])
})
test('people and links come and go, but nobody that a link holds on to', () => {
  expect(after('class', { _tag: 'PersonRemoved' }).people).toHaveLength(2)
  const free = after('class', { _tag: 'LinkChanged', index: 0, link: undefined }, { _tag: 'PersonRemoved' })
  expect([free.people.length, free.links]).toEqual([1, []])
  // One person has nobody to be linked with, and the last one stays.
  expect(update(free, { _tag: 'LinkAdded' })[0]).toBe(free)
  expect(update(free, { _tag: 'PersonRemoved' })[0]).toBe(free)
  const more = after('class', { _tag: 'PersonAdded' }, { _tag: 'LinkAdded' })
  expect([more.people.length, more.links.length]).toEqual([3, 2])
})
