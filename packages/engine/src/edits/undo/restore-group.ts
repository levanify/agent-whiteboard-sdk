import type { z } from 'zod'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { background } from '../../model/background.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { checkRelocations, relocate, relocations, relocationTouches } from '../../model/relocation.ts'
import { applyRestyle, checkRestyle, restyleParts, restyleTouches } from '../../model/restyle.ts'
import { theme } from '../../model/theme.ts'
import { edgesChange, patches } from './restore-connectors.ts'

/** Many frames and connectors that get other places and looks in one step, and the theme or the background of the board. */
export const groupParts = record({
  moves: relocations,
  looks: listOf(restyleParts.unwrap().shape.frames.unwrap().element),
  edges: patches.unwrap().shape.changes,
  theme: record({ before: theme.nullable(), after: theme.nullable() }).optional(),
  background: record({ before: background.nullable(), after: background.nullable() }).optional(),
})
export type GroupParts = z.output<typeof groupParts>

const turned = <Part extends { readonly before: unknown; readonly after: unknown }>(parts: readonly Part[]) =>
  parts.map((part) => ({ ...part, before: part.after, after: part.before }))
const restyled = (frames: GroupParts['looks']) => ({ kind: 'restyle' as const, frames })

export const groupChange = Object.freeze({
  version: 1,
  check: (state: BoardReader, { moves, looks, edges, theme, background }: GroupParts) => {
    if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
    if (moves.length + looks.length + edges.length === 0 && theme === undefined && background === undefined)
      return refuse('invalid', 'This changes nothing')
    if (theme !== undefined && JSON.stringify(state.theme ?? null) !== JSON.stringify(theme.before))
      return refuse('changed_since', 'Somebody gave the board another theme in the meantime')
    if (background !== undefined && JSON.stringify(state.background ?? null) !== JSON.stringify(background.before))
      return refuse('changed_since', 'Somebody gave the board another background in the meantime')
    return (
      checkRelocations(state, moves) ??
      (looks.length === 0 ? undefined : checkRestyle(state, restyled(looks))) ??
      (edges.length === 0 ? undefined : edgesChange.check(state, { changes: edges }))
    )
  },
  touches: (state: BoardReader, { moves, looks, edges, theme, background }: GroupParts): NonEmpty<Touch> => {
    const [first, ...others]: readonly Touch[] = [
      ...(theme === undefined ? [] : [{ writes: placeFrom('theme'), what: 'content' as const }]),
      ...(background === undefined ? [] : [{ writes: placeFrom('background'), what: 'content' as const }]),
      ...relocationTouches(state, moves),
      ...(looks.length === 0 ? [] : restyleTouches(state, restyled(looks))),
      ...(edges.length === 0 ? [] : edgesChange.touches(state, { changes: edges })),
    ]
    if (first === undefined) throw new Error('Missing checked change')
    return [first, ...others]
  },
  refuses: ['invalid', 'locked', 'deleted', 'changed_since'] as const,
  apply: (state: Board, { moves, looks, edges, theme, background }: GroupParts) => {
    if (theme !== undefined) state.dress(theme.after ?? undefined)
    if (background !== undefined) state.paint(background.after ?? undefined)
    relocate(state, moves)
    if (looks.length > 0) applyRestyle(state, restyled(looks))
    if (edges.length > 0) edgesChange.apply(state, { changes: edges })
    return undoWith(restoreGroup, {
      moves: turned(moves),
      looks: turned(looks),
      edges: turned(edges),
      ...(theme === undefined ? {} : { theme: { before: theme.after, after: theme.before } }),
      ...(background === undefined ? {} : { background: { before: background.after, after: background.before } }),
    })
  },
})
export const restoreGroup: Inverse<BoardReader, Board, 'restoreGroup', GroupParts> = defineInverse<
  BoardReader,
  Board
>()({ ...groupChange, name: 'restoreGroup', stored: groupParts })
