export interface Point {
  readonly x: number
  readonly y: number
}
/** How far a point is from the line between two others. */
export function fromLine(p: Point, a: Point, b: Point): number {
  const x = b.x - a.x,
    y = b.y - a.y,
    long = x * x + y * y,
    along = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / long))
  return Math.hypot(p.x - a.x - along * x, p.y - a.y - along * y)
}
