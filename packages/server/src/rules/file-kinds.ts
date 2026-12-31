import { boardFileEnd } from '@agent-whiteboard/engine'
import type { FileAsked } from '../data/looks.ts'

const kinds = {
  svg: { end: '.svg', type: 'image/svg+xml' },
  jpeg: { end: '.jpg', type: 'image/jpeg' },
  pdf: { end: '.pdf', type: 'application/pdf' },
  pptx: { end: '.pptx', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  csv: { end: '.csv', type: 'text/csv; charset=utf-8' },
  texts: { end: '.csv', type: 'text/csv; charset=utf-8' },
  board: { end: boardFileEnd, type: 'application/json' },
} as const satisfies Record<FileAsked['format'], object>

/** What a file of a board is called, and what is in it. */
export function fileKind(title: string, format: FileAsked['format']): { readonly name: string; readonly type: string } {
  const { end, type } = kinds[format]
  return { name: `${title.replaceAll(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'Board'}${end}`, type }
}
