import { Result, Schema } from 'effect'
import type { SessionHost } from '../kernel/changes/local-session.ts'
import { listOf, record } from '../kernel/define/ids.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { trimmed } from '../kernel/define/rewriting.ts'
import { branches, branchId } from '../model/branches.ts'
import { edgeId, relocated } from '../model/connector.ts'
import { copiedContent } from '../model/copied-content.ts'
import { Board, type BoardTemplate, boardTemplate, type Frame, type FrameId } from '../model/frame.ts'
import { objectId } from '../model/spatial-index.ts'
import { readBoard, saveBoard } from './snapshot.ts'

function detached({ noteOwner: _owner, reactions: _reactions, ...frame }: Frame): Frame {
  return frame
}
const publicationIfAny = Schema.optional(boardTemplate)
export function copyBoard(bytes: Uint8Array, title: string, next: () => string, template?: BoardTemplate) {
  const original = readBoard(bytes)
  if (isRefusal(original)) return original
  if (typeof title !== 'string' || title.trim() === '') return refuse('invalid', 'Name the new board')
  const invalid = () => refuse('invalid', 'Provide fresh unique IDs for all copied objects')
  const publication = readAs(publicationIfAny, template)
  if (Result.isFailure(publication))
    return refuse('invalid', 'Supply up to 32 nonempty template tags of at most 64 characters')
  const mapped = new Map<FrameId, FrameId>(),
    allocated = new Set<FrameId>()
  for (const key of original.frames.keys()) {
    const id = readAs(objectId, 'b_' + next().replace(/[^a-zA-Z0-9]/g, ''))
    if (Result.isFailure(id) || original.frames.has(id.success) || allocated.has(id.success)) return invalid()
    mapped.set(key, id.success)
    allocated.add(id.success)
  }
  const copy = new Board(title, [], [], publication.success)
  copy.dress(original.theme)
  copy.paint(original.background)
  for (const item of original.frames.values()) {
    const id = mapped.get(item.id),
      parent = item.parent === null ? null : mapped.get(item.parent)
    if (id === undefined || parent === undefined) return invalid()
    const content = copiedContent(
      item,
      (frame) => mapped.get(frame),
      item.chart && original.frames.get(item.chart.table)?.matrix,
    )
    const frame: Frame = { ...detached(content), id, parent }
    if (item.branches === undefined) {
      copy.put(frame)
      continue
    }
    const originalIds = new Set(item.branches.map((branch) => branch.id))
    const mapping = new Map<string, string>()
    for (const branch of item.branches) {
      const fresh = readAs(branchId, 'n_' + next().replace(/[^a-zA-Z0-9]/g, ''))
      if (Result.isFailure(fresh) || originalIds.has(fresh.success)) return invalid()
      mapping.set(branch.id, fresh.success)
    }
    const changed = readAs(
      branches,
      item.branches.map((branch) => ({
        ...branch,
        id: mapping.get(branch.id),
        parent: branch.parent === null ? null : mapping.get(branch.parent),
      })),
    )
    if (Result.isFailure(changed)) return invalid()
    copy.put({ ...frame, branches: changed.success })
  }
  for (const edge of original.edges.values()) {
    const id = readAs(edgeId, 'e_' + next().replace(/[^a-zA-Z0-9]/g, ''))
    if (Result.isFailure(id) || original.edges.has(id.success) || copy.edges.has(id.success)) return invalid()
    const copied = relocated(edge, (frame) => mapped.get(frame), { x: 0, y: 0 })
    if (copied === undefined) return invalid()
    copy.connect({ ...copied, id: id.success })
  }
  return saveBoard(copy)
}

const entry = record({
  key: trimmed.check(Schema.isMinCodePoints(1)),
  title: trimmed.check(Schema.isMinCodePoints(1)),
  tags: listOf(trimmed.check(Schema.isMinCodePoints(1))),
})
export function templateLibrary<T>(duplicate: (bytes: Uint8Array, title: string, host: SessionHost) => T | Refusal) {
  const templates = new Map<string, { readonly entry: typeof entry.Type; readonly bytes: Uint8Array }>()
  return Object.freeze({
    publish: (input: typeof entry.Encoded, bytes: Uint8Array) => {
      const parsed = readAs(entry, input)
      if (Result.isFailure(parsed)) return refuse('invalid', 'Supply a template key, title and tags')
      const board = readBoard(bytes)
      if (isRefusal(board)) return board
      const reusable = new Board(parsed.success.title, Array.from(board.frames.values(), detached))
      reusable.dress(board.theme)
      reusable.paint(board.background)
      for (const edge of board.edges.values()) reusable.connect(edge)
      const saved = saveBoard(reusable)
      const prior = templates.get(parsed.success.key)
      if (
        prior !== undefined &&
        (JSON.stringify(parsed.success) !== JSON.stringify(prior.entry) ||
          saved.length !== prior.bytes.length ||
          saved.some((v, i) => v !== prior.bytes[i]))
      )
        return refuse('changed_since', 'Use a new template key')
      templates.set(parsed.success.key, { entry: parsed.success, bytes: saved })
      return parsed.success
    },
    search: (text: string) =>
      Array.from(templates.values(), (value) => value.entry).filter((item) =>
        [item.title, ...item.tags].some((word) => word.toLowerCase().includes(text.toLowerCase())),
      ),
    instantiate: (key: string, title: string, host: SessionHost) => {
      const template = templates.get(key)
      return template === undefined
        ? refuse('deleted', 'Choose an existing template')
        : duplicate(template.bytes, title, host)
    },
  })
}
