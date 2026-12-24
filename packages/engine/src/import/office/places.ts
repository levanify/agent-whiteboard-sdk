import { cosine, sine } from '../../drawing/layout/turning.ts'
import { attribute, child, type Element, flagAt, numberAt } from '../../xml/element.ts'
import { perUnit } from './shape-looks.ts'

export interface Point {
  readonly x: number
  readonly y: number
}
/** A box on a slide, in board units. */
export interface Place extends Point {
  readonly width: number
  readonly height: number
  readonly degrees: number
  readonly flipX: boolean
  readonly flipY: boolean
}
/** From the place that a shape has in its group to the one it has on the slide. */
export type Through = (place: Place) => Place

const pair = (parent: Element | undefined, name: string, across: string, down: string) => {
  const one = child(parent, name),
    x = numberAt(one, across),
    y = numberAt(one, down)
  return x === undefined || y === undefined ? undefined : { x: x / perUnit, y: y / perUnit }
}
export function placeIn(form: Element | undefined): Place | undefined {
  const from = pair(form, 'a:off', 'x', 'y'),
    size = pair(form, 'a:ext', 'cx', 'cy')
  if (from === undefined || size === undefined) return undefined
  return {
    ...from,
    width: Math.abs(size.x),
    height: Math.abs(size.y),
    degrees: ((Number(attribute(form, 'rot') ?? 0) || 0) / 60_000) % 360,
    flipX: flagAt(form, 'flipH') ?? false,
    flipY: flagAt(form, 'flipV') ?? false,
  }
}
export const middleOf = ({ x, y, width, height }: Place): Point => ({ x: x + width / 2, y: y + height / 2 })
export function turned({ x, y }: Point, about: Point, degrees: number): Point {
  if (degrees === 0) return { x, y }
  const cos = cosine(degrees),
    sin = sine(degrees),
    dx = x - about.x,
    dy = y - about.y
  return { x: about.x + dx * cos - dy * sin, y: about.y + dx * sin + dy * cos }
}
/** Whether something stands on its side, so that what it calls its width goes down. */
const isOnSide = (degrees: number): boolean => Math.abs(sine(degrees)) > Math.SQRT1_2

export function throughGroup(form: Element | undefined, outer: Through): Through {
  const group = placeIn(form),
    from = pair(form, 'a:chOff', 'x', 'y') ?? group,
    size = pair(form, 'a:chExt', 'cx', 'cy') ?? { x: group?.width ?? 0, y: group?.height ?? 0 }
  if (group === undefined || from === undefined) return outer
  const across = size.x === 0 ? 1 : group.width / size.x,
    down = size.y === 0 ? 1 : group.height / size.y,
    centre = middleOf(group)
  return (place) => {
    const middle = middleOf(place),
      isSide = isOnSide(place.degrees),
      width = place.width * (isSide ? down : across),
      height = place.height * (isSide ? across : down)
    const moved = { x: group.x + (middle.x - from.x) * across, y: group.y + (middle.y - from.y) * down },
      flipped = {
        x: group.flipX ? 2 * centre.x - moved.x : moved.x,
        y: group.flipY ? 2 * centre.y - moved.y : moved.y,
      },
      at = turned(flipped, centre, group.degrees)
    return outer({
      x: at.x - width / 2,
      y: at.y - height / 2,
      width,
      height,
      degrees: ((group.flipX === group.flipY ? place.degrees : -place.degrees) + group.degrees) % 360,
      flipX: place.flipX !== group.flipX,
      flipY: place.flipY !== group.flipY,
    })
  }
}
/** Where a line that goes from one corner of its box to the other starts and ends. */
export function endsOf(place: Place): readonly [Point, Point] {
  const { x, y, width, height, flipX, flipY, degrees } = place,
    middle = middleOf(place)
  const corner = (isEnd: boolean): Point =>
    turned({ x: x + (isEnd !== flipX ? width : 0), y: y + (isEnd !== flipY ? height : 0) }, middle, degrees)
  return [corner(false), corner(true)]
}
/** The side of a box that a point is nearest to. */
export function sideAt(place: Place, point: Point): 'left' | 'right' | 'top' | 'bottom' {
  const middle = middleOf(place),
    { x, y } = turned(point, middle, -place.degrees),
    across = (x - middle.x) / Math.max(1, place.width),
    down = (y - middle.y) / Math.max(1, place.height)
  return Math.abs(across) > Math.abs(down) ? (across < 0 ? 'left' : 'right') : down < 0 ? 'top' : 'bottom'
}
