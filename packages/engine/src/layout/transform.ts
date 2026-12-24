/** The six numbers of an SVG matrix. */
export type Six = readonly [number, number, number, number, number, number]
export const times = (a: Six, b: Six): Six => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
export function transformIn(said: string | undefined): Six | undefined {
  if (said === undefined) return undefined
  let all: Six = [1, 0, 0, 1, 0, 0]
  for (const [, how, inside = ''] of said.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b, c, d = 1, e = 0, f = 0] = inside.split(/[\s,]+/).map(Number)
    if (how === 'translate') all = times(all, [1, 0, 0, 1, a, b ?? 0])
    else if (how === 'scale') all = times(all, [a, 0, 0, b ?? a, 0, 0])
    else if (how === 'matrix') all = times(all, [a, b ?? 0, c ?? 0, d, e, f])
    else if (how === 'rotate') {
      const angle = (a * Math.PI) / 180,
        cos = Math.cos(angle),
        sin = Math.sin(angle),
        x = b ?? 0,
        y = c ?? 0
      all = times(all, [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y])
    }
  }
  return all
}
