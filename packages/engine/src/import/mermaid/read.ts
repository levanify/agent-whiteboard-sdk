import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { Notes } from '../notes.ts'
import { readBoxes } from './boxes.ts'
import { readFlowchart } from './flowchart.ts'
import { type ReadPlan, readGantt } from './gantt.ts'
import type { Graph } from './graph.ts'
import { type ReadMap, readMindMap } from './mindmap.ts'
import { type ReadPie, readPie } from './pie.ts'
import { type ReadDiagram, readSequence } from './sequence.ts'
import { type No, type Opened, opened } from './source.ts'
import { readStates } from './state.ts'

type Read = Graph | ReadDiagram | ReadMap | ReadPie | ReadPlan
const readers: Readonly<Record<string, (text: Opened, notes: Notes) => Read | No>> = {
  flowchart: readFlowchart,
  'flowchart-elk': readFlowchart,
  graph: readFlowchart,
  classDiagram: readBoxes,
  'classDiagram-v2': readBoxes,
  erDiagram: readBoxes,
  sequenceDiagram: readSequence,
  stateDiagram: readStates,
  'stateDiagram-v2': readStates,
  mindmap: readMindMap,
  gantt: readGantt,
  pie: readPie,
}
/** The kinds of Mermaid that are not read, and what draws the same here. */
const others: Readonly<Record<string, string>> = {
  xychart: 'Add a table with the values, and a bar or line chart of it',
  'xychart-beta': 'Add a table with the values, and a bar or line chart of it',
  kanban: 'Add a kanban board, and write its columns and cards there',
  timeline: 'Add a schedule for dates, or write it as a flowchart LR',
  journey: 'Write it as a flowchart LR with one step for each task',
  gitGraph: 'Write it as a flowchart LR with one step for each commit',
  quadrantChart: 'Add four sections and put notes in them',
  requirementDiagram: 'Write it as a classDiagram with one class for each requirement',
  sankey: 'Write it as a flowchart LR with the amounts on the arrows',
  'sankey-beta': 'Write it as a flowchart LR with the amounts on the arrows',
  block: 'Write it as a flowchart with subgraphs',
  'block-beta': 'Write it as a flowchart with subgraphs',
  architecture: 'Write it as a flowchart with subgraphs',
  'architecture-beta': 'Write it as a flowchart with subgraphs',
  C4Context: 'Write it as a flowchart with subgraphs',
  C4Container: 'Write it as a flowchart with subgraphs',
  C4Component: 'Write it as a flowchart with subgraphs',
  C4Dynamic: 'Write it as a flowchart with subgraphs',
  C4Deployment: 'Write it as a flowchart with subgraphs',
}
/** The kinds that are read, for people and agents who ask what to write. */
export const mermaidKinds = [
  ...['flowchart', 'sequenceDiagram', 'classDiagram', 'erDiagram', 'stateDiagram-v2', 'mindmap', 'gantt', 'pie'],
] as const

/** What a Mermaid text says, with what of it a board has no place for. */
export function readMermaid(source: string) {
  const notes = new Notes(),
    text = opened(source, notes),
    [kind = ''] = /^[\w-]+/.exec(text.header) ?? []
  const reader = Object.hasOwn(readers, kind) ? readers[kind] : undefined
  if (reader === undefined) {
    const instead = Object.hasOwn(others, kind) ? others[kind] : undefined
    return refuse(
      'unsupported',
      instead === undefined
        ? `Start with flowchart TD, or with ${mermaidKinds.slice(1).join(', ')}, and not with ${text.header.slice(0, 80) || 'nothing'}`
        : `A Mermaid ${kind} is not drawn here. ${instead}`,
    )
  }
  const read = reader(text, notes)
  return isRefusal(read) ? read : { read, title: text.title, leftOut: notes.all }
}
/** What of a Mermaid text is not on the board or looks different there, in one sentence, or nothing if all of it is. */
export function mermaidLeftOut(source: string): string | undefined {
  const all = readMermaid(source)
  if (isRefusal(all) || all.leftOut.length === 0) return undefined
  const some = all.leftOut.slice(0, 12),
    more = all.leftOut.length - some.length
  return `Drawn without these, which a board has no place for: ${some.join('; ')}${more > 0 ? `; and ${more} more` : ''}.`
}
/** Why a Mermaid text cannot be read, or nothing if it can. */
export function mermaidFault(source: string): string | undefined {
  const all = readMermaid(source)
  return isRefusal(all) ? all.message : undefined
}
