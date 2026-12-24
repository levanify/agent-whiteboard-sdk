import type { EditCommand, Frame, Region, addBranch, addFrame, arrangeFrames, connectFrames, drawStroke, hideFrame, importDiagram, importFlow, insertDiagram, insertPicture, lockFrame, moveBranch, moveFrame, reconnectFrames, renameFrame, reparentFrame, resizeLane, resizePicture, setCalendar, setInkPoint, stackFrame, styleFrame } from '@agent-whiteboard/engine'
import { useState, type ReactNode } from 'react'
import { Press } from '../controls/press.tsx'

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
  | 'artwork'
  | 'noteOwner'
  | 'branches'
  | 'entity'
  | 'matrix'
  | 'calendar'
> & {
  readonly mapClip?: Region | undefined
  readonly x: number
  readonly y: number
}
export type Command = EditCommand<
  | typeof importFlow
  | typeof importDiagram
  | typeof insertDiagram
  | typeof setCalendar
  | typeof addBranch
  | typeof moveBranch
  | typeof connectFrames
  | typeof reconnectFrames
  | typeof drawStroke
  | typeof setInkPoint
  | typeof insertPicture
  | typeof resizePicture
  | typeof addFrame
  | typeof lockFrame
  | typeof moveFrame
  | typeof renameFrame
  | typeof reparentFrame
  | typeof resizeLane
  | typeof arrangeFrames
  | typeof styleFrame
  | typeof stackFrame
  | typeof hideFrame
>
export interface Controls {
  readonly can: (edit: Command['edit']) => boolean
  readonly send: (edits: readonly Command[], message: string, since?: number) => boolean
}

interface Input extends Controls {
  readonly actor: string | undefined
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
}

export function FrameProperties({ frame, frames, blocked, send, can, actor }: Input): ReactNode {
  const { id, parent, locked } = frame
  const [label, setLabel] = useState(String(frame.label)),
    [x, setX] = useState(String(frame.x)),
    [y, setY] = useState(String(frame.y))
  const fixed = blocked.has(id) || locked,
    move = !fixed && can('moveFrame'),
    rename = !fixed && can('renameFrame')
  const edits: Command[] = []
  if (rename && label !== frame.label) edits.push({ edit: 'renameFrame', id, label })
  if (move && (Number(x) !== frame.x || Number(y) !== frame.y))
    edits.push({ edit: 'moveFrame', id, x: Number(x), y: Number(y) })
  return (
    <form
      className="ao-board-fields"
      aria-label="Frame properties"
      onSubmit={(event) => {
        event.preventDefault()
        if (edits.length > 0) send(edits, 'Update frame')
      }}
    >
      <label>
        Label
        <textarea
          rows={frame.style?.preset === 'note' ? 3 : 1}
          className="ao-input"
          aria-label="Frame label"
          maxLength={32767}
          value={label}
          disabled={!rename}
          onChange={(event) => setLabel(event.currentTarget.value)}
        />
      </label>
      {frame.noteOwner === undefined ? null : (
        <output aria-label="Note owner">Note owner · {frame.noteOwner === actor ? 'You' : frame.noteOwner}</output>
      )}
      <label>
        X
        <input
          className="ao-input"
          type="number"
          required
          step="any"
          aria-label="Frame X"
          value={x}
          disabled={!move}
          onChange={(event) => setX(event.currentTarget.value)}
        />
      </label>
      <label>
        Y
        <input
          className="ao-input"
          type="number"
          required
          step="any"
          aria-label="Frame Y"
          value={y}
          disabled={!move}
          onChange={(event) => setY(event.currentTarget.value)}
        />
      </label>
      {move || rename ? (
        <button className="ao-press" data-look="main" type="submit" disabled={edits.length === 0}>
          Apply frame
        </button>
      ) : null}
      <label>
        Parent
        <select
          className="ao-input"
          aria-label="Parent frame"
          disabled={fixed || !can('reparentFrame')}
          value={parent ?? ''}
          onChange={(event) => {
            const target = event.currentTarget.value
            send([{ edit: 'reparentFrame', id, parent: target === '' ? null : target }], 'Change parent frame')
          }}
        >
          <option value="">Canvas</option>
          {frames
            .filter((item) => item.id !== id)
            .map((item) => (
              <option key={item.id} value={item.id} disabled={item.locked || blocked.has(item.id)}>
                {item.label === '' ? item.id : item.label}
              </option>
            ))}
        </select>
      </label>
      {blocked.has(id) ? (
        <span>Parent locked</span>
      ) : can('lockFrame') ? (
        <Press
          says={locked ? 'Unlock frame' : 'Lock frame'}
          look="plain"
          onPress={() => {
            send([{ edit: 'lockFrame', id, locked: !locked }], locked ? 'Unlock frame' : 'Lock frame')
          }}
        />
      ) : locked ? (
        <span>Locked</span>
      ) : null}
    </form>
  )
}

export function newFrame(center: { readonly x: number; readonly y: number }, count: number): Command {
  const width = 240,
    height = 140
  return {
    edit: 'addFrame',
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    label: 'Frame ' + String(count + 1),
    clip: true,
  }
}

export function middle(frame: WorldFrame | undefined) {
  return frame === undefined ? { x: 0, y: 0 } : { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
}
