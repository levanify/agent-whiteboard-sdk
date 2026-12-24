import { refuse } from '../../kernel/define/refusal.ts'
import type { Preset } from '../../model/shape.ts'
import type { Notes } from '../notes.ts'
import { isSpoken, linesOf, type No, type Opened, wrong } from './source.ts'
import { wordsOf } from './words.ts'

export interface ReadMap {
  readonly kind: 'map'
  readonly label: string
  readonly preset: Preset
  readonly branches: readonly { readonly id: string; readonly parent: string | null; readonly label: string }[]
}
const most = 1000
const shapes: readonly (readonly [open: string, close: string, preset: Preset])[] = [
  ['((', '))', 'ellipse'],
  ['))', '((', 'star'],
  ['{{', '}}', 'hexagon'],
  [')', '(', 'cloud'],
  ['[', ']', 'rect'],
  ['(', ')', 'rounded'],
]
/** A text such as id((Words)), or only words. */
function nodeOf(line: string): { readonly said: string; readonly preset: Preset | undefined } {
  const at = line.search(/[[({)]/),
    rest = at < 0 ? '' : line.slice(at),
    shape = shapes.find(
      ([open, close]) => rest.startsWith(open) && rest.endsWith(close) && rest.length > open.length + close.length,
    )
  // Words before a bracket are an ID only if there is no space in them.
  if (shape === undefined || /\s/.test(line.slice(0, at).trim())) return { said: line, preset: undefined }
  return { said: rest.slice(shape[0].length, -shape[1].length), preset: shape[2] }
}

export function readMindMap({ body }: Opened, notes: Notes): ReadMap | No {
  let root: { readonly label: string; readonly preset: Preset } | undefined,
    /** The branches from the middle to where the text is now, with how far each is indented. */
    path: { readonly deep: number; readonly id: string | null }[] = []
  const branches: ReadMap['branches'][number][] = []
  for (const line of linesOf(body)) {
    const trimmed = line.trim(),
      deep = line.length - line.trimStart().length
    if (isSpoken(trimmed, notes)) continue
    if (/^::icon\(|^:::/.test(trimmed)) {
      notes.add(trimmed.startsWith('::icon') ? 'The icon of a branch' : 'The style of a branch')
      continue
    }
    const { said, preset } = nodeOf(trimmed),
      words = wordsOf(said, notes),
      label = words?.label.replaceAll('\n', ' ').trim() ?? ''
    if (label === '') return wrong(trimmed, 'A branch needs a text')
    if (words?.runs !== undefined) notes.add('Bold or slanted words on a branch')
    if (root === undefined) {
      root = { label, preset: preset ?? 'rounded' }
      path = [{ deep, id: null }]
      continue
    }
    path = path.filter((one) => one.deep < deep)
    const parent = path.at(-1)
    if (parent === undefined)
      return wrong(trimmed, 'A mind map has one middle. Indent this line further than the first one')
    if (preset !== undefined && preset !== 'rounded') notes.add('The shape of a branch')
    const id = `n_${branches.length + 1}`
    branches.push({ id, parent: parent.id, label })
    path.push({ deep, id })
    if (branches.length > most) return refuse('invalid', `A mind map has at most ${most} branches`)
  }
  return root === undefined
    ? refuse('invalid', 'Write the middle of the mind map under mindmap, and its branches indented under that')
    : { kind: 'map', ...root, branches }
}
