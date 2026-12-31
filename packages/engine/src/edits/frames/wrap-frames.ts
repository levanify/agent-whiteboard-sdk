import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, called, type Frame, frame } from '../../model/frame.ts'
import { existing, isSeated } from '../../model/kanban.ts'
import { newFrameId, ownId } from '../../model/own-id.ts'
import { layersOf, rework } from '../../model/rework.ts'
import { reachOf, sectionRoom } from '../../model/section.ts'
import { firstStyle } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const room = Schema.optional(
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1000)).annotate({
    description: `The space between the sides of the section and what is in it, ${sectionRoom} if left out`,
  }),
)

export const wrapFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'wrapFrames',
  role: 'editor',
  says: 'Put a new section around frames, so that they move with it. They stay where they are, and the section gets just large enough. All of them have to be on the open board or in the same frame',
  input: record({
    id: ownId,
    ids: Schema.Array(Schema.String)
      .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
      .annotate({ readOnly: true })
      .annotate({ description: 'The frames. What is inside them goes along' }),
    title: Schema.optional(
      Schema.String.check(isUpTo(200)).annotate({
        description: 'What the section is called. "Section" if left out',
      }),
    ),
    room,
  }),
  stored: rework,
  example: { id: 'b_plan', ids: ['b_1', 'b_2'], title: 'Plan' },
  resolve: (state, { id, ids, title = 'Section', room = sectionRoom }, context) => {
    const asked = new Set(ids),
      chosen: Frame[] = []
    for (const key of asked) {
      const item = existing(state, key)
      if (isRefusal(item)) return refuse('deleted', `There is no frame ${key}`)
      const above = ancestry(state, item.parent)
      if (isRefusal(above)) return above
      if (!above.some((one) => asked.has(one.id))) chosen.push(item)
    }
    const [first] = chosen
    if (first === undefined) return refuse('invalid', 'Choose at least one frame')
    const apart = chosen.find(({ parent }) => parent !== first.parent)
    if (apart !== undefined)
      return refuse(
        'invalid',
        `${called(first)} and ${called(apart)} are not in the same frame. Move one of them with reparentFrame first, or leave it out`,
      )
    const seated = chosen.find((item) => isSeated(state, item))
    if (seated !== undefined)
      return refuse(
        'invalid',
        `${called(seated)} belongs to a kanban or to swimlanes. Put the section around the whole of it`,
      )
    const reaches = chosen.map((item) => reachOf(state, item, item.x, item.y)),
      left = Math.floor(Math.min(...reaches.map((one) => one.left)) - room),
      top = Math.floor(Math.min(...reaches.map((one) => one.top)) - room),
      right = Math.ceil(Math.max(...reaches.map((one) => one.right)) + room),
      bottom = Math.ceil(Math.max(...reaches.map((one) => one.bottom)) + room)
    const own = newFrameId(state, id, context)
    if (isRefusal(own)) return own
    const section = readAs(frame, {
      ...{ id: own, parent: first.parent, x: left, y: top, width: right - left, height: bottom - top },
      ...{ label: title, clip: false, locked: false, style: firstStyle('section', state.theme) },
    })
    if (Result.isFailure(section)) return refuse('invalid', 'These frames are too far from the middle of the board')
    const lowest = layersOf(
      state,
      chosen.map((item) => item.id),
    ).at(-1)
    const moved = chosen.map((item) => ({
      id: item.id,
      before: { parent: item.parent, x: item.x, y: item.y },
      after: { parent: own, x: item.x - left, y: item.y - top },
    }))
    const change = readAs(rework, {
      ...{ kind: 'rework', made: [section.success], gone: [], moved },
      layers: [{ id: own, above: lowest?.above ?? [] }],
    })
    return Result.isSuccess(change) ? change.success : refuse('invalid', 'These frames are too far from each other')
  },
})
