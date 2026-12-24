import { refuse } from '../../kernel/define/refusal.ts'
import type { Diagram } from '../../model/diagram.ts'
import type { Notes } from '../notes.ts'
import { called, isSpoken, type No, type Opened, statementsOf, strange, wrong } from './source.ts'
import { wordsOf } from './words.ts'

/** A text that stands beside a diagram. */
export interface Aside {
  /** Whose it is, by key. */
  readonly of: readonly string[]
  readonly text: string
  /** How many messages come before it. */
  readonly after: number
}
/** Messages that belong together, such as those of a loop. */
export interface Span {
  readonly title: string
  readonly first: number
  readonly last: number
  /** How many levels of others are in it. */
  readonly levels: number
}
export interface ReadDiagram {
  readonly kind: 'diagram'
  readonly diagram: Omit<Diagram, 'x' | 'y'>
  readonly asides: readonly Aside[]
  readonly spans: readonly Span[]
}
const known =
  'A sequence diagram takes participant A as Name, A->>B: words, A-->>B: words for an answer, Note over A: words, and loop, alt, opt and par with an end'
const mostThings = 1000,
  mostLevels = 20

interface Open {
  title: string
  first: number
  levels: number
  /** Its messages are drawn, but not what is around them. */
  readonly isPlain: boolean
}
/** Where the arrow of a message is. One with a cross can also be part of a name, so it is looked for last. */
const arrowIn = (line: string) => /(<<)?--?(?:>>|>|\))/.exec(line) ?? /--?x/.exec(line)

export function readSequence({ body }: Opened, notes: Notes): ReadDiagram | No {
  const people = new Map<string, { readonly key: string; label: string }>(),
    relations: Diagram['relations'][number][] = [],
    asides: Aside[] = [],
    spans: Span[] = [],
    open: Open[] = []
  const person = (name: string) => {
    const there = people.get(name) ?? { key: `p${people.size}`, label: name }
    people.set(name, there)
    return there
  }
  const textOf = (written: string): string => {
    const words = wordsOf(written, notes)
    if (words?.runs !== undefined) notes.add('Bold or slanted words on a message')
    return words?.label ?? ''
  }
  const shut = ({ title, first, levels, isPlain }: Open): void => {
    const last = relations.length - 1
    if (isPlain) return
    if (last < first) notes.add(`The box ${called(title)}, which has no messages in it`)
    else spans.push({ title, first, last, levels })
  }
  const begin = (word: string, said: string, isPlain = false): No | undefined => {
    if (open.length >= mostLevels) return wrong(`${word} ${said}`, `Put at most ${mostLevels} boxes inside each other`)
    const title = [word, textOf(said)].filter((one) => one !== '').join(' ')
    open.push({ title, first: relations.length, levels: 0, isPlain })
    // Every box around it makes room for one more title.
    if (!isPlain)
      for (const [i, one] of open.entries())
        one.levels = Math.max(one.levels, open.slice(i + 1).filter((other) => !other.isPlain).length)
    return undefined
  }
  const read = (line: string): No | undefined => {
    const [, word = '', said = ''] = /^(\w+)(?:\s+(\S.*))?$/s.exec(line) ?? []
    switch (word.toLowerCase()) {
      case 'participant':
      case 'actor': {
        const [name = '', ...others] = said.split(/\s+as\s+/),
          [, id = name, more] = /^([^@]+)@(\{.*\})$/.exec(name) ?? []
        if (id.trim() === '') return strange(line, known)
        if (more !== undefined) notes.add('The kind of a participant')
        const label = textOf(others.join(' as '))
        if (label !== '') person(id.trim()).label = label
        else person(id.trim())
        if (word === 'actor') notes.add('The figure of an actor, drawn as a box')
        return undefined
      }
      case 'autonumber':
        return undefined
      case 'activate':
      case 'deactivate':
        notes.add('A bar that shows who is busy')
        return undefined
      case 'loop':
      case 'alt':
      case 'opt':
      case 'par':
      case 'critical':
      case 'break':
        return begin(word, said)
      case 'rect':
        notes.add('A coloured background')
        return begin(word, '', true)
      case 'box':
        notes.add(`The box ${called(said)} around participants`)
        return begin(word, '', true)
      case 'else':
      case 'and':
      case 'option': {
        const last = open.at(-1)
        if (last === undefined || last.isPlain)
          return wrong(line, `There is no ${word === 'and' ? 'par' : 'alt'} open here`)
        shut(last)
        last.title = [word, textOf(said)].filter((one) => one !== '').join(' ')
        last.first = relations.length
        last.levels = 0
        return undefined
      }
      case 'end': {
        const last = open.pop()
        if (last === undefined) return wrong(line, 'There is nothing to end here')
        shut(last)
        return undefined
      }
      case 'create':
        notes.add('When a participant comes in')
        return said === '' ? strange(line, known) : read(said)
      case 'destroy':
        notes.add('When a participant goes away')
        return undefined
      case 'link':
      case 'links':
      case 'properties':
        notes.add('The links of a participant')
        return undefined
      case 'note': {
        const [, , whose = '', text = ''] = /^(left of|right of|over)\s+([^:]+):(.*)$/is.exec(said) ?? []
        if (whose === '') return strange(line, known)
        const of = whose.split(',').map((one) => person(one.trim()).key)
        asides.push({ of, text: textOf(text), after: relations.length })
        return undefined
      }
      default:
        return message(line)
    }
  }
  const message = (line: string): No | undefined => {
    const colon = line.indexOf(':'),
      ends = colon < 0 ? line : line.slice(0, colon),
      arrow = arrowIn(ends)
    if (arrow === null) return strange(line, known)
    const [drawn, both] = arrow,
      from = ends.slice(0, arrow.index).trim(),
      to = ends.slice(arrow.index + drawn.length).trim()
    const name = to.replace(/^[+-]\s?/, ''),
      label = colon < 0 ? '' : textOf(line.slice(colon + 1))
    if (from === '' || name === '') return strange(line, known)
    if (name !== to) notes.add('A bar that shows who is busy')
    if (both !== undefined) notes.add('The second head of an arrow that goes both ways')
    if (drawn.endsWith('x')) notes.add('The cross at the end of a lost message')
    const [a, b] = [person(from), person(name)]
    if (a === b) {
      notes.add('The arrow of a message to oneself, whose words stand beside the diagram')
      asides.push({ of: [a.key], text: label, after: relations.length })
      return undefined
    }
    relations.push({
      ...{ kind: 'message', from: a.key, to: b.key, label },
      ...(drawn.includes('--') && { dash: 'dashed' }),
    })
    return undefined
  }
  for (const line of statementsOf(body)) {
    if (isSpoken(line, notes)) continue
    const refused = read(line)
    if (refused !== undefined) return refused
    if (Math.max(people.size, relations.length, asides.length, spans.length) >= mostThings)
      return wrong(
        line,
        `A sequence diagram has fewer than ${mostThings} messages and notes. Leave some out, from this line on`,
      )
  }
  const left = open.at(-1)
  if (left !== undefined) return wrong(left.title, 'Close this with end')
  if (people.size === 0) return refuse('invalid', 'Write at least one message, such as A->>B: Hello')
  return {
    kind: 'diagram',
    diagram: { kind: 'sequence', participants: [...people.values()], relations },
    asides: asides.filter(({ text }) => text !== ''),
    // The outer ones first, so that the inner ones are drawn over them.
    spans: spans.toSorted((a, b) => b.levels - a.levels),
  }
}
