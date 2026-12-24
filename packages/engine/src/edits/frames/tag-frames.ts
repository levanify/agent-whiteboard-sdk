import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { retag } from '../../model/retag.ts'
import { objectId } from '../../model/spatial-index.ts'
import { sameTag, tagsNamed, tagsOf } from '../../read/tags.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const tagFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'tagFrames',
  role: 'editor',
  says: 'Put tags on frames of any kind, or take them off. A tag that the board has already keeps its spelling and its colour, unless you give another colour. To change a colour everywhere, name all frames with that tag',
  stored: retag,
  input: z.strictObject({
    ids: z.array(z.string()).min(1).max(1000),
    add: z
      .array(z.strictObject({ name: z.string().max(100), colour: z.string().optional().describe('Such as #bfe8d4') }))
      .max(20)
      .optional(),
    remove: z.array(z.string()).max(20).optional().describe('Names of tags'),
  }),
  example: { ids: ['b_1'], add: [{ name: 'Risk', colour: '#ffc9b0' }, { name: 'Q3' }], remove: ['Draft'] },
  resolve: (state, { ids, add = [], remove = [] }) => {
    const known = new Map(tagsOf(state).map((tag) => [sameTag(tag.name), tag.name]))
    const wanted = new Map<string, { readonly name: string; readonly colour: string | null }>()
    for (const name of remove) wanted.set(sameTag(name), { name: known.get(sameTag(name)) ?? name, colour: null })
    for (const tag of tagsNamed(state, add)) wanted.set(sameTag(tag.name), tag)
    const steps = []
    for (const key of new Set(ids)) {
      const id = objectId.safeParse(key),
        item = id.success ? state.frames.get(id.data) : undefined
      if (item === undefined) return refuse('deleted', `Choose an existing frame instead of ${key.slice(0, 80)}`)
      for (const { name, colour } of wanted.values()) {
        const before = item.tags?.find((tag) => tag.name === name)?.colour ?? null
        if (before !== colour) steps.push({ id: item.id, name, before, after: colour })
      }
    }
    if (steps.length === 0) return refuse('invalid', 'These frames have these tags already')
    const change = retag.safeParse({ kind: 'tags', steps })
    return change.success
      ? change.data
      : refuse('invalid', 'Give a tag a name on one line of at most 40 letters, and a hex colour such as #bfe8d4')
  },
})
