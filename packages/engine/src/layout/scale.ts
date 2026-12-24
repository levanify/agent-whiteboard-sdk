export interface Scale {
  readonly from: number
  readonly to: number
  readonly step: number
}
function around(low: number, high: number): Scale {
  if (low === high)
    return low === 0 ? { from: 0, to: 1, step: 1 } : around(low - Math.abs(low) / 2, high + Math.abs(high) / 2)
  const rough = (high - low) / 4,
    power = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10) * power
  return { from: Math.floor(low / step) * step, to: Math.ceil(high / step) * step, step }
}
/** Round steps of 1, 2 or 5 times a power of ten that cover the values and zero. */
export const scaleFor = (values: readonly number[]): Scale => around(Math.min(0, ...values), Math.max(0, ...values))
/** The same without zero, for points that are not measured from it. */
export const scaleAround = (values: readonly number[]): Scale =>
  values.length === 0 ? scaleFor([]) : around(Math.min(...values), Math.max(...values))
export const stepsOf = ({ from, to, step }: Scale): readonly number[] =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) =>
    Number((from + index * step).toPrecision(12)),
  )
