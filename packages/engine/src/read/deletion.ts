import { commentedOn } from '../model/comment-spot.ts'
import { framesOf } from '../model/connector.ts'
import type { BoardReader, Frame } from '../model/frame.ts'
import { kanbanOf } from '../model/kanban.ts'

type Step =
  | { readonly edit: 'deleteFrame'; readonly id: string }
  | { readonly edit: 'disconnectFrames'; readonly id: string }
  | { readonly edit: 'deleteComment'; readonly comment: string }
  | { readonly edit: 'tidyKanban'; readonly id: string }

/** The batch that deletes frames and lines with all that is in them or attached to them. */
export function deletionOf(state: BoardReader, ...ids: readonly string[]): readonly Step[] {
  const asked = new Set(ids)
  // A frame inside another one of these goes with that one.
  const isWithin = ({ parent }: Frame): boolean => {
    const holder = parent === null ? undefined : state.frames.get(parent)
    return holder !== undefined && (asked.has(holder.id) || isWithin(holder))
  }
  const frames = [...state.frames.values()]
    .filter((frame) => asked.has(frame.id) && !isWithin(frame))
    .map((frame) => frame.id)
  const roots = frames.slice()
  for (const frame of frames) frames.push(...(state.children.get(frame) ?? []))
  const gone = new Set<string>(frames)
  // What is left of each kanban closes the gaps.
  const left = new Set(
    roots.flatMap((id) => {
      const { board, columns = [] } = kanbanOf(state, id) ?? {}
      return [board, ...columns.map((column) => column.frame)].find((one) => one && !gone.has(one.id))?.id ?? []
    }),
  )
  const lines = [...state.edges.values()].filter(
    (edge) => asked.has(edge.id) || framesOf(edge).some((frame) => gone.has(frame)),
  )
  for (const { id } of lines) gone.add(id)
  return [
    ...state.margin.comments
      .filter((comment) => gone.has(commentedOn(comment) ?? ''))
      .map((comment) => ({ edit: 'deleteComment' as const, comment: comment.id })),
    ...lines.map((edge) => ({ edit: 'disconnectFrames' as const, id: edge.id })),
    ...frames.reverse().map((frame) => ({ edit: 'deleteFrame' as const, id: frame })),
    ...[...left].map((id) => ({ edit: 'tidyKanban' as const, id })),
  ]
}
