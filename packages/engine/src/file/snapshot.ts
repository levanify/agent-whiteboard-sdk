import { z } from 'zod'
import { Comment } from '../drawing/model/margin.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { connector } from '../model/connector.ts'
import { Board, type BoardReader, boardTemplate, frame, validTree } from '../model/frame.ts'
import { bytesOfText, strictUtf8 } from '../xml/encoding.ts'

const snapshot = z.strictObject({
  version: z.literal(1),
  template: boardTemplate.optional(),
  comments: z.array(Comment).optional(),
  title: z.string(),
  frames: z.array(frame),
  edges: z.array(connector).optional(),
})
export function saveBoard(state: BoardReader): Uint8Array {
  const edges = state.edges.size === 0 ? undefined : Array.from(state.edges.values())
  const comments = state.margin.comments.length === 0 ? undefined : state.margin.comments
  return bytesOfText(
    JSON.stringify({
      version: 1,
      title: state.title,
      template: state.template,
      comments,
      frames: Array.from(state.frames.values()),
      edges,
    }),
  )
}

export function readBoard(bytes: Uint8Array): Board | Refusal {
  const invalid = () => refuse('invalid', 'Supply a version 1 board with unique frames and an acyclic parent tree')
  const text = strictUtf8(bytes)
  if (text === undefined) return invalid()
  let parsed: ReturnType<typeof snapshot.safeParse>
  try {
    parsed = snapshot.safeParse(JSON.parse(text))
  } catch (error) {
    if (error instanceof SyntaxError) return refuse('invalid', 'Supply valid JSON')
    throw error
  }
  if (!parsed.success) return invalid()
  const state = new Board(parsed.data.title, parsed.data.frames, parsed.data.comments, parsed.data.template)
  if (
    state.template !== undefined &&
    (state.margin.comments.length > 0 || parsed.data.frames.some((f) => f.noteOwner !== undefined))
  )
    return invalid()
  for (const edge of parsed.data.edges ?? []) {
    if (
      state.edges.has(edge.id) ||
      edge.from.id === edge.to.id ||
      !state.frames.has(edge.from.id) ||
      !state.frames.has(edge.to.id)
    )
      return invalid()
    state.connect(edge)
  }
  const ids = new Set<string>()
  for (const comment of state.margin.comments) {
    if (state.addressOf(comment.at) === undefined) return invalid()
    for (const message of [comment, ...comment.replies]) {
      if (ids.has(message.id) || message.text.trim() === '' || message.text.length > 10000) return invalid()
      ids.add(message.id)
    }
  }
  return state.frames.size === parsed.data.frames.length && validTree(state) ? state : invalid()
}
