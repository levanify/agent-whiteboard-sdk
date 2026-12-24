import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { mostValues, revalue, valueName, valueOn } from '../../model/about.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setFrameData = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setFrameData',
  role: 'editor',
  says: `Keep a few named values on a frame for agents and programs, such as the ID of the same thing in another system. read_board gives them back as "data", and copies of the frame have them too. They are not drawn on the board, but everybody who can open it can get them, so never keep a password or a key here. A frame holds at most ${mostValues}`,
  stored: revalue,
  input: z.strictObject({
    id: z.string(),
    data: z
      .record(z.string(), z.string().max(1000).nullable())
      .describe(
        'Values by name. A name starts with a letter and has at most 60 letters, digits and _ . : - signs. Null takes a value away, and names that you leave out stay as they are',
      ),
  }),
  example: { id: 'b_1', data: { ticket: 'SHOP-42', owner: null } },
  resolve: (state, { id: key, data }) => {
    const id = objectId.safeParse(key),
      item = id.success ? state.frames.get(id.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const wrong = Object.keys(data).find((name) => !valueName.safeParse(name).success)
    if (wrong !== undefined)
      return refuse(
        'invalid',
        `Choose another name than "${wrong.slice(0, 60)}": a letter first, then at most 59 letters, digits and _ . : - signs`,
      )
    const steps = Object.entries(data)
      .map(([name, after]) => ({ name, before: valueOn(item, name), after }))
      .filter(({ before, after }) => before !== after)
    if (steps.length === 0) return refuse('invalid', 'The frame has these values already')
    if (steps.length > 2 * mostValues) return refuse('invalid', `A frame holds at most ${mostValues} values`)
    return revalue.parse({ kind: 'data', id: item.id, steps })
  },
})
