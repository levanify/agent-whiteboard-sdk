import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Action, ActionId } from './actions.ts'
import { waysOf } from './chosen.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'

const ways = perLanguage(
  () =>
    [
      { id: 'layFlow', name: phrase('Flow'), says: phrase('Lay out as a flow'), way: { layout: 'flow' } },
      {
        id: 'layFlowDown',
        name: phrase('Flow down'),
        says: phrase('Lay out as a flow down'),
        way: { layout: 'flow', direction: 'down' },
      },
      {
        id: 'layFlowLeft',
        name: phrase('Flow left'),
        says: phrase('Lay out as a flow from right to left'),
        way: { layout: 'flow', direction: 'left' },
      },
      {
        id: 'layFlowUp',
        name: phrase('Flow up'),
        says: phrase('Lay out as a flow up'),
        way: { layout: 'flow', direction: 'up' },
      },
      { id: 'layTree', name: phrase('Tree'), says: phrase('Lay out as a tree'), way: { layout: 'tree' } },
      {
        id: 'layTreeRight',
        name: phrase('Tree to the right'),
        says: phrase('Lay out as a tree to the right'),
        way: { layout: 'tree', direction: 'right' },
      },
      { id: 'layCircle', name: phrase('Circle'), says: phrase('Lay out in a circle'), way: { layout: 'circle' } },
      { id: 'layGrid', name: phrase('Grid'), says: phrase('Lay out as a grid'), way: { layout: 'grid' } },
      {
        id: 'sortByTag',
        name: phrase('Groups by tag'),
        says: phrase('Sort into groups by tag'),
        way: { layout: 'groups', by: 'tag' },
      },
      {
        id: 'sortByColour',
        name: phrase('Groups by colour'),
        says: phrase('Sort into groups by colour'),
        way: { layout: 'groups', by: 'colour' },
      },
      {
        id: 'sortByAuthor',
        name: phrase('Groups by author'),
        says: phrase('Sort into groups by who wrote them'),
        way: { layout: 'groups', by: 'author' },
      },
    ] as const satisfies readonly { readonly id: ActionId; readonly [more: string]: unknown }[],
)
export const layoutIds: readonly ActionId[] = ways.map(({ id }) => id)
const mostAtOnce = 1000

/** Places two or more chosen frames, or all that is in chosen swimlanes, neatly, in one step that can be undone. */
export function layoutActions(
  chosen: readonly WorldFrame[],
  frames: readonly WorldFrame[],
  { can, send }: Controls,
): readonly Action[] {
  if (!can('layoutFrames')) return []
  const ids = chosen
    .filter((frame) => !frame.locked && frame.entity !== 'sequence' && frame.artwork?.kind !== 'ink')
    .map((frame) => frame.id)
  // Swimlanes stand for all that is in them, which goes the way of the lanes.
  const pools = waysOf(frames),
    hasLanes = chosen.some(({ id, lane }) => lane !== undefined || pools.has(id))
  return ways
    .filter(({ id }) => !hasLanes || id === 'layFlow')
    .map(({ id, says, way }) => ({
      id,
      part: 'Arrange',
      says,
      off: ids.length < (hasLanes ? 1 : 2) || ids.length > mostAtOnce,
      run: () => void send([{ edit: 'layoutFrames', ids, ...way }], 'Lay out frames'),
    }))
}

export function LayOut({ actions }: { readonly actions: readonly Action[] }): ReactNode {
  const [isOpen, open] = useState(false),
    now = ways.flatMap(({ id, name }) =>
      actions.filter((action) => action.id === id && action.off !== true).map((action) => ({ ...action, name })),
    )
  if (now.length === 0) return null
  return (
    <div className="ao-board-fields" role="group" aria-label={phrase('Lay out')}>
      <Press says={phrase('Lay out')} on={isOpen} onPress={() => open(!isOpen)} />
      {isOpen
        ? now.map(({ id, name, run }) => (
            <Press
              key={id}
              says={name}
              look="plain"
              onPress={() => {
                run()
                open(false)
              }}
            />
          ))
        : null}
    </div>
  )
}
