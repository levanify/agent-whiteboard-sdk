import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { linkSize, webAddress } from '../../model/link.ts'
import { newFrameId, ownId } from '../../model/own-id.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const noAddress = () =>
  refuse('invalid', 'Give a web address that starts with http or https and has no user name in it')

export const insertLink = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'insertLink',
  role: 'editor',
  says: 'Put a web link on the board as a card of its own, with a title and its address. To make a frame that is there already lead somewhere, use linkFrame. The page is not fetched, so give the title yourself. People can show YouTube, Vimeo, Figma, Loom and Google Docs, Sheets and Slides links live on the board',
  stored: create,
  input: record({
    id: ownId,
    address: Schema.String,
    title: Schema.String.check(isUpTo(32767)),
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
    height: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  }),
  example: { address: 'https://example.com/plan', title: 'The plan', x: 0, y: 0 },
  resolve: (state, { id: own, address, title, x, y, width, height }, context) => {
    const url = webAddress(address)
    if (url === undefined) return noAddress()
    const size = linkSize(url.href),
      id = newFrameId(state, own, context)
    if (isRefusal(id)) return id
    const item = {
      id,
      x,
      y,
      width: width ?? size.width,
      height: height ?? size.height,
      label: title,
      artwork: { kind: 'link', address: url.href },
      parent: null,
      locked: false,
      clip: true,
    }
    const result = readAs(create, { kind: 'create', item })
    return Result.isSuccess(result) ? result.success : refuse('invalid', 'Choose a valid place and size')
  },
})
