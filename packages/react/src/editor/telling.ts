import {
  type Connector,
  chartIn,
  contentName,
  framesOf,
  inReadingOrder,
  seriesOf,
  shapeKinds,
  wordsOnLine,
} from '@agent-whiteboard/engine'
import { colourName } from '../controls/colour-name.ts'
import { nameIn, nameWithin, perLanguage, phrase } from '../language/phrase.ts'
import { type Language, language } from '../language/speaking.ts'
import { filterSaid } from '../language/table-words.ts'
import type { WorldFrame } from './frame-properties.tsx'
import { insideOf, wordsIn } from './tree.ts'

/** What a screen reader says of a thing: what to call it, and then what it holds and what it hangs together with. */
export interface Told {
  readonly name: string
  readonly about: string
}
export interface Telling {
  readonly frame: (frame: WorldFrame) => Told
  /** What to call a frame in the middle of a sentence. */
  readonly called: (id: string) => string
  /** What to call a line in the middle of a sentence. */
  readonly wayOf: (edge: Pick<Connector, 'from' | 'to' | 'semantic'>) => string
  readonly line: (edge: Pick<Connector, 'id' | 'from' | 'to' | 'label' | 'moreLabels' | 'semantic'>) => string
}
interface Talk {
  readonly comment: { readonly at: string; readonly open: boolean }
}

const aOrAn = (kind: string): string =>
  /^[aeiou]/.test(kind) ? phrase('an {kind}', { kind }) : phrase('a {kind}', { kind })
const oneLine = (words: string): string => words.trim().replaceAll(/\s+/g, ' ')
function short(words: string, most: number): string {
  const line = oneLine(words)
  return line.length <= most ? line : `${line.slice(0, most).trimEnd()}…`
}
/** The first few by name, and how many more there are. */
function some(names: readonly string[], most: number, between = ', '): string {
  const more = names.length - most
  return more > 0
    ? phrase('{names} and {more} more', { names: names.slice(0, most).join(between), more })
    : names.join(between)
}
const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
const entities = perLanguage(() => ({
  class: phrase('class'),
  er: phrase('entity'),
  sequence: phrase('participant'),
}))
const plots = perLanguage(() => ({
  column: phrase('column chart'),
  bar: phrase('bar chart'),
  line: phrase('line chart'),
  area: phrase('area chart'),
  pie: phrase('pie chart'),
  doughnut: phrase('doughnut chart'),
  scatter: phrase('scatter chart'),
  bubble: phrase('bubble chart'),
  radar: phrase('radar chart'),
  funnel: phrase('funnel chart'),
  waterfall: phrase('waterfall chart'),
}))
const kindsOfLine = perLanguage(() => ({
  er: phrase('relation'),
  association: phrase('association'),
  inheritance: phrase('inheritance'),
  message: phrase('message'),
}))

/** What kind of thing it is, in one or two plain words. */
export function kindOf(frame: WorldFrame): string {
  const { artwork, style, entity, matrix } = frame
  if (artwork !== undefined)
    return { picture: phrase('picture'), ink: phrase('drawing'), link: phrase('link card') }[artwork.kind]
  if (matrix?.plot !== undefined) return phrase('chart')
  if (frame.kanban === 'column') return phrase('kanban column')
  if (frame.lane !== undefined) return 'swimlane'
  const content = contentName(frame)
  if (content !== undefined) return nameIn(content)
  if (frame.branches !== undefined) return phrase('mind map')
  if (entity !== undefined) return entities[entity]
  if (style?.outline !== undefined) return phrase('drawn shape')
  return style === undefined || style.preset === 'rect'
    ? phrase('frame')
    : nameWithin(nameIn(shapeKinds[style.preset].says))
}
type Inside = ReturnType<typeof insideOf>
/** What is in it, in the words of its kind. What its name says already is not said again. */
function holds(frame: WorldFrame, inside: Inside): readonly (string | undefined)[] {
  const { artwork, matrix, calendar, card, branches } = frame,
    children = inside.get(frame.id) ?? [],
    plot = frame.chart?.plot ?? matrix?.plot
  if (artwork?.kind === 'picture') return [artwork.alt === undefined ? phrase('without a description') : undefined]
  if (artwork?.kind === 'link') return [artwork.address]
  if (plot !== undefined) {
    const table = frame.source ?? matrix,
      spots = chartIn(frame)?.spots ?? [],
      titles = seriesOf(plot).map((id) => table?.columns.find((column) => column.id === id)?.label ?? '')
    const by = table?.columns.find((column) => column.id === plot.labels)?.label
    const chart =
      plot.stack === undefined
        ? plots[plot.kind]
        : plot.stack === 'percent'
          ? phrase('100% stacked {chart}', { chart: plots[plot.kind] })
          : phrase('stacked {chart}', { chart: plots[plot.kind] })
    // With one series there is no need to name it at each point.
    const points = spots.map(({ says }) => (titles.length === 1 ? says.replace(`, ${titles[0]} `, ' ') : says))
    return [
      by === undefined
        ? phrase('{chart} of {titles}', { chart, titles: some(titles, 4) })
        : phrase('{chart} of {titles} by {by}', { chart, titles: some(titles, 4), by }),
      plot.lines === undefined
        ? undefined
        : phrase('{titles} as a line on the right', {
            titles: some(
              plot.lines.map((id) => table?.columns.find((column) => column.id === id)?.label ?? ''),
              4,
            ),
          }),
      points.length === 0 ? phrase('nothing to draw') : some(points, 8, titles.length === 1 ? ', ' : '; '),
    ]
  }
  if (matrix !== undefined)
    return [
      phrase('{rows} and {columns}', {
        rows: phrase('{count} row|{count} rows', { count: matrix.rows.length }),
        columns: phrase('{count} column|{count} columns', { count: matrix.columns.length }),
      }),
      matrix.heading === false
        ? undefined
        : some(
            matrix.columns.map(({ label }) => label),
            6,
          ),
      filterSaid(matrix),
    ]
  if (calendar !== undefined) {
    const { tasks } = calendar,
      starts = tasks.map(({ start }) => start).toSorted(),
      ends = tasks.map(({ end }) => end).toSorted()
    return [
      phrase('{count} task from {start} to {end}|{count} tasks from {start} to {end}', {
        count: tasks.length,
        start: starts[0] ?? '',
        end: ends.at(-1) ?? '',
      }),
      some(
        tasks.map(({ label }) => short(label, 40)),
        5,
      ),
    ]
  }
  if (frame.kanban === 'board')
    return [
      some(
        inReadingOrder(children).map((column) => {
          const count = inside.get(column.id)?.length ?? 0
          return phrase('{column} {count} card|{column} {count} cards', { column: short(column.label, 40), count })
        }),
        8,
      ),
    ]
  if (frame.kanban === 'column')
    return [
      children.length === 0 ? phrase('no cards') : phrase('{count} card|{count} cards', { count: children.length }),
    ]
  if (card !== undefined)
    return [
      card.description === undefined ? undefined : short(card.description, 200),
      card.person === undefined ? undefined : phrase('for {person}', { person: card.person }),
      card.due === undefined ? undefined : phrase('due {due}', { due: card.due }),
      card.status,
    ]
  if (branches !== undefined) {
    const first = branches.filter(({ parent }) => parent === null).map(({ label }) => short(label, 40))
    return [phrase('{count} branch|{count} branches', { count: branches.length }), some(first, 6)]
  }
  const lanes = children.filter((one) => one.lane !== undefined)
  if (lanes.length > 0)
    return [
      phrase('swimlanes {lanes}', {
        lanes: some(
          inReadingOrder(lanes).map((lane) => {
            const count = inside.get(lane.id)?.length ?? 0
            return phrase('{lane} {count} step|{lane} {count} steps', { lane: short(lane.label, 40), count })
          }),
          8,
        ),
      }),
    ]
  if (frame.style?.preset === 'code')
    return [phrase('{count} line|{count} lines', { count: frame.label.split('\n').length })]
  return [
    children.length === 0 ? undefined : phrase('holds {count} thing|holds {count} things', { count: children.length }),
  ]
}

/**
 * What was said of a frame and what is around it. After a change to the board it is still true of nearly all of them. One
 * with others in it speaks of those too, so that is said anew each time.
 */
interface ToldBefore {
  readonly language: Language
  readonly around: readonly (string | undefined)[]
  readonly told: Told
}
const toldBefore = new WeakMap<WorldFrame, ToldBefore>()

/** Says of every frame and line what it is, so that a board can be read without seeing it. */
export function telling(
  frames: readonly WorldFrame[],
  edges: readonly Connector[],
  talks: readonly Talk[] = [],
): Telling {
  const inside = insideOf(frames),
    byId = new Map<string, WorldFrame>(frames.map((frame) => [frame.id, frame])),
    linesOf = new Map<string, Connector[]>(),
    talksOn = new Map<string, number>()
  for (const edge of edges)
    for (const id of new Set<string>(framesOf(edge))) linesOf.set(id, [...(linesOf.get(id) ?? []), edge])
  for (const { comment } of talks) {
    const id = comment.at.split('/')[0] ?? ''
    if (comment.open) talksOn.set(id, (talksOn.get(id) ?? 0) + 1)
  }
  /** Its words, or its kind when it has none. */
  const called = (id: string): string => {
    const frame = byId.get(id)
    return frame === undefined ? phrase('something deleted') : short(wordsIn(frame, inside) ?? aOrAn(kindOf(frame)), 60)
  }
  const end = (at: Connector['from']): string => ('id' in at ? called(at.id) : phrase('an empty place'))
  const wayOf = ({ from, to, semantic }: Pick<Connector, 'from' | 'to' | 'semantic'>): string => {
    const kind = semantic === undefined ? phrase('line') : kindsOfLine[semantic.kind]
    return phrase('{kind} from {from} to {to}', { kind, from: end(from), to: end(to) })
  }
  const goes = (frame: WorldFrame): string | undefined => {
    const lines = linesOf.get(frame.id)
    if (lines === undefined) return undefined
    const each = lines.map((edge) => {
      const { from, to } = edge,
        words = wordsOnLine(edge).join(', ')
      const isFrom = 'id' in from && from.id === frame.id,
        isTo = 'id' in to && to.id === frame.id,
        where =
          isFrom && isTo
            ? phrase('to itself')
            : isFrom
              ? phrase('to {to}', { to: end(to) })
              : phrase('from {from}', { from: end(from) })
      return words === '' ? where : `${where} (${short(words, 40)})`
    })
    return phrase('{count} line: {each}|{count} lines: {each}', { count: lines.length, each: some(each, 6) })
  }
  // Every press asks for all that are in sight.
  const told = new WeakMap<WorldFrame, Told>(),
    toldLines = new WeakMap<object, string>()
  const tellFrame = (frame: WorldFrame): Told => {
    const talks = talksOn.get(frame.id),
      around = [
        talks === undefined ? undefined : phrase('{count} open comment|{count} open comments', { count: talks }),
        frame.parent === null ? undefined : phrase('in {parent}', { parent: called(frame.parent) }),
        goes(frame),
      ],
      isAlone = !inside.has(frame.id),
      before = isAlone ? toldBefore.get(frame) : undefined
    if (before?.language === language() && before.around.every((part, at) => part === around[at])) return before.told
    const words = wordsIn(frame, inside),
      kind = kindOf(frame)
    const name =
      words !== undefined && words.toLowerCase() !== kind
        ? `${short(words, 120)}, ${kind}`
        : capital(frame.style?.preset === 'note' ? phrase('empty note') : kind)
    const emojis = [...Map.groupBy(frame.reactions ?? [], ({ emoji }) => emoji)]
    const about = [
      frame.alt === words ? undefined : frame.alt && oneLine(frame.alt),
      // On a board of notes the colour often says who wrote it or what it is about.
      frame.style?.preset === 'note' && frame.style.fill !== 'none' ? colourName(frame.style.fill) : undefined,
      ...holds(frame, inside),
      frame.tags && phrase('tagged {map}', { map: frame.tags.map(({ name }) => name).join(', ') }),
      emojis.length === 0 ? undefined : emojis.map(([emoji, by]) => `${emoji} ${by.length}`).join(', '),
      ...around,
      frame.link && phrase('links to {link}', { link: frame.link }),
      frame.locked ? phrase('locked') : undefined,
      frame.hidden === true ? phrase('hidden when presenting') : undefined,
      frame.grows === true ? phrase('grows with its contents') : undefined,
    ]
    const now = { name, about: about.filter((part) => part !== undefined && part !== '').join('; ') }
    if (isAlone) toldBefore.set(frame, { language: language(), around, told: now })
    return now
  }
  return {
    called,
    wayOf: (edge) => phrase('the {edge}', { edge: wayOf(edge) }),
    frame: (frame) => {
      const known = told.get(frame) ?? tellFrame(frame)
      told.set(frame, known)
      return known
    },
    line: (edge) => {
      const before = toldLines.get(edge)
      if (before !== undefined) return before
      const talks = talksOn.get(edge.id),
        words = wordsOnLine(edge).join(', '),
        way = wayOf(edge),
        said = words === '' ? capital(way) : `${short(words, 120)}, ${way}`,
        now =
          talks === undefined
            ? said
            : `${said}; ${phrase('{count} open comment|{count} open comments', { count: talks })}`
      toldLines.set(edge, now)
      return now
    },
  }
}
