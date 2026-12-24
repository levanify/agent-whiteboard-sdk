import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Notes } from '../notes.ts'
import { type BoxLook, boxLook, type LineLook, lineLook, rulesOf } from './css.ts'
import {
  type Arrow,
  deepest,
  type Graph,
  type Group,
  mostSteps,
  type Step,
  tooDeep,
  tooLarge,
  type Way,
  wayOf,
} from './graph.ts'
import { brackets, type Drawn, namedShape } from './shapes.ts'
import { called, isSpoken, type No, type Opened, statementsOf, strange, wrong } from './source.ts'
import { type Words, wordsOf } from './words.ts'

const known =
  'A flowchart takes steps such as A[Text], A(Text), A([Text]) and A{Text}, arrows such as A --> B, A -->|text| B and A -.-> B, boxes such as subgraph Sales … end, and classDef, class, style and click'
/** Never more signs than a hand writes, so that no text takes long to read. */
const whole = /\s*([xo<]?)(-{2,40}[-xo>]|={2,40}[=xo>]|-?\.{1,40}-[xo>]?|~{3,40})/y,
  half = /\s*([xo<]?)(--|==|-\.)/y,
  otherHalf = { '--': /-{2,40}[-xo>]/g, '==': /={2,40}[=xo>]/g, '-.': /\.{1,40}-[xo>]?/g }
const name = /\s*((?:[\p{L}\p{M}\p{N}_$#!?*+%\\/]|-(?=[\p{L}\p{N}_])|[.:'](?=[\p{L}\p{N}_])|\.(?=\/))+)/uy,
  lineName = /\s*([\w-]{1,200})@(?=[xo<]?[-=~.])/y,
  className = /\s*:::([\w-]+)/y,
  and = /\s*&/y,
  rest = /\s*/y
const headOf: Readonly<Record<string, Arrow['look']['toHead']>> = {
  x: 'bar',
  o: 'circle',
  '>': undefined,
  '<': 'triangle',
}

interface Made {
  readonly id: string
  words: Words | undefined
  drawn: Drawn | undefined
  readonly classes: Set<string>
  look: BoxLook
  link?: string
  group: string | undefined
}
interface Box extends Made {
  way: Way | undefined
  readonly mentions: Set<string>
}
interface Line {
  readonly arrow: Arrow
  readonly name: string | undefined
}

/** Where the bracket that was opened before `at` ends, or -1. */
function closing(line: string, at: number, open: string, close: string): number {
  if (open.length > 1) return line.indexOf(close, at)
  let depth = open === '>' ? -Infinity : 1
  for (let i = at; i < line.length; i++) {
    if (line[i] === close && (depth === -Infinity || --depth === 0)) return i
    if (line[i] === open) depth++
  }
  return -1
}
interface Written {
  readonly id: string
  readonly end: number
  readonly words?: Words | undefined
  readonly drawn?: Drawn
  readonly picture?: true
}
/** The properties in A@{ shape: diamond, label: "Text" }. */
const property = /([\w-]{1,40})\s?:\s{0,9}(?:"([^"]*)"|'([^']*)'|([^,\n"}]*))/g
const propertiesOf = (written: string): ReadonlyMap<string, string> =>
  new Map(Array.from(written.matchAll(property), ([, key = '', a, b, c]) => [key, (a ?? b ?? c ?? '').trim()]))

function stepAt(line: string, at: number, notes: Notes): Written | No {
  name.lastIndex = at
  const id = name.exec(line)?.[1]
  if (id === undefined) return strange(line, known)
  const from = name.lastIndex
  if (line.startsWith('@{', from)) {
    const end = line.indexOf('}', from)
    if (end < 0) return strange(line, known)
    const all = propertiesOf(line.slice(from + 2, end)),
      said = all.get('label'),
      isPicture = all.has('img') || all.has('icon')
    if (isPicture) notes.add('The picture of a step')
    return {
      ...{ id, end: end + 1, words: said === undefined ? undefined : wordsOf(`"${said}"`, notes) },
      drawn: namedShape(all.get('shape') ?? 'rect'),
    }
  }
  const fits = brackets.filter(([open]) => line.startsWith(open, from))
  if (fits.length === 0) return { id, end: from }
  for (const [open, close, drawn] of fits) {
    rest.lastIndex = from + open.length
    rest.exec(line)
    const start = rest.lastIndex,
      quoteEnd = line[start] === '"' ? line.indexOf('"', start + 1) + 1 : 0
    const end = line[start] === '"' && quoteEnd === 0 ? -1 : closing(line, quoteEnd || start, open, close)
    if (end < 0) continue
    const written = line.slice(start, end)
    // The longer brackets have none of their kind inside, or they would reach into the next step.
    if (quoteEnd === 0 && open.length > 1 && /[[\]{}]/.test(written)) continue
    if (quoteEnd > 0 && line.slice(quoteEnd, end).trim() !== '') continue
    const words = wordsOf(written, notes)
    return words === undefined ? wrong(line, 'A step needs a text') : { id, words, drawn, end: end + close.length }
  }
  return strange(line, known)
}

function arrowAt(line: string, at: number) {
  lineName.lastIndex = at
  const named = lineName.exec(line)?.[1],
    from = named === undefined ? at : lineName.lastIndex
  whole.lastIndex = from
  const [, before = '', drawn] = whole.exec(line) ?? []
  if (drawn !== undefined) {
    rest.lastIndex = whole.lastIndex
    rest.exec(line)
    const bar = rest.lastIndex
    if (line[bar] !== '|') return { before, drawn, said: undefined, name: named, end: whole.lastIndex }
    const quoteEnd = line[bar + 1] === '"' ? line.indexOf('"', bar + 2) : bar,
      close = quoteEnd < 0 ? -1 : line.indexOf('|', quoteEnd + 1)
    return close < 0 ? undefined : { before, drawn, said: line.slice(bar + 1, close), name: named, end: close + 1 }
  }
  half.lastIndex = from
  const [, start = '', open] = half.exec(line) ?? []
  if (open === undefined) return undefined
  rest.lastIndex = half.lastIndex
  rest.exec(line)
  const quoteEnd = line[rest.lastIndex] === '"' ? line.indexOf('"', rest.lastIndex + 1) : half.lastIndex,
    end = otherHalf[open as keyof typeof otherHalf]
  if (quoteEnd < 0) return undefined
  end.lastIndex = quoteEnd
  const found = end.exec(line)
  if (found === null) return undefined
  const said = line.slice(half.lastIndex, found.index)
  return { before: start, drawn: open === '-.' ? `-${found[0]}` : found[0], said, name: named, end: end.lastIndex }
}
function lookOf(before: string, drawn: string): Arrow['look'] {
  const last = drawn.at(-1) ?? '',
    toHead = last in headOf ? headOf[last] : 'none',
    fromHead = headOf[before]
  return {
    ...(drawn.includes('.') && { dash: 'dashed' }),
    ...(drawn.includes('=') && { width: 4 }),
    ...(fromHead && { fromHead }),
    ...(toHead && { toHead }),
  }
}
/** How many signs an arrow has more than the shortest one of its kind. */
const longerBy = (drawn: string): number =>
  drawn.includes('.') ? drawn.split('.').length - 2 : drawn.startsWith('~') ? drawn.length - 3 : drawn.length - 3

const idsIn = (written: string): readonly string[] =>
  written
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '')
const keywords = /^(subgraph|end|direction|classDef|class|style|linkStyle|click)(?=$|\s)(?!\s*(?:[[({]|--|==|-\.|&))/

export function readFlowchart({ header, body }: Opened, notes: Notes): Graph | No {
  const written = /^(?:flowchart(?:-elk)?|graph)(?:\s+(\S+))?$/.exec(header),
    way = wayOf(written?.[1] ?? 'TD')
  if (written === null || way === undefined)
    return refuse(
      'unsupported',
      `Start with flowchart TD, or flowchart LR to go to the right, and not with ${header.slice(0, 80)}`,
    )
  const steps = new Map<string, Made>(),
    boxes = new Map<string, Box>(),
    lines: Line[] = [],
    open: Box[] = [],
    styles = new Map<string, BoxLook>(),
    lineStyles = new Map<number | 'default', LineLook>(),
    flows = new Map<string, Arrow['look']>()
  const makeStep = (id: string): Made => {
    const there: Made = steps.get(id) ?? {
      ...{ id, words: undefined, drawn: undefined, classes: new Set(), look: {}, group: undefined },
    }
    steps.set(id, there)
    return there
  }
  /** A step or a box that something is said about. */
  const about = (id: string): Made => boxes.get(id) ?? makeStep(id)
  const openBox = (line: string): No | undefined => {
    if (open.length >= deepest) return tooDeep()
    const said = line.slice('subgraph'.length).trim(),
      [, id, title] = /^([^\s[(]+)\s*\[(.*)\]$/s.exec(said) ?? [],
      words = wordsOf(title ?? said, notes) ?? { label: '' }
    const key = id ?? (said.replace(/^"(.*)"$/s, '$1') || ` ${boxes.size}`)
    let box = boxes.get(key)
    if (box === undefined) {
      box = {
        ...{ id: key, words, drawn: undefined, classes: new Set(), look: {}, way: undefined, mentions: new Set() },
        group: open.at(-1)?.id,
      }
      boxes.set(key, box)
      open.at(-1)?.mentions.add(key)
    } else if (id !== undefined) box.words = words
    open.push(box)
    return boxes.size > mostSteps ? tooLarge() : undefined
  }
  const click = (line: string): No | undefined => {
    const [, ids = '', said = ''] = /^click\s+([^\s"]+)\s+(\S.*)$/s.exec(line) ?? []
    if (ids === '') return strange(line, known)
    const [, address, more = ''] = /^(?:href\s+)?"([^"]*)"(.*)$/s.exec(said) ?? []
    if (address === undefined) {
      notes.add('A click that runs a program')
      return undefined
    }
    if (more.includes('"')) notes.add('A text that shows over a step')
    if (/^https?:\/\/[^\s/?#\\@]+(?:[/?#\\]\S*)?$/i.test(address) && address.length <= 2048)
      for (const id of idsIn(ids)) about(id).link = address
    else notes.add(`The link ${called(address)}, which is no web address`)
    return undefined
  }
  const special = (word: string, line: string): No | undefined => {
    const said = line.slice(word.length).trim()
    switch (word) {
      case 'subgraph':
        return openBox(line)
      case 'end': {
        if (open.length === 0) return wrong(line, 'There is no subgraph to end here')
        open.pop()
        return undefined
      }
      case 'direction': {
        const next = wayOf(said),
          box = open.at(-1)
        if (next === undefined) return strange(line, known)
        if (box !== undefined) box.way = next
        return undefined
      }
      case 'click':
        return click(line)
      case 'linkStyle': {
        const [, which = '', rules = ''] =
          /^((?:default|\d{1,6})(?:\s?,\s?\d{1,6})*)\s+(?:interpolate\s+\w+\s+)?(\S.*)$/s.exec(said) ?? []
        if (which === '') return strange(line, known)
        const look = lineLook(rulesOf(rules), notes)
        for (const one of which.split(',')) {
          const at = one.trim() === 'default' ? 'default' : Number(one)
          lineStyles.set(at, { ...lineStyles.get(at), ...look })
        }
        return undefined
      }
      default: {
        const [, ids = '', value = ''] = /^([^\s,]+(?:\s?,\s?[^\s,]+)*)\s+(\S.*)$/s.exec(said) ?? []
        if (ids === '') return strange(line, known)
        if (word === 'class') for (const id of idsIn(ids)) for (const one of idsIn(value)) about(id).classes.add(one)
        else {
          const look = boxLook(rulesOf(value), notes)
          for (const id of idsIn(ids))
            if (word === 'classDef') styles.set(id, { ...styles.get(id), ...look })
            else about(id).look = { ...about(id).look, ...look }
        }
        return undefined
      }
    }
  }
  const lineNames = new Set<string>()
  /** Something about an arrow with a name, as in e1@{ animate: true }. */
  const ofLine = (line: string): boolean => {
    const [, id = '', written = ''] = /^([\w-]{1,200})@\{([^}]*)\}$/.exec(line) ?? []
    if (!lineNames.has(id)) return false
    for (const [key, value] of propertiesOf(written))
      if (key === 'animate' && value !== 'true') continue
      else if (key === 'animate' || key === 'animation') flows.set(id, { flow: value === 'slow' ? 'slow' : 'fast' })
      else notes.add(`The property ${key} of an arrow`)
    return true
  }
  for (const line of statementsOf(body)) {
    if (isSpoken(line, notes) || ofLine(line)) continue
    const word = keywords.exec(line)?.[1]
    if (word !== undefined) {
      const refused = special(word, line)
      if (refused !== undefined) return refused
      continue
    }
    let before: readonly string[] = [],
      here: string[] = [],
      by: ReturnType<typeof arrowAt>
    for (let at = 0; ; ) {
      const step = stepAt(line, at, notes)
      if (isRefusal(step)) return step
      let { end } = step
      const { id, words, drawn } = step,
        // A box that has ended can be named as a step can.
        there = boxes.get(id) ?? makeStep(id)
      if (words !== undefined) {
        if (there.words !== undefined && there.words.label !== words.label && !boxes.has(id))
          notes.add(`The first text of ${called(id)}, which is written twice`)
        there.words = words
      }
      if (drawn !== undefined) there.drawn = drawn
      for (className.lastIndex = end; ; end = className.lastIndex) {
        const one = className.exec(line)?.[1]
        if (one === undefined) break
        there.classes.add(one)
      }
      for (const box of open) if (box.id !== id) box.mentions.add(id)
      here.push(id)
      if (here.length > mostSteps) return tooLarge()
      and.lastIndex = end
      if (and.test(line)) {
        at = and.lastIndex
        continue
      }
      if (by !== undefined) {
        const { drawn, said } = by,
          words = said === undefined ? { label: '' } : wordsOf(said, notes)
        if (words === undefined) return wrong(line, 'An arrow needs a text between its bars')
        if (words.runs !== undefined) notes.add('Bold or slanted words on an arrow')
        const longer = longerBy(drawn),
          name = by.name
        if (name !== undefined) lineNames.add(name)
        for (const from of before)
          for (const to of here) {
            if (from === to) notes.add(`The arrow from ${called(from)} to itself`)
            else
              lines.push({
                name,
                arrow: {
                  ...{ from, to, label: words.label, look: lookOf(by.before, drawn) },
                  ...(longer > 0 && { longer }),
                  ...(drawn.startsWith('~') && { isHidden: true }),
                },
              })
            if (lines.length > mostSteps) return tooLarge()
          }
      }
      if (steps.size > mostSteps) return tooLarge()
      rest.lastIndex = end
      rest.exec(line)
      if (rest.lastIndex === line.length) break
      by = arrowAt(line, end)
      if (by === undefined) return strange(line, known)
      before = here
      here = []
      at = by.end
    }
  }
  const left = open.at(-1)
  if (left !== undefined) return refuse('invalid', `Close the subgraph ${called(left.id)} with end`)

  // A step is in the innermost box that names it, and in the first one of those that stand side by side.
  for (const box of [...boxes.values()].toReversed()) {
    const word = steps.get(box.id)
    if (word === undefined) continue
    steps.delete(box.id)
    for (const one of word.classes) box.classes.add(one)
    box.look = { ...word.look, ...box.look }
    if (word.link !== undefined) box.link ??= word.link
  }
  const isInside = (id: string, box: string): boolean => {
    for (let at: string | undefined = id; at !== undefined; at = (boxes.get(at) ?? steps.get(at))?.group)
      if (at === box) return true
    return false
  }
  const depth = (box: Box): number =>
    box.group === undefined ? 0 : 1 + depth(boxes.get(box.group) ?? { ...box, group: undefined })
  const byDepth = [...boxes.values()].map((box) => ({ box, deep: depth(box) })).toSorted((a, b) => b.deep - a.deep)
  for (const { box } of byDepth)
    for (const id of box.mentions) {
      const step = steps.get(id) ?? boxes.get(id)
      if (step !== undefined && step.group === undefined && !isInside(box.id, id)) step.group = box.id
    }
  if ([...boxes.values()].some((box) => depth(box) >= deepest)) return tooDeep()
  if (steps.size + boxes.size === 0 || steps.size + boxes.size > mostSteps) return tooLarge()

  const dressed = ({ classes, look }: Made, isStep: boolean): BoxLook => {
    for (const one of classes) if (!styles.has(one)) notes.add(`The class ${called(one)}, which has no classDef`)
    return Object.assign(
      {},
      isStep ? styles.get('default') : {},
      ...Array.from(classes, (one) => styles.get(one)),
      look,
    )
  }
  const made = Array.from(steps.values(), (step): Step => {
    const { id, words, drawn, link, group } = step
    if (drawn?.lost !== undefined) notes.add(drawn.lost)
    return {
      ...{ id, group, words: words ?? { label: id }, preset: drawn?.preset ?? 'rect' },
      look: { ...(drawn?.flipX && { flipX: true }), ...dressed(step, true) },
      ...(link !== undefined && { link }),
    }
  })
  const groups = Array.from(boxes.values(), (box): Group => {
    const { id, words, link, group, way } = box
    return {
      id,
      group,
      way,
      words: words ?? { label: id },
      look: dressed(box, false),
      ...(link !== undefined && { link }),
    }
  })
  const arrows = lines.flatMap(({ arrow, name }, i): readonly Arrow[] => {
    if (isInside(arrow.from, arrow.to) || isInside(arrow.to, arrow.from)) {
      notes.add(`The arrow between ${called(arrow.from)} and ${called(arrow.to)}, where one is inside the other`)
      return []
    }
    const style = { ...lineStyles.get('default'), ...lineStyles.get(i) },
      flow = name === undefined ? undefined : flows.get(name)
    return [{ ...arrow, look: { ...arrow.look, ...style, ...flow } }]
  })
  return { kind: 'graph', steps: made, groups, arrows, way }
}
