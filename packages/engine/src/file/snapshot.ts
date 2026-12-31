import { Result, Schema } from 'effect'
import { Comment } from '../drawing/model/margin.ts'
import { exactly } from '../kernel/define/exactly.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { background } from '../model/background.ts'
import { connector } from '../model/connector.ts'
import { Board, type BoardReader, badEnds, boardTemplate, frame, validTree } from '../model/frame.ts'
import { theme } from '../model/theme.ts'
import { bytesOfText, strictUtf8 } from '../xml/encoding.ts'

const snapshot = exactly({
  version: Schema.Literal(1),
  template: Schema.optional(boardTemplate),
  theme: Schema.optional(theme),
  background: Schema.optional(background),
  comments: Schema.optional(Schema.Array(Comment)),
  title: Schema.String,
  frames: Schema.Array(frame),
  edges: Schema.optional(Schema.Array(connector)),
})
export function saveBoard(state: BoardReader): Uint8Array {
  const edges = state.edges.size === 0 ? undefined : Array.from(state.edges.values())
  const comments = state.margin.comments.length === 0 ? undefined : state.margin.comments
  return bytesOfText(
    JSON.stringify({
      version: 1,
      title: state.title,
      template: state.template,
      theme: state.theme,
      background: state.background,
      comments,
      frames: Array.from(state.frames.values()),
      edges,
    }),
  )
}

const invalid = () => refuse('invalid', 'Supply a version 1 board with unique frames and an acyclic parent tree')
export function readBoard(bytes: Uint8Array): Board | Refusal {
  const text = strictUtf8(bytes)
  if (text === undefined) return invalid()
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return refuse('invalid', 'Supply valid JSON')
    throw error
  }
  return boardIn(value)
}
/** Checks everything about a saved board, wherever it comes from. */
export function boardIn(value: unknown): Board | Refusal {
  const parsed = readAs(snapshot, value)
  if (Result.isFailure(parsed)) return invalid()
  const state = new Board(parsed.success.title, parsed.success.frames, parsed.success.comments, parsed.success.template)
  state.dress(parsed.success.theme)
  state.paint(parsed.success.background)
  if (
    state.template !== undefined &&
    (state.margin.comments.length > 0 ||
      parsed.success.frames.some((f) => f.noteOwner !== undefined || f.reactions !== undefined))
  )
    return invalid()
  for (const edge of parsed.success.edges ?? []) {
    if (state.edges.has(edge.id) || badEnds(state, edge) !== undefined) return invalid()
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
  return state.frames.size === parsed.success.frames.length && validTree(state) ? state : invalid()
}
