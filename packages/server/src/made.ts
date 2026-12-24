import type { BoardReader, Change } from '@agent-whiteboard/engine'

const commenting = new Set(['addComment', 'replyToComment'])
/**
 * The frames, connectors, comments and replies that a change put on the board and that are still there, also when
 * it is asked again.
 */
export function madeBy({ recorded }: Change, { frames, edges, margin }: BoardReader): readonly string[] {
  const begun = new Set(
    recorded.touched.flatMap((touch) =>
      'writes' in touch && touch.what === 'existence' ? [touch.writes.split('/')[0]] : [],
    ),
  )
  for (const { edit, recorded: stored } of recorded.edits)
    if (commenting.has(edit)) begun.add((stored as { readonly id: string }).id)
  const said = margin.comments.flatMap(({ id, replies }) => [id, ...replies.map((reply) => reply.id)])
  return [...frames.keys(), ...edges.keys(), ...said].filter((id) => begun.has(id))
}
/** The IDs of the frames and connectors that a change was about. */
export const touchedBy = ({ recorded }: Change): ReadonlySet<string> =>
  new Set(recorded.touched.flatMap((touch) => ('writes' in touch ? [touch.writes.split('/')[0] ?? ''] : [])))
