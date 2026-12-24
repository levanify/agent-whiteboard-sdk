import type { BoardReader } from '../model/frame.ts'

type Step =
  | { readonly edit: 'deleteFrame'; readonly id: string }
  | { readonly edit: 'disconnectFrames'; readonly id: string }
  | { readonly edit: 'deleteComment'; readonly comment: string }

/** The batch that deletes a frame with all that is in it or attached to it. */
export function deletionOf(state: BoardReader, id: string): readonly Step[] {
  const frames = [...state.frames.values()].filter((frame) => frame.id === id).map((frame) => frame.id)
  for (const frame of frames) frames.push(...(state.children.get(frame) ?? []))
  const gone = new Set<string>(frames)
  return [
    ...[...state.edges.values()]
      .filter((edge) => gone.has(edge.from.id) || gone.has(edge.to.id))
      .map((edge) => ({ edit: 'disconnectFrames' as const, id: edge.id })),
    ...state.margin.comments
      .filter((comment) => gone.has(comment.at.split('/')[0] ?? ''))
      .map((comment) => ({ edit: 'deleteComment' as const, comment: comment.id })),
    ...frames.reverse().map((frame) => ({ edit: 'deleteFrame' as const, id: frame })),
  ]
}
