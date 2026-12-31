import type { Table } from './table-range.ts'

/** Where the letters of a cell stand while they are written, which is where the table shows them. */
export function fieldLook(
  look: NonNullable<Table['rows'][number]['looks']>[number] | undefined,
  height: number,
  zoom: number,
) {
  const size = (look?.size ?? 12) * zoom,
    line = (size * 4) / 3,
    above = { top: 2 * zoom, middle: (height - line) / 2, bottom: height - line - 2 * zoom }[look?.vertical ?? 'middle']
  return {
    fontSize: size,
    padding: `${Math.max(0, above)}px ${8 * zoom}px 0`,
    ...(look?.italic ? { fontStyle: 'italic' } : {}),
    ...(look?.underline ? { textDecoration: 'underline' } : {}),
  }
}
export function copyInto(
  clipboard: DataTransfer,
  copied: { readonly html: string; readonly text: string } | undefined,
) {
  if (copied === undefined) return
  clipboard.setData('text/html', copied.html)
  clipboard.setData('text/plain', copied.text)
}
/** Leaves the field before anything outside the table hears of a press, or what was written there would be lost. */
export function leaveFirst(field: HTMLTextAreaElement | null) {
  if (field === null) return undefined
  const press = (event: Event) => {
    if (event.target instanceof Node && field.closest('.ao-table')?.contains(event.target) !== true) field.blur()
  }
  window.addEventListener('pointerdown', press, { capture: true })
  return () => window.removeEventListener('pointerdown', press, { capture: true })
}
