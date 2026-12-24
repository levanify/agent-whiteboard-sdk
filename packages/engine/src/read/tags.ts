import type { Frame, FrameId } from '../model/frame.ts'

export interface TagOnBoard {
  readonly name: string
  readonly colour: string
  readonly ids: readonly FrameId[]
}
/** The tags of a board by name, each with the frames that have it. */
export function tagsOf({
  frames,
}: {
  readonly frames: { readonly values: () => Iterable<Pick<Frame, 'id' | 'tags'>> }
}): readonly TagOnBoard[] {
  const found = new Map<string, { readonly name: string; readonly colour: string; readonly ids: FrameId[] }>()
  for (const { id, tags = [] } of frames.values())
    for (const { name, colour } of tags) {
      const one = found.get(name) ?? { name, colour, ids: [] }
      one.ids.push(id)
      found.set(name, one)
    }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
}

export const tagColours = ['#ffc9b0', '#c4dcfb', '#bfe8d4', '#d9ccf5', '#ffe27a', '#f9c5d8', '#e4e7ec'] as const
export const sameTag = (name: string): string => name.trim().toLowerCase()
type Named = Pick<TagOnBoard, 'name' | 'colour'>
/**
 * Tags by the names that somebody wrote, each once. One that the board has already keeps its spelling and its colour. A
 * new one gets a colour that no other has, while there are any.
 */
export function tagsNamed(
  state: Parameters<typeof tagsOf>[0],
  asked: readonly (Pick<Named, 'name'> & { readonly colour?: string | undefined })[],
): readonly Named[] {
  const known = new Map(tagsOf(state).map((tag) => [sameTag(tag.name), tag])),
    used = new Set([...known.values(), ...asked].map(({ colour }) => colour))
  const named = new Map<string, Named>()
  for (const { name, colour: wanted } of asked) {
    const tag = known.get(sameTag(name)),
      colour = wanted ?? tag?.colour ?? tagColours.find((one) => !used.has(one)) ?? tagColours[0]
    used.add(colour)
    named.set(sameTag(name), { name: tag?.name ?? name.trim(), colour })
  }
  return [...named.values()]
}
