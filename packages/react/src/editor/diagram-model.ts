import { diagram, ifReads, mermaidFault, mermaidLeftOut } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'
import { phrase } from '../language/phrase.ts'
import type { Command as Edit } from './frame-properties.tsx'

/** One relationship as it is written in the form. The parts that this kind of diagram does not have stay unused. */
export interface Link {
  readonly from: string
  readonly to: string
  readonly start: string
  readonly end: string
  readonly label: string
  readonly kind: string
}
export interface Model {
  /** The kind of diagram, or `mermaid` for a text. */
  readonly mode: string
  readonly source: string
  readonly people: readonly string[]
  readonly links: readonly Link[]
  readonly error: string
  /** What of a Mermaid text that is on the board now could not be drawn. */
  readonly leftOut: string | undefined
}
export interface Put {
  readonly _tag: 'Put'
  readonly step: Extract<Edit, { readonly edit: 'importDiagram' | 'insertDiagram' }>
  readonly says: string
  readonly missing: string | undefined
  readonly isPointed: boolean
}
interface Messages {
  readonly ModePicked: { readonly mode: string }
  readonly SourceWritten: { readonly source: string }
  readonly PersonWritten: { readonly index: number; readonly name: string }
  readonly PersonAdded: Plain
  readonly PersonRemoved: Plain
  /** Without a link it goes away. */
  readonly LinkChanged: { readonly index: number; readonly link: Link | undefined }
  readonly LinkAdded: Plain
  readonly Submitted: { readonly isPointed: boolean }
  readonly Arrived: { readonly leftOut: string }
}
export type Message = MessageOf<Messages>
/** How the form names the participant at this place, from 0. */
export const keyOf = (index: number): string => `p${index + 1}`
const most = 1000
const link = (): Link => ({
  ...{ from: keyOf(0), to: keyOf(1), start: 'one', end: 'zeroOrMany' },
  ...{ label: '', kind: 'association' },
})
/** The last one goes away only if no link holds on to it. */
export const canRemovePerson = ({ people, links }: Model): boolean =>
  people.length > 1 && !links.some(({ from, to }) => [from, to].includes(keyOf(people.length - 1)))
export const canAddPerson = ({ people }: Model): boolean => people.length < most
export const canAddLink = ({ people, links }: Model): boolean => people.length >= 2 && links.length < most

/** The change that the form asks for, or why there is none. */
function stepOf({ mode, source, people, links }: Model): Pick<Put, 'step' | 'says' | 'missing'> | string {
  if (mode === 'mermaid')
    return (
      mermaidFault(source) ?? {
        step: { edit: 'importDiagram', x: 0, y: 0, source },
        says: 'Import diagram',
        missing: mermaidLeftOut(source),
      }
    )
  const participants = people.map((label, index) => ({ label, key: keyOf(index) })),
    keys = new Set(participants.map(({ key }) => key))
  if (links.some(({ from, to }) => from === to || !keys.has(from) || !keys.has(to)))
    return phrase('Each link needs two different participants.')
  const relations = links.map(({ from, to, label, start, end, kind }) =>
    mode === 'er'
      ? { from, to, label, kind: 'er', start, end }
      : { from, to, label, kind: mode === 'sequence' ? 'message' : kind },
  )
  const read = ifReads(diagram, { participants, relations, kind: mode, x: 0, y: 0 })
  if (read === undefined) return phrase('Check participant names, and links.')
  return { step: { edit: 'insertDiagram', ...read }, says: 'Insert diagram', missing: undefined }
}

export const begin = (mode: string): Model => ({
  ...{ mode, source: '', people: ['', ''], links: [link()], error: '', leftOut: undefined },
})
export const update = updating<Model, Put, Messages>({
  ModePicked: (model, { mode }) => [{ ...model, mode, error: '' }, []],
  SourceWritten: (model, { source }) => [{ ...model, source }, []],
  PersonWritten: (model, { index, name }) => [{ ...model, people: model.people.with(index, name) }, []],
  PersonAdded: (model) => [canAddPerson(model) ? { ...model, people: [...model.people, ''] } : model, []],
  PersonRemoved: (model) => [canRemovePerson(model) ? { ...model, people: model.people.slice(0, -1) } : model, []],
  LinkChanged: (model, { index, link }) => [
    { ...model, links: link === undefined ? model.links.toSpliced(index, 1) : model.links.with(index, link) },
    [],
  ],
  LinkAdded: (model) => [canAddLink(model) ? { ...model, links: [...model.links, link()] } : model, []],
  Submitted(model, { isPointed }) {
    // It is on the board already, and only what is missing in it can still be read.
    if (model.leftOut !== undefined) return [model, []]
    const step = stepOf(model)
    return typeof step === 'string'
      ? [{ ...model, error: step }, []]
      : [{ ...model, error: '' }, [{ _tag: 'Put', ...step, isPointed }]]
  },
  Arrived: (model, { leftOut }) => [{ ...model, leftOut }, []],
})
