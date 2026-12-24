import { z } from 'zod'
import type { SessionHost } from '../kernel/changes/local-session.ts'
import { listOf, record } from '../kernel/define/ids.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { branches, branchId } from '../model/branches.ts'
import { edgeId, relocated } from '../model/connector.ts'
import { copiedContent } from '../model/copied-content.ts'
import { Board, type BoardTemplate, boardTemplate, type Frame, type FrameId } from '../model/frame.ts'
import { objectId } from '../model/spatial-index.ts'
import { readBoard, saveBoard } from './snapshot.ts'

function detached({ noteOwner: _owner, reactions: _reactions, ...frame }: Frame): Frame {
  return frame
}
export function copyBoard(bytes: Uint8Array, title: string, next: () => string, template?: BoardTemplate) {
  const original = readBoard(bytes)
  if (isRefusal(original)) return original
  if (typeof title !== 'string' || title.trim() === '') return refuse('invalid', 'Name the new board')
  const invalid = () => refuse('invalid', 'Provide fresh unique IDs for all copied objects')
  const publication = boardTemplate.optional().safeParse(template)
  if (!publication.success) return refuse('invalid', 'Supply up to 32 nonempty template tags of at most 64 characters')
  const mapped = new Map<FrameId, FrameId>(),
    allocated = new Set<FrameId>()
  for (const key of original.frames.keys()) {
    const id = objectId.safeParse('b_' + next().replace(/[^a-zA-Z0-9]/g, ''))
    if (!id.success || original.frames.has(id.data) || allocated.has(id.data)) return invalid()
    mapped.set(key, id.data)
    allocated.add(id.data)
  }
  const copy = new Board(title, [], [], publication.data)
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
      const fresh = branchId.safeParse('n_' + next().replace(/[^a-zA-Z0-9]/g, ''))
      if (!fresh.success || originalIds.has(fresh.data)) return invalid()
      mapping.set(branch.id, fresh.data)
    }
    const changed = branches.safeParse(
      item.branches.map((branch) => ({
        ...branch,
        id: mapping.get(branch.id),
        parent: branch.parent === null ? null : mapping.get(branch.parent),
      })),
    )
    if (!changed.success) return invalid()
    copy.put({ ...frame, branches: changed.data })
  }
  for (const edge of original.edges.values()) {
    const id = edgeId.safeParse('e_' + next().replace(/[^a-zA-Z0-9]/g, ''))
    if (!id.success || original.edges.has(id.data) || copy.edges.has(id.data)) return invalid()
    const copied = relocated(edge, (frame) => mapped.get(frame), { x: 0, y: 0 })
    if (copied === undefined) return invalid()
    copy.connect({ ...copied, id: id.data })
  }
  return saveBoard(copy)
}

const entry = record({
  key: z.string().trim().min(1),
  title: z.string().trim().min(1),
  tags: listOf(z.string().trim().min(1)),
})
export function templateLibrary<T>(duplicate: (bytes: Uint8Array, title: string, host: SessionHost) => T | Refusal) {
  const templates = new Map<string, { readonly entry: z.output<typeof entry>; readonly bytes: Uint8Array }>()
  return Object.freeze({
    publish: (input: z.input<typeof entry>, bytes: Uint8Array) => {
      const parsed = entry.safeParse(input)
      if (!parsed.success) return refuse('invalid', 'Supply a template key, title and tags')
      const board = readBoard(bytes)
      if (isRefusal(board)) return board
      const reusable = new Board(parsed.data.title, Array.from(board.frames.values(), detached))
      reusable.dress(board.theme)
      reusable.paint(board.background)
      for (const edge of board.edges.values()) reusable.connect(edge)
      const saved = saveBoard(reusable)
      const prior = templates.get(parsed.data.key)
      if (
        prior !== undefined &&
        (JSON.stringify(parsed.data) !== JSON.stringify(prior.entry) ||
          saved.length !== prior.bytes.length ||
          saved.some((v, i) => v !== prior.bytes[i]))
      )
        return refuse('changed_since', 'Use a new template key')
      templates.set(parsed.data.key, { entry: parsed.data, bytes: saved })
      return parsed.data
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
