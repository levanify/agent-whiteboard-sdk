import type { ReactNode } from 'react'
import { IconPress } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Action, pick } from './actions.ts'
import { keepsShape, moving, resizing, scaled, stretched, stretching } from './changes.ts'
import { around, type Box, drawn, type Picked, reaches } from './chosen.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { Typed } from './style-controls.tsx'

type Side = keyof Box
/** The box around frames and loose lines, as the panel shows it. */
export const placeOf = ({ roots, lines, among }: Picked, frames: readonly WorldFrame[]): Box | undefined =>
  around([...roots, ...reaches(lines, frames, among)])

/** What gives the box around frames and loose lines this place or size. One frame alone gets the very number. */
export function exactly(
  picked: Picked,
  frames: readonly WorldFrame[],
  side: Side,
  to: number,
): readonly Command[] | undefined {
  const { roots, lines } = picked,
    box = placeOf(picked, frames),
    [only] = roots.length === 1 && lines.length === 0 ? roots : []
  if (box === undefined || !Number.isFinite(to)) return undefined
  if (side === 'x' || side === 'y') {
    if (only !== undefined) return [{ edit: 'moveFrame', id: only.id, x: only.x, y: only.y, [side]: to }]
    return moving(picked, { x: 0, y: 0, [side]: to - box[side] })
  }
  const keeps = keepsShape(roots)
  if (to <= 0 || box[side] <= 0) return undefined
  if (only !== undefined && !keeps) {
    const { x, y, width, height } = only,
      placed = new Map([[only.id, { x, y, width, height, [side]: to }]])
    return resizing([only], placed, frames)
  }
  const scale = to / box[side],
    next: Box = keeps ? { ...box, width: box.width * scale, height: box.height * scale } : { ...box, [side]: to }
  return [
    ...resizing(roots, scaled(roots, box, next, frames), frames),
    ...drawn(lines, frames, picked.among).flatMap(({ edge, path }) =>
      stretching(edge.id, stretched(edge, path, box, next)),
    ),
  ]
}

const shown = (n: number): string => String(Math.round(n * 1000) / 1000)
interface Input extends Controls {
  readonly picked: Picked
  /** What can turn: all chosen frames, also those inside another one. */
  readonly turns: readonly WorldFrame[]
  readonly frames: readonly WorldFrame[]
  readonly revision: number
  readonly actions: readonly Action[]
}
/** Exact numbers for where the chosen things are, how big and how far turned. Several are moved and sized as one. */
export function PlaceControls({ picked, turns, frames, revision, actions, can, send }: Input): ReactNode {
  const box = placeOf(picked, frames),
    isAlone = picked.roots.length + picked.lines.length === 1
  if (box === undefined || !can('moveFrame')) return null
  const field = (side: Side, says: string, message: string) => (
    <label>
      {{ x: 'X', y: 'Y', width: phrase('W@width'), height: phrase('H@height') }[side]}
      <Typed
        says={isAlone ? says : phrase('{says} of the selection', { says })}
        value={shown(box[side])}
        inputMode="decimal"
        set={(typed) => {
          const edits = typed === '' ? undefined : exactly(picked, frames, side, Number(typed))
          return edits !== undefined && edits.length > 0 && send(edits, message, revision)
        }}
      />
    </label>
  )
  const degrees = new Set(turns.map((frame) => frame.style?.degrees ?? 0))
  return (
    <div className="ao-look ao-place" role="group" aria-label={phrase('Place and size')}>
      <div className="ao-look-row">
        <span>{phrase('Place')}</span>
        {field('x', 'X', 'Move')}
        {field('y', 'Y', 'Move')}
      </div>
      <div className="ao-look-row">
        <span>{phrase('Size')}</span>
        {field('width', phrase('Width'), 'Resize')}
        {field('height', phrase('Height'), 'Resize')}
      </div>
      {turns.length === 0 ? null : (
        <div className="ao-look-row">
          <span>{phrase('Turn')}</span>
          <Typed
            says={phrase('Rotation in degrees')}
            hint={phrase('Mixed')}
            value={degrees.size === 1 ? String([...degrees][0]) : ''}
            inputMode="decimal"
            set={(typed) =>
              typed !== '' &&
              Number.isFinite(Number(typed)) &&
              send(
                [{ edit: 'restyleFrames', ids: turns.map(({ id }) => id), set: { degrees: Number(typed) } }],
                'Turn frame',
                revision,
              )
            }
          />
        </div>
      )}
      <div className="ao-look-row">
        <span>{phrase('Flip')}</span>
        {pick(actions, 'flipX', 'flipY').map(({ id, icon, says, off, run }) =>
          icon === undefined ? null : <IconPress key={id} icon={icon} says={says} off={off === true} onPress={run} />,
        )}
      </div>
    </div>
  )
}
