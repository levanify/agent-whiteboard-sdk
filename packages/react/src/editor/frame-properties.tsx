import type { BoardEdit, Frame, Member, Region } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { LongSelect } from '../controls/long-select.tsx'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Box } from './chosen.ts'
import { insideOf, nameOf } from './tree.ts'

export type WorldFrame = Pick<
  Frame,
  | 'id'
  | 'parent'
  | 'label'
  | 'locked'
  | 'width'
  | 'height'
  | 'style'
  | 'hidden'
  | 'grows'
  | 'mapStyle'
  | 'group'
  | 'artwork'
  | 'noteOwner'
  | 'branches'
  | 'entity'
  | 'matrix'
  | 'calendar'
  | 'chart'
  | 'card'
  | 'kanban'
  | 'lane'
  | 'slide'
  | 'speakerNotes'
  | 'staged'
  | 'link'
  | 'tags'
  | 'reactions'
  | 'runs'
  | 'formula'
  | 'alt'
  | 'data'
> & {
  /** It cuts off what is in it at its sides. */
  readonly clip?: boolean
  /** What can be seen of it, or null if its parent hides it. */
  readonly paint?: Region | null
  readonly mapClip?: Region | undefined
  /** The table that a chart follows. */
  readonly source?: NonNullable<Frame['matrix']>
  readonly x: number
  readonly y: number
}
export type Command = BoardEdit
export interface Controls {
  readonly can: (edit: Command['edit']) => boolean
  readonly send: (edits: readonly Command[], message: string, since?: number) => boolean
}

interface Input extends Controls {
  readonly actor: string | undefined
  readonly members?: readonly Member[] | undefined
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
}

/** The board knows only the ID, as names change. Whoever left the board has none here any more. */
const ownerOf = (id: string, me: string | undefined, members: readonly Member[] = []): string =>
  id === me ? phrase('You') : (members.find((one) => one.id === id)?.name ?? phrase('Somebody who is no longer here'))

export function FrameProperties({ frame, frames, blocked, send, can, actor, members }: Input): ReactNode {
  const { id, parent, locked } = frame
  const [label, setLabel] = useState(String(frame.label))
  const inside = insideOf(frames)
  const fixed = blocked.has(id) || locked,
    rename = !fixed && can('renameFrame')
  return (
    <form
      className="ao-board-fields"
      aria-label={phrase('Frame properties')}
      onSubmit={(event) => {
        event.preventDefault()
        if (label !== frame.label) send([{ edit: 'renameFrame', id, label }], 'Write on a frame')
      }}
    >
      <label>
        {phrase('Label')}
        <textarea
          rows={frame.style?.preset === 'note' ? 3 : 1}
          className="ao-input"
          aria-label={phrase('Frame label')}
          maxLength={32767}
          value={label}
          disabled={!rename}
          onChange={(event) => setLabel(event.currentTarget.value)}
        />
      </label>
      {frame.noteOwner === undefined ? null : (
        <output aria-label={phrase('Note owner')}>
          {phrase('Note owner · {noteOwner}', { noteOwner: ownerOf(frame.noteOwner, actor, members) })}
        </output>
      )}
      {rename ? (
        <button className="ao-press" data-look="main" type="submit" disabled={label === frame.label}>
          {phrase('Apply label')}
        </button>
      ) : null}
      <label>
        {phrase('Parent')}
        <LongSelect
          label={phrase('Parent frame')}
          disabled={fixed || !can('reparentFrame')}
          value={parent ?? ''}
          choices={frames.filter((item) => item.id !== id)}
          none={phrase('Canvas')}
          says={(item) => nameOf(item, inside)}
          off={(item) => item.locked || blocked.has(item.id)}
          change={(target) =>
            send([{ edit: 'reparentFrame', id, parent: target === '' ? null : target }], 'Change parent frame')
          }
        />
      </label>
      {blocked.has(id) ? (
        <span>{phrase('Parent locked')}</span>
      ) : can('lockFrame') ? (
        <Press
          says={locked ? phrase('Unlock frame') : phrase('Lock frame')}
          look="plain"
          onPress={() => {
            send([{ edit: 'lockFrame', id, locked: !locked }], locked ? 'Unlock frame' : 'Lock frame')
          }}
        />
      ) : locked ? (
        <span>{phrase('Locked')}</span>
      ) : null}
    </form>
  )
}

/** A frame in a list, by its label. */
export function middle(frame: Box | undefined) {
  return frame === undefined ? { x: 0, y: 0 } : { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
}
