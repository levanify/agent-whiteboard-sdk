import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { readdress } from '../../model/frame-change.ts'
import { webAddress } from '../../model/link.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { noAddress } from './insert-link.ts'

export const setLink = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setLink',
  role: 'editor',
  says: 'Change where a link card made with insertLink leads. Its title is the label of the frame, so change that with renameFrame. For the link button on any frame, use linkFrame',
  stored: readdress,
  input: record({ id: Schema.String, address: Schema.String }),
  example: { id: 'b_1', address: 'https://example.com/new-plan' },
  resolve: (state, { id, address }) => {
    const key = readAs(objectId, id),
      item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined,
      art = item?.artwork
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (art?.kind !== 'link')
      return refuse('invalid', `${called(item)} is not a link card. linkFrame puts a link on any frame`)
    const url = webAddress(address)
    if (url === undefined) return noAddress()
    const result = readAs(readdress, { kind: 'address', id, before: art.address, after: url.href })
    return Result.isSuccess(result) ? result.success : noAddress()
  },
})
