const toRadians = Math.PI / 180
function quarterSine(x: number): number {
  const t = x * x
  return (
    x *
    (1 - (t / 6) * (1 - (t / 20) * (1 - (t / 42) * (1 - (t / 72) * (1 - (t / 110) * (1 - (t / 156) * (1 - t / 210)))))))
  )
}
function quarterCosine(x: number): number {
  const t = x * x
  return (
    1 -
    (t / 2) *
      (1 -
        (t / 12) * (1 - (t / 30) * (1 - (t / 56) * (1 - (t / 90) * (1 - (t / 132) * (1 - (t / 182) * (1 - t / 240)))))))
  )
}
export function sine(degrees: number): number {
  const quarter = Math.round(degrees / 90),
    rest = (degrees - quarter * 90) * toRadians,
    turn = ((quarter % 4) + 4) % 4
  return turn === 0
    ? quarterSine(rest)
    : turn === 1
      ? quarterCosine(rest)
      : turn === 2
        ? -quarterSine(rest)
        : -quarterCosine(rest)
}
export const cosine = (degrees: number): number => sine(degrees + 90)
export const tangent = (degrees: number): number => sine(degrees) / cosine(degrees)

function arc(x: number): number {
  const half = x / (1 + Math.sqrt(1 + x * x)),
    y = half / (1 + Math.sqrt(1 + half * half)),
    t = y * y
  let sum = 0
  for (let n = 25; n >= 1; n -= 2) sum = 1 / n - t * sum
  return 4 * y * sum
}
export function degreesTo(x: number, y: number): number {
  if (x === 0 && y === 0) return 0
  if (Math.abs(y) > Math.abs(x)) return (y > 0 ? 90 : -90) - arc(x / y) / toRadians
  const angle = arc(y / x) / toRadians
  return x > 0 ? angle : y >= 0 ? angle + 180 : angle - 180
}
export const turned = (
  degrees: number,
  aroundX: number,
  aroundY: number,
): readonly [number, number, number, number, number, number] => {
  const c = cosine(degrees),
    s = sine(degrees)
  return [c, s, -s, c, aroundX - c * aroundX + s * aroundY, aroundY - s * aroundX - c * aroundY]
}
