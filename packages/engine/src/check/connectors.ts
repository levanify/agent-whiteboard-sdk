import type { FontBook } from '../drawing/fonts/font-book.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import { isRefusal } from '../kernel/define/refusal.ts'
import { mixed } from '../layout/auto-layout.ts'
import { connectorWays } from '../layout/connector-ways.ts'
import { meet } from '../layout/free-place.ts'
import { type LineLabel, labelRoom, labelsOf, overlap } from '../layout/line-labels.ts'
import type { Placed, PlacedBoard } from '../layout/placed-board.ts'
import { pointAlong, type Route } from '../layout/routes.ts'
import { type Connector, type End, edgeId, framesOf, type Point } from '../model/connector.ts'
import type { Finding } from './finding.ts'
import { LaidLines } from './laid-lines.ts'

const mostTries = 200,
  /** To tell arrows apart, all sides of each are looked at. The next check goes on with the rest. */
  mostApart = 50
/** Places for a label along its connector, the usual one first. */
const shares = [0.5, 0.35, 0.65, 0.2, 0.8]

/** Connectors that run over a frame they do not belong to or lie on another one, and their labels that stand on a frame. */
export function connectors(view: PlacedBoard, fonts: FontBook): Finding[] {
  const { edges } = view.state
  if (edges.size === 0) return []
  const { routeOf, wayOf, clearest, isGround } = connectorWays(view),
    findings: Finding[] = [],
    laid = new LaidLines()
  const nameOf = (end: End): string => {
    if (!('id' in end)) return `the point ${Math.round(end.x)}, ${Math.round(end.y)}`
    const frame = view.frame(end.id)
    return frame === undefined ? end.id : view.name(frame)
  }
  const isMoving = (frames: Iterable<{ readonly id: Placed['id'] }>): boolean =>
    [...frames].some(({ id }) => view.isGiven(id))
  const under = ({ look }: Route, { text }: LineLabel, at: Point): readonly Placed[] => {
    const lines = text.split('\n'),
      half =
        (Math.max(...lines.map((line) => fonts.width(line, { family: 'Arial', bold: false, italic: false }))) *
          look.labelSize) /
        2,
      down = (lines.length * look.labelSize * 1.25) / 2
    const box = { left: at.x - half, right: at.x + half, top: at.y - down, bottom: at.y + down }
    return view.at(box).filter((frame) => meet(box, frame.paint, 3) && !view.isInk(frame) && !isGround(frame))
  }
  const stands = (edge: Connector, name: string, isFree: boolean): readonly Finding[] => {
    const path = routeOf(edge)
    if (path === undefined || isRefusal(path)) return []
    const labels = labelsOf(path),
      taken = new Map(labels.map((label) => [label.which, labelRoom(label, path.look)]))
    return labels.flatMap((label) => {
      const on = under(path, label, label)
      if (on.length === 0 || isMoving(on)) return []
      const others = [...taken].flatMap(([which, room]) => (which === label.which ? [] : [room]))
      const roomAt = (share: number) => labelRoom({ ...pointAlong(path.points, share), text: label.text }, path.look)
      const better = !isFree
          ? undefined
          : shares.find(
              (share) =>
                under(path, label, pointAlong(path.points, share)).length === 0 &&
                !others.some((room) => overlap(room, roomAt(share))),
            ),
        says = `The label "${label.text}" of ${name} stands on ${view.names(on)}`
      if (better !== undefined) taken.set(label.which, roomAt(better))
      return [
        {
          fault: 'connector',
          ids: [edge.id, ...on.map(({ id }) => id)],
          ...(better === undefined
            ? { says: `${says}. Leave more room between the frames` }
            : {
                says,
                fix: [
                  { edit: 'labelConnector', id: edge.id, ...(label.which && { which: label.which }), labelAt: better },
                ],
              }),
        },
      ]
    })
  }
  const nameFor = ({ id, from, to }: Connector) => `the connector ${id} from ${nameOf(from)} to ${nameOf(to)}`
  const liesOn = (edge: Connector): Connector | undefined => {
    const path = routeOf(edge),
      id = path === undefined || isRefusal(path) ? undefined : laid.under(path)?.id
    return id === undefined ? undefined : edges.get(mustBe(edgeId, id))
  }
  const costApart = (tried: Connector): number => {
    const path = routeOf(tried)
    return path === undefined || isRefusal(path) || laid.under(path) !== undefined
      ? Number.POSITIVE_INFINITY
      : laid.mixed(path) * mixed
  }
  const lay = (edge: Connector) => {
    const path = routeOf(edge)
    if (path !== undefined && !isRefusal(path)) laid.add(path)
  }
  let tries = 0
  for (const edge of edges.values()) {
    // The messages of a sequence diagram cross the lines of the participants between them.
    if (edge.semantic?.kind === 'message') continue
    const ends = framesOf(edge).flatMap((id) => view.frame(id) ?? [])
    // Another fix moves one of these first. What the connector does after that shows in the next check.
    if (isMoving(ends)) continue
    const over = wayOf(edge)?.over ?? [],
      isFree = ends.every((frame) => view.mayChange(frame)),
      name = nameFor(edge)
    if (over.length === 0) {
      const other = liesOn(edge)
      if (other === undefined) {
        lay(edge)
        findings.push(...stands(edge, name, isFree))
        continue
      }
      const apart = isFree && tries++ < mostApart ? clearest(edge, costApart) : undefined
      lay(apart ?? edge)
      const says = `T${name.slice(1)} lies on ${nameFor(other)}, so that nobody can tell them apart`
      findings.push({
        fault: 'connector',
        ids: [edge.id, other.id],
        ...(apart === undefined
          ? {
              says: `${says}. Give one of them other bends with bendConnector, or lay the frames out with layoutFrames`,
            }
          : { says, fix: [{ edit: 'reconnectFrames', id: edge.id, from: apart.from, to: apart.to }] }),
      })
      continue
    }
    if (isMoving(over)) continue
    const better = findings.length < mostTries && isFree ? clearest(edge) : undefined
    lay(better ?? edge)
    const says = `T${name.slice(1)} runs through ${view.names(over)}`
    findings.push({
      fault: 'connector',
      ids: [edge.id, ...over.map(({ id }) => id)],
      ...(better === undefined
        ? { says: `${says}. ${adviceFor(edge)}` }
        : { says, fix: [{ edit: 'reconnectFrames', id: edge.id, from: better.from, to: better.to }] }),
    })
  }
  return findings
}
function adviceFor({ line, via }: Connector): string {
  if (via !== undefined) return 'Give it other bends with bendConnector, or none'
  if (line === 'straight' || line === 'curved')
    return 'Move what is in its way, or give it the line elbow with styleConnectors, which goes round frames'
  return 'Move what is in its way, or lay these frames out again with layoutFrames'
}
