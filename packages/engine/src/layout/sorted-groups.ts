import type { Frame } from '../model/frame.ts'
import { colourName } from '../read/look-words.ts'
import { grid, type Spots, type Step } from './layered.ts'

export const sortings = ['tag', 'colour', 'author'] as const
export type Sorting = (typeof sortings)[number]
export type People = readonly { readonly id: string; readonly name: string }[]
/** What stands above a group, and where. */
export interface Name {
  readonly label: string
  readonly along: number
  readonly across: number
  readonly long: number
  readonly wide: number
}
const without = { tag: 'No tag', colour: 'No colour', author: 'No author' } as const
/** The name of the group that a frame belongs to. One with several tags goes with the first. */
export function groupOf(
  { tags, style, noteOwner }: Pick<Frame, 'tags' | 'style' | 'noteOwner'>,
  by: Sorting,
  people: People,
): string {
  if (by === 'tag') return tags?.[0]?.name ?? without.tag
  if (by === 'author')
    return noteOwner === undefined
      ? without.author
      : (people.find(({ id }) => id === noteOwner)?.name ?? 'Somebody else')
  if (style?.fill === 'none') return without.colour
  const name = colourName(style?.fill ?? '#ffffff')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

const nameHeight = 40
/** Groups side by side under their names, in as many rows as it takes. The ones that belong nowhere come last. */
export function inGroups(
  steps: readonly Step[],
  keys: ReadonlyMap<string, string>,
  named: ReadonlyMap<string, Step>,
  {
    gap,
    columns,
    width,
  }: { readonly gap: number; readonly columns?: number | undefined; readonly width?: number | undefined },
  /** Names that no frame has yet are put here. */
  missing: Name[],
): Spots {
  const groups = new Map<string, Step[]>()
  for (const step of steps) {
    const key = keys.get(step.id)
    if (key !== undefined) groups.set(key, [...(groups.get(key) ?? []), step])
  }
  const last = new Set<string>(Object.values(without))
  const blocks = [...groups]
    .sort(([a], [b]) => Number(last.has(a)) - Number(last.has(b)) || (a < b ? -1 : 1))
    .map(([label, group]) => {
      const inside = grid(group, gap, columns),
        name = named.get(label) ?? { id: undefined, long: Math.max(180, label.length * 11 + 24), wide: nameHeight }
      const end = (from: 'along' | 'across', long: 'long' | 'wide') =>
        Math.max(...group.map((step) => (inside.get(step.id)?.[from] ?? 0) + step[long]))
      return {
        label,
        inside,
        name,
        long: Math.max(name.long, end('along', 'long')),
        wide: name.wide + gap / 2 + end('across', 'wide'),
      }
    })
  const room = blocks.reduce((sum, { long, wide }) => sum + (long + gap * 2) * (wide + gap * 2), 0),
    most = width ?? (blocks.length < 5 ? Infinity : Math.sqrt(room) * 1.5),
    spots: Spots = new Map()
  let along = 0,
    across = 0,
    next = 0
  for (const { label, inside, name, long, wide } of blocks) {
    if (along > 0 && along + long > most) {
      along = 0
      across = next
    }
    if (name.id === undefined) missing.push({ label, along, across, long: name.long, wide: name.wide })
    else spots.set(name.id, { along, across })
    for (const [id, spot] of inside)
      spots.set(id, { along: along + spot.along, across: across + name.wide + gap / 2 + spot.across })
    along += long + gap * 2
    next = Math.max(next, across + wide + gap * 2)
  }
  return spots
}
