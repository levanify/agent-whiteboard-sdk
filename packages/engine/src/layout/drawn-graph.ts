import { Result } from 'effect'
import type { Arrow, Graph, Group, Step, Way } from '../import/mermaid/graph.ts'
import type { Context } from '../kernel/define/edit.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { type Connector, framesOf } from '../model/connector.ts'
import { imported } from '../model/flow.ts'
import type { BoardReader, Frame } from '../model/frame.ts'
import type { Preset } from '../model/shape.ts'
import { firstStyle } from '../model/style.ts'
import { far, sidesOn } from './auto-layout.ts'
import { around } from './free-place.ts'
import { forward, type Step as LaidStep, layered } from './layered.ts'
import { widthOf, wrapped } from './measure.ts'
import { lettersOn } from './palette.ts'
import { PlacedBoard } from './placed-board.ts'

const size = 14,
  least = { width: 160, height: 80 },
  gap = 40,
  /** Between the edge of a box and what is in it, and above it for its title. */
  padding = 40,
  titleRoom = 30
/** How much of a shape its label can use. A label in a diamond has half of each side. */
const share = (preset: Preset): number => (preset === 'diamond' ? 0.5 : preset === 'rect' ? 0.85 : 0.7)

function sizeOf(step: Step) {
  if (step.size !== undefined) return step.size
  const { preset, words, look } = step,
    letters = look.size ?? firstStyle(preset).size,
    linesIn = (width: number) => wrapped(words.label, width * share(preset), 1000, letters, look.bold).length,
    narrow = preset === 'diamond' ? 200 : least.width,
    width = linesIn(narrow) > 4 ? narrow + 100 : narrow
  return {
    width,
    height: Math.max(least.height, Math.ceil((linesIn(width) * letters * 1.3 + 8) / share(preset))),
  }
}
/** Its colours are chosen in the text, so the words are kept readable on them. */
function styleOf(preset: Preset, look: Step['look']) {
  const style = { ...firstStyle(preset), ...look }
  if (look.fill === undefined || look.fill === 'none' || look.colour !== undefined || preset === 'section') return style
  return { ...style, colour: lettersOn(look.fill, style.colour) }
}
const sides = {
  right: ['right', 'left'],
  left: ['left', 'right'],
  down: ['bottom', 'top'],
  up: ['top', 'bottom'],
} as const
const oneLine = (text: string): string => text.replaceAll('\n', ' ')

interface Size {
  readonly width: number
  readonly height: number
}
interface Spot {
  readonly x: number
  readonly y: number
}
/** Where everything is in the box around it, from the inside out. */
function placesOf({ steps, groups, arrows, way }: Graph) {
  const byId = new Map<string, Step | Group>([...groups, ...steps].map((one) => [one.id, one])),
    isGroup = new Set(groups.map(({ id }) => id))
  const outOf = (id: string): string | undefined => byId.get(id)?.group
  /** From the outermost box to the thing itself. */
  const pathOf = (id: string): readonly string[] => {
    const path = [id]
    for (let at = outOf(id); at !== undefined; at = outOf(at)) path.unshift(at)
    return path
  }
  const contents = new Map<string | undefined, Set<string>>()
  for (const id of [...steps, ...groups].map((one) => one.id))
    for (const one of pathOf(id)) contents.set(outOf(one), (contents.get(outOf(one)) ?? new Set()).add(one))
  const ways = new Map<string | undefined, Way>([[undefined, way]])
  const wayIn = (id: string | undefined): Way => {
    const known = ways.get(id)
    if (known !== undefined || id === undefined) return known ?? way
    const found = groups.find((one) => one.id === id)?.way ?? wayIn(outOf(id))
    ways.set(id, found)
    return found
  }
  /** Lines lead between the two boxes, or steps, that stand side by side. */
  const links = new Map<string | undefined, { from: string; to: string; arrow: Arrow }[]>()
  const wayOf = arrows.map((arrow) => {
    const from = pathOf(arrow.from),
      to = pathOf(arrow.to),
      at = from.findIndex((id, i) => id !== to[i]),
      box = from[at - 1]
    links.set(box, [...(links.get(box) ?? []), { from: from[at] ?? '', to: to[at] ?? '', arrow }])
    return wayIn(box)
  })
  const sizes = new Map<string, Size>(steps.map((step) => [step.id, sizeOf(step)])),
    spots = new Map<string, Spot>()
  const lay = (box: string | undefined): Size => {
    const inside = [...(contents.get(box) ?? [])],
      goes = wayIn(box),
      isAcross = goes === 'right' || goes === 'left'
    for (const id of inside) if (isGroup.has(id)) sizes.set(id, lay(id))
    if (inside.length === 0) return least
    const roomFor = (id: string) => (isGroup.has(id) ? titleRoom : 0)
    const laid = inside.map((id, i): LaidStep => {
      const { width, height } = sizes.get(id) ?? least,
        tall = height + roomFor(id)
      return { id, long: isAcross ? width : tall, wide: isAcross ? tall : width, along: 0, across: i }
    })
    const between = (links.get(box) ?? []).map(({ from, to, arrow: { label, longer = 0 } }) => {
      const long = Math.max(...label.split('\n').map((line) => line.length))
      return {
        ...{ from, to },
        label: (label === '' ? 0 : isAcross ? Math.min(280, long * 8 + 48) : 60) + (longer > 0 ? 80 + 60 * longer : 0),
      }
    })
    const found = layered(laid, forward(laid, between, laid), gap),
      first = Math.min(...Array.from(found.values(), ({ across }) => across)),
      start = Math.min(...Array.from(found.values(), ({ along }) => along)),
      end = Math.max(...laid.map(({ id, long }) => (found.get(id)?.along ?? 0) + long)),
      isBack = goes === 'left' || goes === 'up',
      edge = box === undefined ? 0 : padding
    let width = 0,
      height = 0
    for (const { id, long, wide } of laid) {
      const at = found.get(id) ?? { along: 0, across: 0 },
        along = isBack ? end - at.along - long : at.along - start,
        across = at.across - first,
        [x, y] = isAcross ? [along, across] : [across, along]
      spots.set(id, { x: x + edge, y: y + edge + roomFor(id) })
      width = Math.max(width, x + (isAcross ? long : wide))
      height = Math.max(height, y + (isAcross ? wide : long))
    }
    const title = box === undefined ? '' : oneLine(byId.get(box)?.words.label ?? '')
    return {
      width: Math.max(width + 2 * edge, Math.min(480, widthOf(title, size, true) + 24)),
      height: height + 2 * edge,
    }
  }
  lay(undefined)
  return { sizes, spots, wayOf }
}

/** The frames and connectors of a flowchart or a state diagram, with their top left corner at x and y. */
export function drawnGraph(state: BoardReader, graph: Graph, { x, y }: Spot, context: Context) {
  const { sizes, spots, wayOf } = placesOf(graph),
    next = (prefix: string) => prefix + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
  const frameOf = (one: Step | Group) => {
    const { id, words, look, link, group } = one,
      isBox = !('preset' in one),
      preset = isBox ? 'section' : one.preset,
      at = spots.get(id) ?? { x: 0, y: 0 },
      runs = words.runs?.map((run) => (isBox ? { ...run, text: oneLine(run.text) } : run))
    return {
      ...{ id, parent: group ?? null, clip: false, locked: false, ...(sizes.get(id) ?? least) },
      label: isBox ? oneLine(words.label) : words.label,
      ...(runs && { runs }),
      ...(link !== undefined && { link }),
      ...(group === undefined ? { x: x + at.x, y: y + at.y } : at),
      style: styleOf(preset, look),
    }
  }
  const arrows = graph.arrows.flatMap((arrow, i) =>
    arrow.isHidden === true ? [] : [{ arrow, way: wayOf[i] ?? graph.way }],
  )
  const made = {
    frames: [...graph.groups.toSorted((a, b) => depthOf(a, graph) - depthOf(b, graph)), ...graph.steps].map(frameOf),
    edges: arrows.map(({ arrow: { from, to, label, look }, way }) => ({
      ...{ id: 'e_1', label, ...look },
      from: { id: from, side: sides[way][0] },
      to: { id: to, side: sides[way][1] },
    })),
  }
  // Checked before any ID is made, so that a refused flow uses none up.
  const isRepresentable = Result.isSuccess(
    readAs(imported, {
      insert: true,
      frames: made.frames.map((frame) => ({ ...frame, id: 'b_1', parent: null })),
      edges: made.edges.map((edge) => ({ ...edge, from: { ...edge.from, id: 'b_1' }, to: { ...edge.to, id: 'b_1' } })),
    }),
  )
  if (!isRepresentable) return refuse('invalid', 'Use shorter texts and a place closer to the middle of the board')
  const ids = new Map(made.frames.map(({ id }) => [id, next('b_')]))
  const { insert, frames, edges } = mustBe(imported, {
    insert: true,
    frames: made.frames.map((frame) => ({
      ...frame,
      id: ids.get(frame.id),
      parent: frame.parent === null ? null : ids.get(frame.parent),
    })),
    edges: made.edges.map((edge) => ({
      ...edge,
      id: next('e_'),
      from: { ...edge.from, id: ids.get(edge.from.id) },
      to: { ...edge.to, id: ids.get(edge.to.id) },
    })),
  })
  return {
    ...{ insert, frames },
    edges: turned(
      state,
      frames,
      edges,
      arrows.map(({ way }) => way),
    ),
  }
}
function depthOf(group: Group, { groups }: Graph): number {
  let depth = 0
  for (let at = group.group; at !== undefined; at = groups.find(({ id }) => id === at)?.group) depth++
  return depth
}

/** With sides that lead round the other frames, and arrows back that do not lie on the arrows forward. */
function turned(state: BoardReader, frames: readonly Frame[], edges: readonly Connector[], ways: readonly Way[]) {
  const { left, top, right, bottom } = around(
    frames
      .filter(({ parent }) => parent === null)
      .map(({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height })),
  )
  const { title, template, margin, anchorFor, addressOf, background } = state,
    children = new Map(state.children)
  for (const { id, parent } of frames) if (parent !== null) children.set(parent, new Set(children.get(parent)).add(id))
  const board = new PlacedBoard(
      {
        ...{ title, template, margin, anchorFor, addressOf, background, children },
        frames: new Map([...state.frames, ...frames.map((frame) => [frame.id, frame] as const)]),
        edges: new Map(edges.map((edge) => [edge.id, edge])),
      },
      { left: left - far, top: top - far, right: right + far, bottom: bottom + far },
    ),
    turn = sidesOn(board, undefined),
    boxes = frames.filter(({ style }) => style?.preset === 'section').flatMap(({ id }) => board.frame(id) ?? [])
  return edges.map((edge, i) => {
    const [from, to] = framesOf(edge).map((id) => board.frame(id)),
      way = ways[i]
    if (from === undefined || to === undefined) return edge
    const isAcross = way === 'left' || way === 'right',
      // A flow that goes back is one that goes on, read from its other end.
      isBack = way === 'left' || way === 'up',
      [first, last] = isBack ? [to, from] : [from, to]
    // An arrow back would lie on those that go on through the same box.
    const returns = isAcross ? last.x + last.width < first.x : last.y + last.height < first.y
    if (returns && boxes.some((box) => isBetween(box, first, last, isAcross))) {
      const side = isAcross ? ('bottom' as const) : ('right' as const)
      return { ...edge, from: { id: from.id, side }, to: { id: to.id, side } }
    }
    const turned = turn(
      isBack ? { ...edge, from: edge.to, to: edge.from } : edge,
      first,
      last,
      isAcross ? 'right' : 'down',
    )
    return isBack ? { ...turned, from: turned.to, to: turned.from } : turned
  })
}
interface Box extends Spot, Size {}
/** Whether a box stands in the way from one frame back to an earlier one. */
const isBetween = (box: Box, from: Box, to: Box, isAcross: boolean): boolean =>
  isAcross
    ? to.x + to.width <= box.x && box.x + box.width <= from.x
    : to.y + to.height <= box.y && box.y + box.height <= from.y
