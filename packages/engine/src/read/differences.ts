import type { Comment } from '../drawing/model/margin.ts'
import { isRefusal } from '../kernel/define/refusal.ts'
import { routeEach } from '../layout/routes.ts'
import type { Background } from '../model/background.ts'
import { commentSpot } from '../model/comment-spot.ts'
import { type Connector, turned } from '../model/connector.ts'
import { type BoardReader, type Frame, type FrameId, scene } from '../model/frame.ts'
import { cardSays, mapSays, partsSay, reactionSays, tableSays, tagSays, the } from './content-words.ts'
import { discussionsOn } from './discussions.ts'
import { artworkSays, colourName, isSame, lineSays, linkSays, quoted, styleSays } from './look-words.ts'

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
export interface Difference {
  /** The frame, connector or comment. Undefined for something about the whole board. */
  readonly id: string | undefined
  readonly kind: 'added' | 'removed' | 'changed'
  readonly says: string
  /** Where to look. Of something that was removed, where it used to be. */
  readonly box: Box | undefined
}

interface Listed {
  readonly edge: Connector
  readonly kind: Difference['kind']
}

function nameOf(frame: Frame | undefined): string {
  if (frame === undefined) return 'a frame'
  if (frame.label.trim() !== '') return quoted(frame.label)
  if (frame.artwork?.kind === 'picture')
    return frame.artwork.alt === undefined ? 'a picture' : `the picture ${quoted(frame.artwork.alt)}`
  if (frame.artwork !== undefined) return { ink: 'a drawing', link: 'a link card' }[frame.artwork.kind]
  if (frame.chart !== undefined || frame.matrix?.plot !== undefined) return 'a chart'
  if (frame.formula !== undefined) return `the formula ${quoted(frame.formula)}`
  if (frame.matrix !== undefined) return 'a table'
  if (frame.calendar !== undefined) return 'a schedule'
  if (frame.branches !== undefined) return 'a mind map'
  if (frame.card !== undefined) return 'a card'
  if (frame.kanban !== undefined) return frame.kanban === 'board' ? 'a kanban' : 'a column'
  if (frame.lane !== undefined) return 'a lane'
  return 'a frame without text'
}
/** Whatever else a frame can have that has no sentence of its own. */
const about: Readonly<Record<string, string>> = {
  clip: 'the cutting off at the edges of',
  entity: 'the kind of',
  noteOwner: 'the author of',
  kanban: 'the kind of',
  lane: 'the direction of',
}
const changedIn = (a: object, b: object): Set<string> => {
  const before = new Map(Object.entries(a)),
    after = new Map(Object.entries(b))
  return new Set([...before.keys(), ...after.keys()].filter((key) => !isSame(before.get(key), after.get(key))))
}

function frameSays(before: Frame, after: Frame, to: BoardReader): string {
  const changed = changedIn(before, after),
    name = nameOf(after),
    says: string[] = []
  const take = (...keys: readonly string[]) => keys.filter((key) => changed.delete(key)).length > 0
  if (take('label'))
    says.push(
      before.label.trim() === ''
        ? `Wrote ${quoted(after.label)}`
        : after.label.trim() === ''
          ? `Cleared the text ${quoted(before.label)}`
          : rewrote(before.label, after.label),
    )
  if (take('parent')) {
    take('x', 'y')
    says.push(
      after.parent === null
        ? `Moved ${name} out of its frame`
        : `Moved ${name} into ${nameOf(to.frames.get(after.parent))}`,
    )
  }
  if (take('x', 'y')) says.push(`Moved ${name}`)
  if (take('width', 'height')) says.push(`Resized ${name}`)
  if (take('locked')) says.push(`${after.locked ? 'Locked' : 'Unlocked'} ${name}`)
  if (take('hidden')) says.push(`${after.hidden === true ? 'Hid' : 'Showed'} ${name} when presenting`)
  if (take('grows'))
    says.push(after.grows === true ? `Let ${name} grow with what is in it` : `Stopped ${name} from growing by itself`)
  if (take('formula') && before.formula !== undefined && after.formula !== undefined)
    says.push(`Changed the formula ${quoted(before.formula)} to ${quoted(after.formula)}`)
  if (take('style')) says.push(...styleSays(before.style, after.style, name))
  if (take('artwork')) says.push(...artworkSays(before.artwork, after.artwork, name))
  if (take('alt'))
    says.push(after.alt === undefined ? `Took the description from ${name}` : `Described what is on ${name}`)
  if (take('data')) says.push(`Changed the data that programs keep on ${name}`)
  if (take('link')) says.push(linkSays(after.link, name))
  // Somebody who writes other words also changes the runs that hold them.
  if (take('runs') && before.label === after.label) says.push(`Changed how some words of ${name} look`)
  if (take('card')) says.push(...cardSays(before.card, after.card, name))
  if (take('tags')) says.push(...tagSays(before.tags, after.tags, name))
  if (take('reactions')) says.push(...reactionSays(before.reactions, after.reactions, name))
  if (take('chart')) says.push(`Changed ${the('chart', name)}`)
  if (take('matrix')) says.push(tableSays(before.matrix, after.matrix, name))
  if (take('calendar')) says.push(partsSay(before.calendar?.tasks, after.calendar?.tasks, the('schedule', name)))
  if (take('branches')) says.push(mapSays(before.branches, after.branches, the('mind map', name)))
  if (take('mapStyle')) says.push(`Laid ${the('mind map', name)} out in another way`)
  if (take('group'))
    says.push(after.group === undefined ? `Took ${name} out of its group` : `Put ${name} in a group with others`)
  if (take('slide'))
    says.push(
      after.slide === undefined
        ? `Took ${name} from the slides`
        : before.slide === undefined
          ? `Made ${name} a slide`
          : `Gave ${name} another place among the slides`,
    )
  if (take('speakerNotes'))
    says.push(`${after.speakerNotes === undefined ? 'Cleared' : 'Changed'} the notes for ${name}`)
  if (take('staged'))
    says.push(`Set ${name} to ${after.staged ? 'show its parts one by one' : 'show all its parts at once'}`)
  for (const key of changed) says.push(`Changed ${about[key] === undefined ? '' : `${about[key]} `}${name}`)
  return sentence(says, name)
}
const rewrote = (before: string, after: string): string =>
  quoted(before) === quoted(after)
    ? `Changed more of the text ${quoted(after)}`
    : `Changed the text ${quoted(before)} to ${quoted(after)}`
/** One sentence for all that happened to one thing, which is named once. */
const sentence = ([first = '', ...rest]: readonly string[], name: string): string =>
  [first, ...rest.map((one) => one.slice(0, 1).toLowerCase() + withIt(one.slice(1), name))].join(', ')
const withIt = (says: string, name: string): string =>
  ['table', 'chart', 'schedule', 'mind map']
    .reduce((text, kind) => text.replaceAll(the(kind, name), 'it'), says)
    .replaceAll(name, 'it')

const endsOf = ({ from, to }: Pick<Connector, 'from' | 'to'>, state: BoardReader): string => {
  const [start, finish] = [from, to].map((end) =>
    'id' in end ? nameOf(state.frames.get(end.id)) : 'a place on the board',
  )
  return `${start} to ${finish}`
}
/** What a discussion is on, in words. */
export function commentedPlace(state: BoardReader, { at }: Pick<Comment, 'at'>): string {
  const spot = commentSpot(at)
  if (spot?.on === 'board') return 'the board'
  const edge = spot?.on === 'line' ? state.edges.get(spot.id) : undefined
  return edge === undefined
    ? nameOf(spot?.on === 'frame' ? state.frames.get(spot.id) : undefined)
    : `the connector from ${endsOf(edge, state)}`
}
function edgeSays(old: Connector, after: Connector, then: BoardReader, now: BoardReader): string {
  const isTurned = !isSame(old.from, old.to) && isSame([old.to, old.from], [after.from, after.to]),
    round = isTurned ? turned(old) : old,
    before = isRefusal(round) ? old : round
  const name = `the connector from ${endsOf(after, now)}`,
    says: string[] = []
  if (isTurned)
    says.push(`Turned the connector from ${endsOf(old, then)} round, so that it goes from ${endsOf(after, now)}`)
  const heldBy = ({ from, to }: Connector) => [from, to].map((end) => ('id' in end ? end.id : 'loose'))
  if (!isSame(heldBy(before), heldBy(after)))
    says.push(`Moved the connector from ${endsOf(before, then)}, so that it goes from ${endsOf(after, now)}`)
  else if (!isSame([before.from, before.to], [after.from, after.to])) says.push(`Moved the ends of ${name}`)
  const labels = ({ label, moreLabels = [] }: Connector) =>
    new Map<string, string>([['', label], ...moreLabels.map(({ id, text }) => [id, text] as const)])
  const [was, is] = [labels(before), labels(after)]
  for (const which of new Set([...was.keys(), ...is.keys()])) {
    const [old, next] = [was.get(which) ?? '', is.get(which) ?? '']
    if (old === next) continue
    says.push(
      next.trim() === ''
        ? `Cleared the text ${quoted(old)} on ${name}`
        : old.trim() === ''
          ? `Wrote ${quoted(next)} on ${name}`
          : `${rewrote(old, next)} on ${name}`,
    )
  }
  says.push(...lineSays(before, after, name))
  return says.length === 0 ? `Changed ${name}` : sentence(says, name)
}

const patternWords = { plain: 'no dots', dots: 'dots', lines: 'lines', squares: 'squares' } as const
function backgroundSays(now: Background | undefined): string {
  if (now === undefined) return 'Gave the board its usual background'
  const { colour, pattern } = now,
    parts = [colour && colourName(colour), pattern && patternWords[pattern]].filter((one) => one !== undefined)
  return `Gave the board another background: ${parts.join(' with ')}`
}

/** What changed between two versions of a board, in the order of its layers and in plain words. */
export function differences(before: BoardReader, after: BoardReader): readonly Difference[] {
  const result: Difference[] = [],
    then = scene(before),
    now = scene(after)
  const placed = new Map<string, Box>(
    [...then, ...now].map(({ id, x, y, width, height }) => [id, { x, y, width, height }]),
  )
  if (!isSame(before.theme, after.theme)) {
    const says =
      after.theme === undefined ? 'Took the theme off the board' : `Gave the board the theme ${after.theme.name}`
    result.push({ id: undefined, kind: 'changed', says, box: undefined })
  }
  if (!isSame(before.background, after.background))
    result.push({ id: undefined, kind: 'changed', says: backgroundSays(after.background), box: undefined })
  for (const [id, frame] of after.frames) {
    const old = before.frames.get(id)
    if (old === undefined) result.push({ id, kind: 'added', says: `Added ${nameOf(frame)}`, box: placed.get(id) })
    else if (changedIn(old, frame).size > 0)
      result.push({ id, kind: 'changed', says: frameSays(old, frame, after), box: placed.get(id) })
  }
  for (const [id, frame] of before.frames)
    if (!after.frames.has(id))
      result.push({ id, kind: 'removed', says: `Removed ${nameOf(frame)}`, box: placed.get(id) })
  const shared = (state: BoardReader, other: BoardReader): readonly FrameId[] =>
    [...state.frames.keys()].filter((id) => other.frames.has(id))
  if (!isSame(shared(before, after), shared(after, before)))
    result.push({ id: undefined, kind: 'changed', says: 'Changed which frames are in front', box: undefined })

  const edges = (state: BoardReader, frames: typeof now, list: readonly Listed[]) => {
    const ways = list.length === 0 ? [] : routeEach(state.edges.values(), frames),
      wayOf = new Map(ways.map(({ edge, path }) => [edge.id, path]))
    for (const { edge, kind } of list) {
      const path = wayOf.get(edge.id)
      const old = before.edges.get(edge.id)
      result.push({
        id: edge.id,
        kind,
        says:
          kind === 'changed' && old !== undefined
            ? edgeSays(old, edge, before, after)
            : `${kind === 'added' ? 'Connected' : 'Disconnected'} ${endsOf(edge, state)}`,
        box: path === undefined || isRefusal(path) ? undefined : around(path.points),
      })
    }
  }
  edges(
    after,
    now,
    [...after.edges.values()].flatMap((edge): Listed[] => {
      const old = before.edges.get(edge.id)
      return old !== undefined && isSame(old, edge) ? [] : [{ edge, kind: old === undefined ? 'added' : 'changed' }]
    }),
  )
  edges(
    before,
    then,
    [...before.edges.values()].flatMap((edge): Listed[] =>
      after.edges.has(edge.id) ? [] : [{ edge, kind: 'removed' }],
    ),
  )

  const had = new Map(before.margin.comments.map((comment) => [comment.id, comment])),
    has = new Map(after.margin.comments.map((comment) => [comment.id, comment]))
  const boxes = (state: BoardReader, frames: typeof now) =>
    new Map(
      discussionsOn(state, frames).map(({ comment, spot, x, y }) => [
        comment.id,
        (spot.on === 'frame' ? placed.get(spot.id) : undefined) ?? { x: x - 12, y: y - 12, width: 24, height: 24 },
      ]),
    )
  const [spoken, speaks] = [boxes(before, then), boxes(after, now)]
  for (const comment of new Map([...had, ...has]).values()) {
    const old = had.get(comment.id),
      next = has.get(comment.id)
    if (isSame(old, next)) continue
    const state = next === undefined ? before : after,
      words = `${quoted(comment.text)} by ${comment.byName} on ${commentedPlace(state, comment)}`,
      place = (next === undefined ? spoken : speaks).get(comment.id)
    const kind = old === undefined ? 'added' : next === undefined ? 'removed' : 'changed'
    const isReaction = old !== undefined && next !== undefined && isSame(unmoved(old), unmoved(next)),
      verb = isReaction
        ? 'Changed the reactions to'
        : { added: 'Added', removed: 'Removed', changed: 'Changed or answered' }[kind]
    result.push({ id: comment.id, kind, says: `${verb} the comment ${words}`, box: place })
  }
  return result
}
/** A discussion without what people think of it. */
function unmoved({ reactions: _, ...comment }: Comment) {
  return { ...comment, replies: comment.replies.map(({ reactions: _, ...reply }) => reply) }
}
function around(points: readonly { readonly x: number; readonly y: number }[]): Box {
  const left = Math.min(...points.map((point) => point.x)),
    top = Math.min(...points.map((point) => point.y))
  return {
    x: left - 4,
    y: top - 4,
    width: Math.max(...points.map((point) => point.x)) - left + 8,
    height: Math.max(...points.map((point) => point.y)) - top + 8,
  }
}
