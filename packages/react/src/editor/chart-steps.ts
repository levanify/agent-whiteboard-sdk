/** What changes in a chart when somebody ticks or picks something in its panel. */
export const mostSeries = 8
/** The column of the names. A column cannot be both the names and the numbers. */
export function namedBy(labels: string, shown: readonly string[]) {
  const values = shown.filter((one) => one !== labels)
  return { labels, ...(values.length > 0 ? { values } : {}) }
}
export const canTurn = (column: string, shown: readonly string[]): boolean =>
  shown.includes(column) ? shown.length > 1 : shown.length < mostSeries
export const turned = (column: string, shown: readonly string[], isOne: boolean): readonly string[] =>
  isOne ? [column] : shown.includes(column) ? shown.filter((one) => one !== column) : [...shown, column]
/** One series at least keeps the axis on the left. */
export const canGoRight = (column: string, shown: readonly string[], onRight: readonly string[]): boolean =>
  onRight.includes(column) || onRight.length < shown.length - 1
export function goneRight(column: string, onRight: readonly string[], isRight: boolean): readonly string[] | null {
  const lines = isRight ? [...onRight, column] : onRight.filter((one) => one !== column)
  return lines.length === 0 ? null : lines
}
