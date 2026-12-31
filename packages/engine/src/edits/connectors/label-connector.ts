import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import {
  alongInput,
  type Connector,
  labelId,
  lookInput,
  patched,
  placeForLabel,
  type Revision,
} from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { changing, edgesChange, patches, revising } from '../undo/restore-connectors.ts'

export const labelConnector = defineEdit<BoardReader, Board>()({
  ...edgesChange,
  name: 'labelConnector',
  role: 'editor',
  says: 'Write on a connector, move a label along it, or both. A line can have several labels: which names another one than the first. A labelAt of null puts the label back in its usual place. labelFill is behind all labels of the connector',
  input: record({
    id: Schema.String,
    which: Schema.optional(
      Schema.String.annotate({
        description:
          'A label after the first one, such as w_1. A new ID adds a label, and an empty label takes it away',
      }),
    ),
    label: Schema.optional(Schema.String.check(isUpTo(32767))),
    labelAt: alongInput,
    labelFill: lookInput.labelFill,
  }),
  stored: patches,
  example: { id: 'e_1', label: 'Approved', labelAt: 0.25 },
  resolve: (state, { id, which, ...change }) =>
    which === undefined
      ? revising(state, [id], change)
      : changing(
          state,
          [id],
          [`moreLabels/${which}`, ...(change.labelFill === undefined ? [] : ['labelFill'])],
          (edge) => relabel(edge, which, change),
        ),
})
function relabel(
  edge: Connector,
  which: string,
  { label, labelAt, labelFill }: Pick<Revision, 'label' | 'labelAt' | 'labelFill'>,
) {
  if (Result.isFailure(readAs(labelId, which)))
    return refuse('invalid', 'Name a label of a connector w_ and then letters or digits, such as w_1')
  const now = edge.moreLabels?.find(({ id }) => id === which),
    text = label ?? now?.text
  if (text === undefined || (now === undefined && text.trim() === ''))
    return refuse('invalid', `This connector has no label ${which} yet. Say what it reads to add it`)
  const without = patched(edge, { labelFill, moreLabels: [{ id: which, is: null }] })
  if (isRefusal(without) || text.trim() === '') return without
  const at = labelAt === undefined && now !== undefined ? now.at : (labelAt ?? placeForLabel(without))
  return patched(edge, { labelFill, moreLabels: [{ id: which, is: { text, at } }] })
}
