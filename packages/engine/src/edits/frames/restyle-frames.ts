import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { holdsLanes } from '../../model/kanban.ts'
import { partNames, restyleParts } from '../../model/restyle.ts'
import { objectId } from '../../model/spatial-index.ts'
import { firstStyle, styleParts, styleProblem, written, writtenExtras } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const set = z
  .strictObject({
    ...z.object(written).partial().shape,
    degrees: writtenExtras.degrees.nullable().optional(),
    flipX: writtenExtras.flipX.nullable().optional(),
    flipY: writtenExtras.flipY.nullable().optional(),
    underline: writtenExtras.underline.nullable().optional(),
    strike: writtenExtras.strike.nullable().optional(),
    font: writtenExtras.font.nullable().optional(),
    align: writtenExtras.align.nullable().optional(),
    verticalAlign: writtenExtras.verticalAlign.nullable().optional(),
    list: writtenExtras.list.nullable().optional(),
    borderColour: writtenExtras.borderColour.nullable().optional(),
    accent: writtenExtras.accent.nullable().optional(),
    borderWidth: writtenExtras.borderWidth.nullable().optional(),
    dash: writtenExtras.dash.nullable().optional(),
    opacity: writtenExtras.opacity.nullable().optional(),
    language: writtenExtras.language.nullable().optional(),
    outline: writtenExtras.outline.nullable().optional(),
  })
  .describe('Only the properties to change. Null puts one back to how it looks when nobody set it')
export type StyleSet = z.output<typeof set>

export const restyleFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'restyleFrames',
  role: 'editor',
  says: 'Change some style properties of one or many frames, and leave the rest of their style as it is. Tables, charts, schedules, cards and kanbans keep the size and place of their own text, and can only have the shapes rect and rounded',
  stored: restyleParts,
  input: z.strictObject({ ids: z.array(z.string()).min(1).max(1000), set }),
  example: { ids: ['b_1'], set: { fill: '#ffdd66', dash: 'dashed', align: 'left' } },
  resolve: (state, { ids, set }) => {
    const given = styleParts.safeParse(set)
    if (!given.success) return styleProblem(given.error)
    if (partNames(given.data).length === 0) return refuse('invalid', 'Name a style property to change')
    const frames = []
    for (const key of ids) {
      const id = objectId.safeParse(key),
        item = id.success ? state.frames.get(id.data) : undefined
      if (item === undefined) return refuse('deleted', `Choose an existing frame instead of ${key.slice(0, 80)}`)
      if (given.data.degrees && (item.lane !== undefined || holdsLanes(state, item.id)))
        return refuse('invalid', `${called(item)} is part of swimlanes, which stand straight. Leave out degrees`)
      const { style } = item,
        after =
          style === undefined
            ? { ...firstStyle(set.preset ?? 'rect', state.theme), ...set }
            : style.outline !== undefined && set.preset !== undefined
              ? { outline: null, ...set }
              : set
      const before = Object.fromEntries(
        partNames(styleParts.parse(after)).map((name) => [name, style?.[name] ?? null] as const),
      )
      frames.push({ id: item.id, before, after })
    }
    return restyleParts.parse({ kind: 'restyle', frames })
  },
})
