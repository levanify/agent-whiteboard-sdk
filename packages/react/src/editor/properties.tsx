import { atLeast, type BoardReader, type Connector, type FileHost, type FileView } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { Press } from '../controls/press.tsx'
import { CommentsPanel, type Pin } from './comments.tsx'
import { ConnectorControls } from './connectors.tsx'
import { type Controls, FrameProperties, type WorldFrame } from './frame-properties.tsx'
import { LaneControls } from './lane-controls.tsx'
import { LayerControls } from './layer-controls.tsx'
import { LayoutControls } from './layout-controls.tsx'
import { SelectedMedia } from './media-controls.tsx'
import { ScheduleEditor } from './schedule-editor.tsx'
import { TableEditor } from './table-editor.tsx'

export type Tab = 'properties' | 'comments'
const fills = ['#ffffff', '#ffe27a', '#ffc9b0', '#f9c5d8', '#d9ccf5', '#c4dcfb', '#bfe8d4', '#e4e7ec']
interface Input extends Controls {
  readonly host: FileHost<BoardReader>
  readonly view: FileView<BoardReader>
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly comments: readonly Pin['comment'][]
  readonly blocked: ReadonlySet<string>
  readonly active: WorldFrame | undefined
  readonly chosen: string | undefined
  readonly tab: Tab
  readonly show: (tab: Tab) => void
  readonly select: (id: string | undefined, recenter?: boolean) => void
  readonly remove: () => void
  readonly issue: (message: string | undefined) => void
}
export function Properties(props: Input): ReactNode {
  const { host, view, active, tab, comments, frames } = props
  const open = comments.filter((comment) => comment.open).length
  return (
    <aside className="ao-panel" aria-label="Properties and comments">
      <div className="ao-panel-head">
        <span className="ao-sides">
          <Press says="Properties" on={tab === 'properties'} onPress={() => props.show('properties')} />
          <Press
            says={open === 0 ? 'Comments' : `Comments (${open})`}
            on={tab === 'comments'}
            onPress={() => props.show('comments')}
          />
        </span>
      </div>
      {tab === 'comments' ? (
        <CommentsPanel
          host={host}
          view={view}
          comments={comments}
          frames={frames}
          chosen={active}
          select={(id) => props.select(id, true)}
          issue={props.issue}
        />
      ) : (
        <Chosen {...props} />
      )}
    </aside>
  )
}
function Chosen(props: Input): ReactNode {
  const { view, frames, edges, blocked, active, chosen, can, send, select, remove } = props
  const { revision } = view
  if (active === undefined)
    return (
      <>
        <label className="ao-panel-part ao-field">
          Go to
          <select className="ao-input" value="" onChange={(event) => select(event.currentTarget.value, true)}>
            <option value="">{frames.length === 0 ? 'The board is empty' : 'Choose a frame'}</option>
            {frames.map((frame) => (
              <option key={frame.id} value={frame.id}>
                {frame.label === '' ? frame.id : frame.label.slice(0, 80)}
              </option>
            ))}
          </select>
        </label>
        <ConnectorControls
          frames={frames}
          edges={edges}
          blocked={blocked}
          can={can}
          send={send}
          revision={revision}
          chosen={chosen}
          choose={select}
        />
        {atLeast(view.role, 'editor') ? (
          <p className="ao-panel-part ao-quiet">
            Double-click the board to add a note, or a frame to write on it. Drag a dot beside a frame to connect it.
            Hold Ctrl or ⌘ while scrolling to zoom.
          </p>
        ) : null}
      </>
    )
  const styling = { frames, blocked, actor: view.me?.id, revision, can, send }
  const free = !active.locked && !blocked.has(active.id)
  const { style, matrix, calendar } = active
  return (
    <>
      <FrameProperties
        key={JSON.stringify([active.id, active.label, active.x, active.y, active.locked, blocked.has(active.id)])}
        frame={active}
        frames={frames}
        blocked={blocked}
        actor={view.me?.id}
        can={can}
        send={send}
      />
      {free && can('styleFrame') && active.artwork === undefined ? (
        <div className="ao-panel-part">
          <div className="ao-sides" role="group" aria-label="Fill">
            {fills.map((fill) => (
              <button
                key={fill}
                type="button"
                className="ao-colour"
                aria-label={`Fill ${fill}`}
                aria-pressed={style?.fill === fill}
                style={{ background: fill }}
                onClick={() => {
                  const now = style ?? {
                    preset: 'rect' as const,
                    colour: '#192738',
                    size: 14,
                    bold: false,
                    italic: false,
                  }
                  send([{ edit: 'styleFrame', id: active.id, ...now, fill }], 'Change fill', revision)
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
      {free && matrix !== undefined && can('setBoardCell') ? (
        <TableEditor frame={active} table={matrix} revision={revision} can={can} send={send} />
      ) : null}
      {free && calendar !== undefined && can('setCalendar') ? (
        <ScheduleEditor frame={active} plan={calendar} revision={revision} can={can} send={send} />
      ) : null}
      {free && active.artwork !== undefined ? (
        <SelectedMedia key={`${active.id}/${revision}`} item={active} revision={revision} send={send} can={can} />
      ) : null}
      {free && can('styleFrame') ? <LayoutControls key={`l${active.id}`} frame={active} {...styling} /> : null}
      {free && can('stackFrame') ? (
        <LayerControls key={`s${active.id}`} frame={active} frames={frames} can={can} send={send} revision={revision} />
      ) : null}
      {free && can('resizeLane') ? (
        <LaneControls key={`n${active.id}`} frame={active} frames={frames} revision={revision} send={send} />
      ) : null}
      {free && can('deleteFrame') ? (
        <div className="ao-panel-part">
          <Press icon="bin" says="Delete" look="plain" onPress={remove} />
        </div>
      ) : null}
    </>
  )
}
