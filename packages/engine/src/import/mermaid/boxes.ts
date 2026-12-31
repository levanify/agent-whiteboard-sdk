import { Result } from 'effect'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { diagram, type Plain, type Relation } from '../../model/diagram.ts'
import type { Notes } from '../notes.ts'
import type { Aside, ReadDiagram } from './sequence.ts'
import { called, type No, type Opened, strange as strangeLine, wrong } from './source.ts'
import { wordsOf } from './words.ts'

const known = {
  class:
    'A class diagram takes classes such as class A and class A { +name }, members such as A : +name, and relations such as A <|-- B, A *-- B, A o-- B, A --> B : text, A ..> B and A -- B, and notes such as note for A "text"',
  er: 'An entity diagram takes relations such as A ||--o{ B : text, and attributes such as A { string name PK } with each on its own line',
}
const starts = { '||': 'one', '|o': 'zeroOrOne', '}|': 'oneOrMany', '}o': 'zeroOrMany' } as const,
  ends = { '||': 'one', 'o|': 'zeroOrOne', '|{': 'oneOrMany', 'o{': 'zeroOrMany' } as const
/** How each arrow of a class diagram reads, from its first class on or from its second one back. */
const arrows: Readonly<
  Record<string, { readonly kind: Plain | 'association' | 'inheritance'; isBack?: true; dash?: 'dashed' }>
> = {
  '<|--': { kind: 'inheritance', isBack: true },
  '--|>': { kind: 'inheritance' },
  '<|..': { kind: 'realization', isBack: true },
  '..|>': { kind: 'realization' },
  '*--': { kind: 'composition' },
  '--*': { kind: 'composition', isBack: true },
  'o--': { kind: 'aggregation' },
  '--o': { kind: 'aggregation', isBack: true },
  '-->': { kind: 'association' },
  '<--': { kind: 'association', isBack: true },
  '..>': { kind: 'dependency' },
  '<..': { kind: 'dependency', isBack: true },
  '--': { kind: 'link' },
  '..': { kind: 'link', dash: 'dashed' },
}
const drawn = Object.keys(arrows)
  .map((one) => one.replaceAll(/[|.*]/g, '\\$&'))
  .join('|')
const between = new RegExp(`^(\\w+)\\s*(?:"([^"]*)"\\s*)?(${drawn})\\s*(?:"([^"]*)"\\s*)?(\\w+)(?:\\s*:\\s*(\\S.*))?$`)
const bare = (written: string): string => written.trim().replace(/^"(.*)"$/s, '$1')
/** Nothing where nothing is written. */
const some = (written: string | undefined): string | undefined => (written?.trim() ? written.trim() : undefined)

function classRelation(line: string): Relation | undefined {
  const [, a, atA, arrow = '', atB, b, said = ''] = between.exec(line) ?? [],
    look = arrows[arrow]
  if (a === undefined || b === undefined || look === undefined) return undefined
  const { kind, isBack, dash } = look,
    [from, to] = isBack === true ? [b, a] : [a, b],
    [first, last] = isBack === true ? [some(atB), some(atA)] : [some(atA), some(atB)]
  return {
    ...{ from, to, kind, label: bare(said) },
    ...(dash && { dash }),
    ...((first ?? last) !== undefined && { counts: { ...(first && { from: first }), ...(last && { to: last }) } }),
  }
}
function entityRelation(line: string): Relation | undefined {
  const parts = /^([\w-]+)\s+(\|\||\|o|\}\||\}o)(--|\.\.)(\|\||o\||\|\{|o\{)\s+([\w-]+)(?:\s*:\s*(\S.*))?$/.exec(line)
  const [, from, start, middle, end, to, said = ''] = parts ?? []
  if (from === undefined || to === undefined) return undefined
  return {
    ...{ from, to, label: bare(said), kind: 'er' },
    start: starts[start as keyof typeof starts],
    end: ends[end as keyof typeof ends],
    ...(middle === '..' && { dash: 'dashed' }),
  }
}
/** A line in the braces of an entity: a type, a name, the keys it is part of and what is said about it. */
function attribute(line: string): string | undefined {
  const [, type, name, keys, said] =
    /^(\S+)\s+([^\s"]+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?$/.exec(line) ?? []
  if (type === undefined || name === undefined) return undefined
  return [type, name, keys, some(said) && `(${said})`].filter((one) => one).join(' ')
}

interface Box {
  label: string
  /** What kind of class it is, such as an interface. */
  sort?: string
  readonly members: string[]
}
const sortOf = (line: string): string | undefined => /^<<\s*(\w[\w -]*?)\s*>>$/.exec(line)?.[1]

/** Mermaid writes List of int as List~int~. */
const generic = (text: string): string => text.replaceAll(/~([^~\s]{0,200})~/g, '<$1>')
/** Lines of a class or entity diagram that say how it looks. */
const looks: Readonly<Record<string, string>> = {
  ...{ style: 'A style of one box', classDef: 'A style', cssClass: 'A style of one box' },
  ...{ click: 'A click on a box', link: 'A click on a box', callback: 'A click on a box' },
}

/** What a Mermaid class or entity diagram says. */
export function readBoxes({ header, body }: Opened, notes: Notes): ReadDiagram | No {
  const lines = body
    .replaceAll(/^[ \t]*%%.*$/gm, '')
    .split(/[;\n]/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const kind = header.startsWith('classDiagram') ? 'class' : 'er',
    boxes = new Map<string, Box>(),
    asides: Aside[] = [],
    relations: Relation[] = []
  const strange = (line: string) => strangeLine(line, known[kind])
  const boxOf = (name: string): Box => {
    const box = boxes.get(name) ?? { label: name, members: [] }
    boxes.set(name, box)
    return box
  }
  /** Whether it can be written in a box. */
  const write = (box: Box, line: string): boolean => {
    const sort = kind === 'class' ? sortOf(line) : undefined,
      member = kind === 'class' ? generic(line) : attribute(line)
    if (sort !== undefined) box.sort = sort
    else if (member !== undefined) box.members.push(member)
    return member !== undefined
  }
  /** Whether it says something that is not drawn as a box or a line. */
  const isAside = (line: string): boolean => {
    const [word = ''] = /^\w+/.exec(line) ?? []
    if (/^(?:direction\s+(?:TB|TD|BT|LR|RL)|acc(?:Title|Descr)\s?:.*)$/.test(line)) {
      notes.once(line.startsWith('d') ? 'The direction' : 'A description for screen readers')
      return true
    }
    if (/^title\s/.test(line)) return false
    if (Object.hasOwn(looks, word) && /^\w+\s+[^\s:{]/.test(line) && !/(?:--|\.\.)/.test(line.split('"')[0] ?? '')) {
      notes.add(looks[word] ?? '')
      return true
    }
    const [, whose, said] = (kind === 'class' && /^note\s+(?:for\s+(\w+)\s+)?"([^"]*)"$/.exec(line)) || []
    if (said === undefined) return false
    const text = wordsOf(`"${said}"`, notes)?.label ?? ''
    if (whose !== undefined) boxOf(whose)
    if (text !== '') asides.push({ of: whose === undefined ? [] : [whose], text, after: 0 })
    return true
  }
  const opening =
    kind === 'class' ? /^class\s+(\w+)(?:\["([^"]+)"\])?\s*(\{.*)?$/ : /^([\w-]+)(?:\["?([^\]"]+)"?\])?\s*(\{.*)?$/
  let open: Box | undefined,
    isInSpace = false
  for (const whole of lines) {
    if (open !== undefined) {
      if (whole === '}') open = undefined
      else if (!write(open, whole)) return strange(whole)
      continue
    }
    if (isAside(whole)) continue
    const space = kind === 'class' ? /^namespace\s+([^\s{]+)\s*\{$/.exec(whole)?.[1] : undefined
    if (space !== undefined || (isInSpace && whole === '}')) {
      if (space !== undefined) notes.add(`The box ${called(space)} around classes`)
      isInSpace = space !== undefined
      continue
    }
    // The names without what they are generic over, and without their style.
    const colon = /\{|(?<!:):(?!:)/.exec(whole)?.index ?? whole.length,
      named = new Map<string, string>()
    const line =
      whole
        .slice(0, colon)
        .replaceAll(/(\w{1,256})~([^~\s]{0,200})~/g, (_, name: string, over: string) => {
          named.set(name, `${name}<${over}>`)
          return name
        })
        .replaceAll(/(\w|\])\s?:::[\w-]+/g, (_, end: string) => {
          notes.add('A style of one box')
          return end
        }) + whole.slice(colon)
    const link = kind === 'class' ? classRelation(line) : entityRelation(line)
    if (link !== undefined) {
      // In the order they are written, which is not always the one the arrow goes.
      const [first, last] = line.startsWith(link.from) ? [link.from, link.to] : [link.to, link.from]
      boxOf(first)
      boxOf(last)
      for (const [name, label] of named) boxOf(name).label = label
      if (link.from === link.to) notes.add(`The line from ${called(link.from)} to itself`)
      else relations.push(link)
      continue
    }
    const [, name, label, braces] = opening.exec(line) ?? []
    if (name !== undefined) {
      const box = boxOf(name),
        isShut = braces?.endsWith('}') === true,
        inside = some(braces?.slice(1, isShut ? -1 : undefined))
      box.label = label ?? named.get(name) ?? box.label
      if (inside !== undefined && !write(box, inside)) return strange(whole)
      if (braces !== undefined && !isShut) open = box
      continue
    }
    const [, sort, sorted] = /^(<<.*>>)\s*(\w+)$/.exec(line) ?? [],
      [, owner, member] = /^(\w+)\s*:\s*(\S.*)$/.exec(line) ?? []
    if (kind === 'class' && sort !== undefined && sorted !== undefined && sortOf(sort) !== undefined)
      write(boxOf(sorted), sort)
    else if (kind === 'class' && owner !== undefined && member !== undefined) write(boxOf(owner), member)
    else return strange(whole)
  }
  if (open !== undefined) return wrong(open.label, 'Close these braces with }')
  if (boxes.size === 0)
    return refuse(
      'invalid',
      `Write at least one ${kind === 'class' ? 'class, such as class A' : 'relation, such as A ||--o{ B : has'}`,
    )
  const participants = Array.from(boxes, ([key, { label, sort, members }]) => ({
    ...{ key, label: sort === undefined ? label : `«${sort}»\n${label}` },
    ...(members.length > 0 && { members }),
  }))
  const parsed = readAs(diagram, { x: 0, y: 0, kind, participants, relations })
  return Result.isSuccess(parsed)
    ? { kind: 'diagram', diagram: { kind, participants, relations }, asides, spans: [] }
    : refuse(
        'invalid',
        'Use names that begin with a letter, texts that are not empty, and at most 1000 boxes and 1000 lines',
      )
}
