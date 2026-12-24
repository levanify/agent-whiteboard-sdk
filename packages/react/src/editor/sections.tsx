import {
  type BoardReader,
  deletionOf,
  type Frame,
  framesOf,
  notFitting,
  proportionNames,
  type SectionProportions,
  sectionProportions,
} from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Action, type ActionId, pick } from './actions.ts'
import type { Chosen } from './chosen.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { newFrameId } from './steps.ts'

export const sectionIds: readonly ActionId[] = ['wrap', 'fitSection', 'growing', 'dissolve']

const isSection = (frame: Pick<Frame, 'style'>): boolean => frame.style?.preset === 'section'
/** Takes a section away. Lines to it and comments on it have nothing to hold them then. */
export function dissolving(reader: BoardReader, id: string): readonly Command[] {
  const onIt = deletionOf(reader, id).filter(
    (step) =>
      (step.edit === 'disconnectFrames' &&
        [...reader.edges.values()].some((edge) => edge.id === step.id && framesOf(edge).some((one) => one === id))) ||
      (step.edit === 'deleteComment' &&
        reader.margin.comments.some((comment) => comment.id === step.comment && comment.at.split('/')[0] === id)),
  )
  return [...onIt, { edit: 'dissolveFrame', id }]
}

interface Input extends Controls {
  readonly reader: BoardReader
  readonly frames: readonly WorldFrame[]
  /** The outermost of what is chosen, without what is locked. */
  readonly free: readonly WorldFrame[]
  /** Whether something among the choice is locked, so that not all of it could go into a section. */
  readonly holdsLocked: boolean
  /** What a kanban or swimlanes give their places. */
  readonly seated: ReadonlySet<string>
  readonly choose: (chosen: Chosen) => void
}
/** Puts a section around what is chosen, and what can be done with one that is there. */
export function sectionActions(input: Input): readonly Action[] {
  const { reader, frames, free, holdsLocked, seated, choose, can, send } = input
  if (!can('wrapFrames')) return []
  const [one] = free.length === 1 ? free : [],
    saved = one && reader.frames.get(one.id),
    inside = one === undefined ? [] : frames.filter((frame) => frame.parent === one.id),
    canFit = saved !== undefined && inside.length > 0 && notFitting(reader, saved) === undefined
  const part = 'Arrange' as const
  return [
    {
      ...{ id: 'wrap', part, says: phrase('Put a section around it'), keys: ['Shift+F'] },
      off:
        free.length === 0 ||
        holdsLocked ||
        new Set(free.map(({ parent }) => parent)).size > 1 ||
        free.some(({ id }) => seated.has(id)),
      run: () => {
        const id = newFrameId()
        if (send([{ edit: 'wrapFrames', id, ids: free.map((frame) => frame.id) }], 'Put a section around it'))
          choose(new Set([id]))
      },
    },
    {
      ...{ id: 'fitSection', part, says: phrase('Fit to its contents') },
      off: !canFit,
      run: () => {
        if (one !== undefined) send([{ edit: 'fitFrame', id: one.id }], 'Fit to its contents')
      },
    },
    {
      ...{ id: 'growing', part },
      says: saved?.grows === true ? phrase('Stop growing with its contents') : phrase('Grow with its contents'),
      off: saved === undefined || !isSection(saved) || notFitting(reader, saved) !== undefined,
      run: () => {
        if (saved !== undefined)
          send([{ edit: 'growFrame', id: saved.id, grows: saved.grows !== true }], 'Change how a section grows')
      },
    },
    {
      ...{ id: 'dissolve', part },
      says:
        saved !== undefined && isSection(saved)
          ? phrase('Remove the section, keep its contents')
          : phrase('Remove the frame around it'),
      off: !canFit || inside.some(({ locked }) => locked),
      run: () => {
        if (one !== undefined && send(dissolving(reader, one.id), 'Remove a section'))
          choose(new Set(inside.map(({ id }) => id)))
      },
    },
  ]
}

const proportionsOf = ({ width, height }: WorldFrame): SectionProportions | undefined =>
  proportionNames.find((name) => Math.abs(width / height / sectionProportions[name] - 1) < 0.005)

interface Shown extends Controls {
  readonly frame: WorldFrame
  readonly actions: readonly Action[]
}
/** The proportions of a section, and how it follows what is in it. */
export function SectionControls({ frame, actions, can, send }: Shown): ReactNode {
  const [growing] = pick(actions, 'growing')
  if (!isSection(frame) || !can('resizeFrame') || growing === undefined || growing.off === true) return null
  return (
    <div className="ao-board-fields" role="group" aria-label={phrase('Section')}>
      <label>
        {phrase('Proportions')}
        <select
          className="ao-input"
          aria-label={phrase('Proportions of the section')}
          value={proportionsOf(frame) ?? ''}
          onChange={(event) => {
            const proportions = proportionNames.find((name) => name === event.currentTarget.value)
            if (proportions !== undefined)
              send([{ edit: 'resizeFrame', id: frame.id, proportions }], `Make it ${proportions}`)
          }}
        >
          <option value="" disabled>
            {phrase('Any')}
          </option>
          {proportionNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="ao-row">
        <span>{phrase('Grow with its contents')}</span>
        <input type="checkbox" checked={frame.grows === true} onChange={growing.run} />
      </label>
      {pick(actions, 'fitSection', 'dissolve').map(({ id, says, off, run }) => (
        <Press key={id} says={says} look="plain" off={off === true} onPress={run} />
      ))}
    </div>
  )
}
