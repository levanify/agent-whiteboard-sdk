import { freshIds } from '../edits/frames/insert-frames.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { Board, type BoardTemplate, boardTemplate } from '../model/frame.ts'
import { readBoard, saveBoard } from './snapshot.ts'

/** The same board under new IDs, without its comments. */
export function copyBoard(bytes: Uint8Array, title: string, next: () => string, template?: BoardTemplate) {
  const original = readBoard(bytes)
  if (isRefusal(original)) return original
  if (typeof title !== 'string' || title.trim() === '') return refuse('invalid', 'Name the new board')
  const publication = boardTemplate.optional().safeParse(template)
  if (!publication.success) return refuse('invalid', 'Supply up to 32 nonempty template tags of at most 64 characters')
  const group = freshIds({ frames: [...original.frames.values()], connectors: [...original.edges.values()] }, next)
  if (isRefusal(group)) return group
  const copy = new Board(title, group.frames, [], publication.data)
  copy.dress(original.theme)
  copy.paint(original.background)
  for (const edge of group.connectors) copy.connect(edge)
  return saveBoard(copy)
}
