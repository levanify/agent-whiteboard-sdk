import type { Plot } from '../model/matrix.ts'

type Look = Pick<Plot, 'format' | 'prefix' | 'suffix'>
const units = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
] as const
const plain = (value: number): string => {
  const [whole = '', rest] = String(Number(value.toPrecision(12))).split('.')
  return /e/.test(whole + (rest ?? ''))
    ? String(value)
    : whole.replace(/\B(?=(\d{3})+$)/g, ',') + (rest === undefined ? '' : `.${rest}`)
}
/** Without a format, numbers on an axis that reaches 10,000 are short: 12.5K. */
export const isShort = (values: readonly number[], { format }: Look): boolean =>
  format === 'compact' || (format === undefined && Math.max(0, ...values.map(Math.abs)) >= 10_000)

export function numberText(value: number, { format, prefix, suffix }: Look = {}, short = false): string {
  const size = Math.abs(value)
  const unit = short && format !== 'percent' ? units.find(([least]) => size >= least) : undefined
  const digits =
    format === 'percent'
      ? `${plain(Number((size * 100).toFixed(2)))}%`
      : unit === undefined
        ? plain(size)
        : plain(Number((size / unit[0]).toFixed(2))) + unit[1]
  return `${value < 0 ? '-' : ''}${prefix ?? ''}${digits}${suffix ?? ''}`
}
