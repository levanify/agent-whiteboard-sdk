import { refuse } from '../../kernel/define/refusal.ts'
import type { Notes } from '../notes.ts'
import { type BoxLook, boxLook, rulesOf } from './css.ts'
import { type Arrow, deepest, type Graph, type Group, mostSteps, type Step, tooDeep, type Way, wayOf } from './graph.ts'
import { called, isSpoken, type No, type Opened, statementsOf, strange, wrong } from './source.ts'
import { type Words, wordsOf } from './words.ts'

const known =
  'A state diagram takes states such as Waiting and state "Long name" as s1, arrows such as [*] --> Waiting and Waiting --> Done : paid, states inside state Name { … }, and notes'
const ink = '#192738'
const signs = {
  start: { preset: 'ellipse', size: { width: 28, height: 28 }, look: { fill: ink, borderColour: ink } },
  end: {
    preset: 'ellipse',
    size: { width: 28, height: 28 },
    look: { fill: '#ffffff', borderColour: ink, borderWidth: 7 },
  },
  choice: { preset: 'diamond', size: { width: 48, height: 48 }, look: {} },
} as const
type Sign = keyof typeof signs | 'fork' | 'join'

interface State {
  readonly id: string
  words: Words | undefined
  sign: Sign | undefined
  isNote?: true
  group: string | undefined
  readonly classes: Set<string>
  look: BoxLook
}
const tooMany = () =>
  refuse('invalid', `A state diagram has at least one state, and at most ${mostSteps} states and arrows`)

export function readStates({ body }: Opened, notes: Notes): Graph | No {
  const states = new Map<string, State>(),
    composite = new Map<string, Way | undefined>(),
    open: string[] = [],
    arrows: Arrow[] = [],
    styles = new Map<string, BoxLook>()
  let way: Way = 'down',
    /** A note over several lines. */
    note: { readonly of: string; readonly lines: string[] } | undefined
  const stateOf = (written: string, isFrom = false): State => {
    const [name = '', ...classes] = written.split(':::'),
      box = open.at(-1),
      sign = name === '[*]' ? (isFrom ? 'start' : 'end') : undefined,
      id = sign === undefined ? name : ` ${sign} ${box ?? ''}`
    const there: State = states.get(id) ?? {
      ...{ id, words: sign && { label: '' }, sign, group: undefined, classes: new Set(), look: {} },
    }
    if (there.group === undefined && box !== undefined && box !== id && !isInside(box, id)) there.group = box
    for (const one of classes) there.classes.add(one)
    states.set(id, there)
    return there
  }
  const isInside = (id: string, box: string): boolean => {
    for (let at: string | undefined = id; at !== undefined; at = states.get(at)?.group) if (at === box) return true
    return false
  }
  const describe = (state: State, written: string): void => {
    const words = wordsOf(written, notes)
    if (words === undefined) return
    state.words = state.words === undefined ? words : { label: `${state.words.label}\n${words.label}` }
  }
  const addNote = (of: string, written: string): void => {
    const words = wordsOf(written, notes)
    if (words === undefined) return
    const id = ` note ${states.size}`,
      whose = stateOf(of)
    states.set(id, {
      ...{ id, words, sign: undefined, classes: new Set(), look: {} },
      isNote: true,
      group: whose.group,
    })
    arrows.push({ from: whose.id, to: id, label: '', look: { dash: 'dashed', toHead: 'none' } })
  }
  for (const line of statementsOf(body)) {
    if (note !== undefined) {
      if (/^end\s+note$/.test(line)) {
        addNote(note.of, note.lines.join('\n'))
        note = undefined
      } else note.lines.push(line)
      continue
    }
    if (isSpoken(line, notes)) continue
    if (states.size > mostSteps || arrows.length > mostSteps) return tooMany()
    if (line === '}') {
      if (open.pop() === undefined) return wrong(line, 'There is no state to close here')
      continue
    }
    if (line === '--') {
      notes.add('The line between states that go on at the same time')
      continue
    }
    if (/^(?:hide\s+empty\s+description|scale\s+\d{1,6}(?:\s+width)?)$/.test(line)) continue
    const turned = /^direction\s+(\S+)$/.exec(line)?.[1]
    if (turned !== undefined) {
      const next = wayOf(turned),
        box = open.at(-1)
      if (next === undefined) return strange(line, known)
      if (box === undefined) way = next
      else composite.set(box, next)
      continue
    }
    const [, styled, ids = '', value = ''] =
      /^(classDef|class|style)\s+([^\s,]+(?:\s?,\s?[^\s,]+)*)\s+(\S.*)$/.exec(line) ?? []
    if (styled !== undefined) {
      for (const id of ids.split(',').map((one) => one.trim()))
        if (styled === 'class') stateOf(id).classes.add(value.trim())
        else if (styled === 'style') stateOf(id).look = { ...stateOf(id).look, ...boxLook(rulesOf(value), notes) }
        else styles.set(id, { ...styles.get(id), ...boxLook(rulesOf(value), notes) })
      continue
    }
    const [, whose, said] = /^note\s+(?:left|right)\s+of\s+([^\s:]+)(?:\s*:\s*(\S.*))?$/i.exec(line) ?? []
    if (whose !== undefined) {
      if (said === undefined) note = { of: whose, lines: [] }
      else addNote(whose, said)
      continue
    }
    if (/^state\s/.test(line)) {
      const isOpen = line.endsWith('{'),
        named = line.slice(5, isOpen ? -1 : undefined).trim()
      const [, title, alias] = /^"([^"]*)"\s+as\s+(\S+)$/.exec(named) ?? [],
        [, id = alias, sign] =
          /^([^\s"<[]+)(?:\s*(?:<<|\[\[)(fork|join|choice|start|end)(?:>>|\]\]))?$/.exec(named) ?? []
      if (id === undefined) return strange(line, known)
      const state = stateOf(id)
      if (title !== undefined) state.words = wordsOf(title, notes)
      if (sign !== undefined) state.sign = sign as Sign
      if (isOpen) {
        if (open.length >= deepest) return tooDeep()
        composite.set(state.id, composite.get(state.id))
        open.push(state.id)
      }
      continue
    }
    const at = line.indexOf('-->'),
      from = at < 0 ? undefined : /^\S+$/.exec(line.slice(0, at).trim())?.[0],
      [, to, label = ''] =
        at < 0 ? [] : (/^([^\s:]+(?::::[\w-]+)?)(?:\s*:\s*(\S.*))?$/.exec(line.slice(at + 3).trim()) ?? [])
    if (from !== undefined && to !== undefined) {
      const [a, b] = [stateOf(from, true), stateOf(to)]
      if (a === b) notes.add(`The arrow from ${called(a.id)} to itself`)
      else {
        const words = label === '' ? { label } : wordsOf(label, notes)
        if (words?.runs !== undefined) notes.add('Bold or slanted words on an arrow')
        arrows.push({ from: a.id, to: b.id, label: words?.label ?? '', look: {} })
      }
      continue
    }
    const [, id, more] = /^([^\s:"]+(?::::[\w-]+)?)(?:\s*:\s*(\S.*))?$/.exec(line) ?? []
    if (id === undefined) return strange(line, known)
    const state = stateOf(id)
    if (more !== undefined) describe(state, more)
  }
  if (note !== undefined) return refuse('invalid', 'Close the note with end note')
  const last = open.at(-1)
  if (last !== undefined) return refuse('invalid', `Close the state ${called(last)} with }`)
  if (states.size === 0 || states.size > mostSteps || arrows.length > mostSteps) return tooMany()

  const dressed = ({ classes, look }: State): BoxLook => {
    for (const one of classes) if (!styles.has(one)) notes.add(`The class ${called(one)}, which has no classDef`)
    return Object.assign({}, ...Array.from(classes, (one) => styles.get(one)), look)
  }
  const wayIn = (id: string | undefined): Way =>
    id === undefined ? way : (composite.get(id) ?? wayIn(states.get(id)?.group))
  const steps: Step[] = [],
    groups: Group[] = []
  for (const state of states.values()) {
    const { id, words = { label: id }, sign, group, isNote } = state,
      look = dressed(state)
    if (composite.has(id)) groups.push({ id, group, words, look, way: composite.get(id) })
    else if (sign === 'fork' || sign === 'join') {
      const isAcross = wayIn(group) === 'right' || wayIn(group) === 'left'
      steps.push({
        ...{ id, group, words: { label: '' }, preset: 'rect', look: { fill: ink, borderColour: ink, ...look } },
        size: isAcross ? { width: 10, height: 160 } : { width: 160, height: 10 },
      })
    } else if (sign !== undefined)
      steps.push({ ...{ id, group, words: { label: '' } }, ...signs[sign], look: { ...signs[sign].look, ...look } })
    else steps.push({ id, group, words, look, preset: isNote ? 'note' : 'rounded' })
  }
  const drawn = arrows.filter(({ from, to }) => {
    const isDrawn = !isInside(from, to) && !isInside(to, from)
    if (!isDrawn) notes.add(`The arrow between ${called(from)} and ${called(to)}, where one is inside the other`)
    return isDrawn
  })
  return { kind: 'graph', steps, groups, arrows: drawn, way }
}
