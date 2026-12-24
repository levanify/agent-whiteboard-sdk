/** Half the cosine of k sixteenths of a half turn. */
const [c1, c2, c3, c4, c5, c6, c7] = [1, 2, 3, 4, 5, 6, 7].map((k) => Math.cos((k * Math.PI) / 16) / 2) as [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]
type Turn = (block: Float32Array, at: number, step: number) => void

/** Eight waves back to eight dots. */
const toDots: Turn = (block, at, step) => {
  const w = (k: number): number => block[at + k * step] ?? 0
  const sum = (w(0) + w(4)) * c4,
    difference = (w(0) - w(4)) * c4,
    inner = w(2) * c6 - w(6) * c2,
    outer = w(2) * c2 + w(6) * c6
  const even = [sum + outer, difference + inner, difference - inner, sum - outer]
  const odd = [
    w(1) * c1 + w(3) * c3 + w(5) * c5 + w(7) * c7,
    w(1) * c3 - w(3) * c7 - w(5) * c1 - w(7) * c5,
    w(1) * c5 - w(3) * c1 + w(5) * c7 + w(7) * c3,
    w(1) * c7 - w(3) * c5 + w(5) * c3 - w(7) * c1,
  ]
  for (let i = 0; i < 4; i++) {
    const a = even[i] ?? 0,
      b = odd[i] ?? 0
    block[at + i * step] = a + b
    block[at + (7 - i) * step] = a - b
  }
}
/** Eight dots to eight waves. */
const toWaves: Turn = (block, at, step) => {
  const x = (i: number): number => block[at + i * step] ?? 0
  const s0 = x(0) + x(7),
    s1 = x(1) + x(6),
    s2 = x(2) + x(5),
    s3 = x(3) + x(4),
    d0 = x(0) - x(7),
    d1 = x(1) - x(6),
    d2 = x(2) - x(5),
    d3 = x(3) - x(4)
  block[at] = (s0 + s1 + s2 + s3) * c4
  block[at + step] = d0 * c1 + d1 * c3 + d2 * c5 + d3 * c7
  block[at + 2 * step] = (s0 - s3) * c2 + (s1 - s2) * c6
  block[at + 3 * step] = d0 * c3 - d1 * c7 - d2 * c1 - d3 * c5
  block[at + 4 * step] = (s0 - s1 - s2 + s3) * c4
  block[at + 5 * step] = d0 * c5 - d1 * c1 + d2 * c7 + d3 * c3
  block[at + 6 * step] = (s0 - s3) * c6 - (s1 - s2) * c2
  block[at + 7 * step] = d0 * c7 - d1 * c5 + d2 * c3 - d3 * c1
}
const bothWays =
  (turn: Turn) =>
  (block: Float32Array): void => {
    for (let i = 0; i < 8; i++) turn(block, i * 8, 1)
    for (let i = 0; i < 8; i++) turn(block, i, 8)
  }
export const dotsOf = bothWays(toDots)
export const wavesOf = bothWays(toWaves)

/** The order in which a JPEG has the 64 waves of a block. */
export const zigzag: readonly number[] = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => {
  const sum = (n: number): number => (n >> 3) + (n & 7),
    level = sum(a)
  return level - sum(b) || (level % 2 === 0 ? b - a : a - b)
})
