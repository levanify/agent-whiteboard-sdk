import { branchTree } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'
import type { Command as Edit, WorldFrame } from './frame-properties.tsx'

type Branches = NonNullable<WorldFrame['branches']>
type Branch = Branches[number]
/** The form for a branch of a mind map. */
export interface Model {
  /** The branch that is changed. Empty for a new one, and for one that somebody deleted meanwhile. */
  readonly selected: string
  /** Empty for the root. */
  readonly parent: string
  readonly position: string
  readonly label: string
}
export interface Send {
  readonly _tag: 'Send'
  readonly edits: readonly Edit[]
  readonly says: string
}
interface Messages {
  readonly Picked: { readonly id: string; readonly branches: Branches }
  readonly LabelWritten: { readonly label: string }
  readonly ParentPicked: { readonly parent: string }
  readonly PositionWritten: { readonly position: string }
  readonly Submitted: { readonly id: string; readonly branches: Branches }
  readonly Deleted: { readonly id: string; readonly branches: Branches }
  /** It is on the board, so the form is empty again. */
  readonly Done: Plain
}
export type Message = MessageOf<Messages>
export const mostBranches = 1000
const under = (branches: Branches, parent: string | null): readonly Branch[] =>
  branchTree(branches).flatMap(({ item }) => (item.parent === parent ? [item] : []))
const placeOf = (branches: Branches, { id, parent }: Branch): number =>
  under(branches, parent).findIndex((one) => one.id === id)
export const currentIn = ({ selected }: Model, branches: Branches): Branch | undefined =>
  branches.find(({ id }) => id === selected)
const parentOf = ({ parent }: Model): string | null => (parent === '' ? null : parent)
/** How many others hang there, so how far down the branch can go. */
export const othersUnder = (model: Model, branches: Branches): number =>
  under(branches, parentOf(model)).filter(({ id }) => id !== currentIn(model, branches)?.id).length

function editsOf(model: Model, id: string, branches: Branches): readonly Edit[] {
  const { label } = model,
    current = currentIn(model, branches),
    slot = { id, parent: parentOf(model), position: Number(model.position) }
  if (current === undefined) return [{ edit: 'addBranch', label, ...slot }]
  const isMoved = current.parent !== slot.parent || placeOf(branches, current) !== slot.position
  return [
    ...(label === current.label ? [] : [{ edit: 'renameBranch' as const, id, branch: current.id, label }]),
    ...(isMoved ? [{ edit: 'moveBranch' as const, branch: current.id, ...slot }] : []),
  ]
}
export const begin = (): Model => ({ selected: '', parent: '', position: '0', label: '' })
export const update = updating<Model, Send, Messages>({
  Picked(_model, { id, branches }) {
    const branch = branches.find((one) => one.id === id)
    if (branch === undefined) return [begin(), []]
    const { label, parent } = branch
    return [{ selected: id, label, parent: parent ?? '', position: String(placeOf(branches, branch)) }, []]
  },
  LabelWritten: (model, { label }) => [{ ...model, label }, []],
  ParentPicked: (model, { parent }) => [{ ...model, parent, position: '0' }, []],
  PositionWritten: (model, { position }) => [{ ...model, position }, []],
  Submitted(model, { id, branches }) {
    if (model.label.trim() === '') return [model, []]
    const edits = editsOf(model, id, branches)
    if (edits.length === 0) return [begin(), []]
    const says = currentIn(model, branches) === undefined ? 'Add branch' : 'Change branch'
    return [model, [{ _tag: 'Send', edits, says }]]
  },
  Deleted(model, { id, branches }) {
    const branch = currentIn(model, branches)?.id
    if (branch === undefined) return [model, []]
    return [model, [{ _tag: 'Send', edits: [{ edit: 'deleteBranch', id, branch }], says: 'Delete a branch' }]]
  },
  Done: () => [begin(), []],
})
