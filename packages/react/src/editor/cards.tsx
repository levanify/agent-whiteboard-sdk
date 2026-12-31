import { type BoardReader, type Frame, isRefusal, kanbanGrid, kanbanOf, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import { CellField } from './cell-field.tsx'
import { waysOf } from './chosen.ts'
import type { Drop } from './dropping.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { inkOn } from './on-canvas.ts'
import type { Telling } from './telling.ts'
import { oneMore } from './work-actions.ts'
import { movedTo } from './world.tsx'

interface Chosen extends Controls {
  readonly frame: WorldFrame
  readonly reader: BoardReader
}
export function CardEditor({ frame, reader, can, send }: Chosen): ReactNode {
  const { id, card } = frame
  if (card === undefined || !can('setCard')) return null
  const frames: ReadonlyMap<string, Frame> = reader.frames,
    parent = frames.get(frame.parent ?? ''),
    kanban = parent?.kanban === 'column' ? kanbanOf(reader, parent.id) : undefined
  const set = (part: Omit<Extract<Command, { edit: 'setCard' }>, 'edit' | 'id'>) =>
    send([{ edit: 'setCard', id, ...part }], 'Change card')
  return (
    <section className="ao-panel-part" aria-label={phrase('Card')}>
      <h3 className="ao-panel-title">{phrase('Card')}</h3>
      <label className="ao-field">
        {phrase('Description')}
        <textarea
          key={card.description ?? ''}
          className="ao-input"
          rows={3}
          maxLength={10_000}
          defaultValue={card.description ?? ''}
          onBlur={(event) => {
            const description = event.currentTarget.value
            if (description !== (card.description ?? '')) set({ description: description === '' ? null : description })
          }}
        />
      </label>
      {kanban === undefined || parent === undefined ? (
        <div className="ao-field">
          {phrase('Status')}
          <CellField
            key={card.status ?? ''}
            says={phrase('Status')}
            value={card.status ?? ''}
            save={(status) => set({ status: status.trim() === '' ? null : status })}
          />
        </div>
      ) : (
        <label className="ao-field">
          {phrase('Status')}
          <select
            className="ao-input"
            value={parent.id}
            onChange={(event) => send([{ edit: 'moveCard', id, column: event.currentTarget.value }], 'Move a card')}
          >
            {kanban.columns.map(({ frame: column }) => (
              <option key={column.id} value={column.id}>
                {column.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="ao-pair">
        <div className="ao-field">
          {phrase('Person')}
          <CellField
            key={card.person ?? ''}
            says={phrase('Person')}
            value={card.person ?? ''}
            save={(person) => set({ person: person.trim() === '' ? null : person })}
          />
        </div>
        <div className="ao-field">
          {phrase('Due')}
          <CellField
            key={card.due ?? ''}
            type="date"
            says={phrase('Due')}
            value={card.due ?? ''}
            save={(due) => set({ due: due === '' ? null : due })}
          />
        </div>
      </div>
    </section>
  )
}

interface OnBoard extends Controls {
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
  readonly viewport: Viewport
  readonly write: (id: string) => void
  readonly tell: Pick<Telling, 'called'>
}
/** A button in each kanban column for one more card, and one for one more column or swimlane. */
export function KanbanButtons({ frames, blocked, viewport, can, send, write, tell }: OnBoard): ReactNode {
  if (!can('addCard') || viewport.camera.zoom < 0.4) return null
  const { left, top, right, bottom } = viewport.region,
    pools = waysOf(frames)
  return frames.flatMap((frame) => {
    const { id, kanban, locked, x, y, width } = frame,
      isPool = pools.has(id)
    if ((kanban === undefined && !isPool) || locked || blocked.has(id)) return []
    // The title of swimlanes is above them.
    const start = isPool ? y - 26 : y + (kanbanGrid.heading - 22) / 2,
      more = isPool
        ? phrase('Add a lane to {name}', { name: tell.called(id) })
        : kanban === 'column'
          ? phrase('Add a card to {name}', { name: tell.called(id) })
          : phrase('Add a column to {name}', { name: tell.called(id) })
    if (x + width < left || x > right || start + 22 < top || start > bottom) return []
    const at = viewport.project({ space: 'world', x: x + width - 8, y: start })
    if (isRefusal(at)) return []
    return (
      <button
        key={id}
        type="button"
        className="ao-kanban-add"
        aria-label={more}
        style={{
          color: isPool ? 'var(--ink-2)' : inkOn(frame),
          transform: `${movedTo(at)} translateX(-100%) scale(${Math.min(1.5, viewport.camera.zoom)})`,
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onClick={() => {
          const made = oneMore(frame, frames)
          if (made?.id !== undefined && send(made.edits, made.says)) write(made.id)
        }}
      >
        {`+ ${more[0]?.toUpperCase()}${more.slice(1)}`}
      </button>
    )
  })
}

export function DropLine({ mark, viewport }: { readonly mark: Drop['mark']; readonly viewport: Viewport }): ReactNode {
  if (mark === undefined) return null
  const { x, y, width, height } = mark,
    { zoom } = viewport.camera,
    at = viewport.project({ space: 'world', x, y })
  if (isRefusal(at)) return null
  return <span className="ao-drop-line" style={{ left: at.x, top: at.y, width: width * zoom, height: height * zoom }} />
}
