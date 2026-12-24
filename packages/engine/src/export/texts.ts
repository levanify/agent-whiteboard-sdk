import { inReadingOrder } from '../layout/presentation.ts'
import type { People } from '../layout/sorted-groups.ts'
import { wordsOnLine } from '../model/connector.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'
import { type Found, textsOf } from '../read/find.ts'
import { csvOf } from './csv.ts'

type Placed = ReturnType<typeof scene>[number]
const kinds: Readonly<Record<Exclude<Found['kind'], 'label'>, string>> = {
  ...{ heading: 'column', cell: 'cell', branch: 'branch', task: 'task', comment: 'comment', connector: 'line' },
  ...{ link: 'link', address: 'link', picture: 'description', alt: 'description', description: 'card text' },
  ...{ person: 'person', status: 'status', title: 'chart title', tag: 'tag', formula: 'formula' },
}
/** What somebody would call the thing that has this label. */
function kindOf({ style, matrix, calendar, branches, artwork, card, chart, kanban, lane }: Placed): string {
  if (card !== undefined) return 'card'
  if (kanban !== undefined) return kanban === 'board' ? 'kanban' : 'kanban column'
  if (lane !== undefined) return 'lane'
  if (chart !== undefined || matrix?.plot !== undefined) return 'chart'
  if (matrix !== undefined) return 'table'
  if (calendar !== undefined) return 'schedule'
  if (branches !== undefined) return 'mind map'
  if (artwork !== undefined)
    return artwork.kind === 'link' ? 'link card' : artwork.kind === 'ink' ? 'drawing' : 'picture'
  const preset = style?.preset
  return preset === 'note' || preset === 'text' || preset === 'section' || preset === 'code' ? preset : 'shape'
}

/**
 * Every text on the board in a line of its own, as one reads them, with what it is, the section that it is in, its
 * tags and who wrote it, for a spreadsheet.
 */
export function textsCsv(state: BoardReader, people: People): string {
  const inside = new Map<FrameId | null, Placed[]>()
  for (const frame of scene(state)) inside.set(frame.parent, [...(inside.get(frame.parent) ?? []), frame])
  const lines: string[][] = [['Kind', 'Text', 'Section', 'Tags', 'Author']]
  const add = (frames: readonly Placed[], section: string) => {
    for (const frame of inReadingOrder(frames)) {
      const tags = (frame.tags ?? []).map(({ name }) => name).join(', '),
        author = people.find(({ id }) => id === frame.noteOwner)?.name ?? ''
      const put = (kind: string, text: string) => lines.push([kind, text, section, tags, author])
      for (const { kind, text } of textsOf(frame))
        if (kind !== 'tag' && text.trim() !== '') put(kind === 'label' ? kindOf(frame) : kinds[kind], text)
      if (frame.speakerNotes !== undefined) put('speaker notes', frame.speakerNotes)
      add(inside.get(frame.id) ?? [], frame.label.trim() === '' ? section : frame.label)
    }
  }
  add(inside.get(null) ?? [], '')
  for (const edge of state.edges.values())
    for (const text of wordsOnLine(edge)) lines.push([kinds.connector, text, '', '', ''])
  return csvOf(lines)
}
