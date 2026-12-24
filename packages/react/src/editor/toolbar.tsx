import type { Preset } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../controls/icon.tsx'
import { BarGap, IconPress, Press } from '../controls/press.tsx'
import { walkBar } from '../controls/walk-bar.ts'
import { phrase } from '../language/phrase.ts'
import { type Action, type ActionId, pick } from './actions.ts'
import type { Aim } from './aiming.ts'
import type { OwnButton } from './board-handle.ts'
import type { Box } from './chosen.ts'
import { AddDiagram } from './diagrams.tsx'
import { DrawingBar } from './drawing-bar.tsx'
import { AddFormula } from './formula.tsx'
import type { Command, Controls } from './frame-properties.tsx'
import { InsertMenu } from './insert-menu.tsx'
import { shownKeys, spokenKeys } from './keys.ts'
import { AddLink } from './links.tsx'
import { AddPictures } from './media-controls.tsx'
import { AddNotes } from './notes-form.tsx'
import type { Brush } from './pens.ts'
import type { Room } from './room.ts'
import { ShapeList, ShapePicker } from './shape-picker.tsx'
import { type Form, isPreset, type Kind } from './steps.ts'
import type { Tool } from './tools.ts'

interface Input extends Controls {
  readonly frames: readonly Box[]
  readonly look: (box: Box) => void
  readonly center: { readonly x: number; readonly y: number }
  readonly revision: number
  readonly zoom: number
  /** While drawing or erasing. */
  readonly brush: Brush | undefined
  readonly ink: (brush: Brush | undefined) => void
  readonly presenting: boolean
  /** Sends changes, and chooses what they add. */
  readonly insert: (edits: readonly Command[], says: string) => boolean
  readonly room: Room
  readonly panel: boolean
  readonly tool: Tool
  /** Takes something to put on the board, or puts it away again. */
  readonly arm: (kind: Kind) => void
  readonly addFiles: (files: readonly File[]) => Promise<void>
  readonly scale: (factor: number) => void
  readonly resetZoom: () => void
  readonly fit: () => void
  readonly togglePanel: () => void
  readonly actions: readonly Action[]
  /** Those of the page around the editor. */
  readonly buttons?: readonly OwnButton[]
  /** The form that is open to add something. */
  readonly form: Form | undefined
  /** Lets a person point to where something goes. */
  readonly aim: Aim
  readonly setForm: (form: Form | undefined) => void
}
/** What has no place of its own in a short toolbar. */
const rest: Readonly<Record<Exclude<Room, 'wide'>, readonly ActionId[]>> = {
  phone: ['select', 'lasso', 'hand', 'erase', 'find', 'present', 'outline', 'zoomIn', 'zoomOut'],
  tablet: ['hand', 'zoomIn', 'zoomOut'],
}
const always: readonly ActionId[] = [
  'fit',
  'fullScreen',
  'zoomReset',
  'selectAll',
  'paste',
  'grid',
  'map',
  'palette',
  'shortcuts',
]
export function Toolbar(props: Input): ReactNode {
  const { can, zoom, brush, presenting, room, tool, arm, form, setForm } = props
  const icons = (...ids: readonly ActionId[]) =>
    presenting ? null : <ActionIcons actions={pick(props.actions, ...ids)} />
  const close = () => setForm(undefined)
  /** Whether the page lets people do this here. */
  const has = (id: ActionId) => props.actions.some((action) => action.id === id)
  const make = (icon: IconName, says: string, kind: Kind, id: ActionId) =>
    has(id) ? <Press icon={icon} says={says} on={tool === kind} onPress={() => arm(kind)} /> : null
  const open = (icon: IconName, says: string, form: Form, id: ActionId) =>
    has(id) ? <Press icon={icon} says={says} onPress={() => setForm(form)} /> : null
  // The other two have buttons of their own.
  const shape = isPreset(tool) && tool !== 'note' && tool !== 'text' ? tool : undefined
  const plain: Partial<Record<Preset, ActionId>> = {
    ...{ rect: 'box', note: 'note', text: 'text', ellipse: 'ellipse', diamond: 'diamond', section: 'section' },
  }
  const hasShape = (preset: Preset) => has(plain[preset] ?? `add ${preset}`)
  const inserts = (
    <>
      {make('table', phrase('Table'), 'table', 'table')}
      {make('chart', phrase('Chart'), 'chart', 'newChart')}
      {make('check', phrase('Card'), 'taskCard', 'taskCard')}
      {make('sheet', phrase('Kanban'), 'kanban', 'kanban')}
      {make('freeze', phrase('Swimlanes'), 'swimlanes', 'swimlanes')}
      {make('sheet', phrase('Swimlanes down'), 'swimlanesDown', 'swimlanesDown')}
      {make('freeze', phrase('Schedule'), 'schedule', 'schedule')}
      {make('group', phrase('Mind map'), 'mindMap', 'mindMap')}
      {open('shape', phrase('Diagram'), 'diagram', 'diagram')}
      {make('source', phrase('Code'), 'code', 'add code')}
      {open('sum', phrase('Formula'), 'formula', 'formula')}
      {open('bullets', phrase('Notes from a list'), 'notes', 'noteList')}
      {open('link', phrase('Link'), 'link', 'webLink')}
      {has('picture') ? <AddPictures add={props.addFiles} /> : null}
      {pick(props.actions, 'templates').map(({ id, icon, says, run }) => (
        <Press key={id} {...(icon && { icon })} says={says} onPress={run} />
      ))}
    </>
  )
  const own = presenting
    ? null
    : props.buttons?.map(({ id, icon, says, on, off, run }) => (
        <Press
          key={id}
          {...(icon && { icon })}
          {...(on !== undefined && { on })}
          says={says}
          off={off === true}
          onPress={run}
        />
      ))
  const panel =
    presenting || !has('panel') ? null : (
      <IconPress
        says={phrase('Properties and comments')}
        icon="settings"
        on={props.panel}
        onPress={props.togglePanel}
      />
    )
  const short = (at: Exclude<Room, 'wide'>) => (
    <>
      {at === 'tablet' ? icons('select', 'lasso') : null}
      {can('addFrame') ? (
        <>
          {icons('note', 'text')}
          {at === 'tablet' ? icons('box', 'line', 'arrow') : null}
          {icons('draw')}
          <InsertMenu icon="plus" says={phrase('Insert')} isShort>
            {pick(props.actions, ...(at === 'phone' ? (['line', 'arrow'] as const) : [])).map(
              ({ id, icon, says, run }) => (
                <Press key={id} {...(icon && { icon })} says={says} onPress={run} />
              ),
            )}
            {inserts}
            <ShapeList onPick={arm} current={shape} has={hasShape} />
          </InsertMenu>
          {icons('undo', 'redo')}
        </>
      ) : at === 'phone' ? (
        icons('find')
      ) : null}
      {own}
      <span className="ao-spread" />
      {at === 'tablet' ? icons('find', 'present') : null}
      {panel}
      <InsertMenu icon="more" says={phrase('More')} isShort>
        {pick(props.actions, ...rest[at].filter((id) => id !== 'find' || can('addFrame')), ...always).map((action) => (
          <Press
            key={action.id}
            says={action.says}
            {...(action.on === undefined ? {} : { on: action.on })}
            off={action.off === true}
            onPress={action.run}
          />
        ))}
      </InsertMenu>
    </>
  )
  const long = (
    <>
      {icons('select', 'lasso', 'hand')}
      {can('addFrame') ? (
        <>
          <BarGap />
          {icons('note', 'text', 'box')}
          <ShapePicker onPick={arm} current={shape} has={hasShape} />
          <BarGap />
          {icons('line', 'arrow')}
          <BarGap />
          {icons('draw', 'erase')}
          <BarGap />
          <InsertMenu icon="plus" says={phrase('Insert')}>
            {inserts}
          </InsertMenu>
          <BarGap />
          {icons('undo', 'redo')}
        </>
      ) : null}
      {own}
      <span className="ao-spread" />
      <IconPress says={phrase('Zoom out')} icon="minus" onPress={() => props.scale(0.8)} />
      <button
        type="button"
        className="ao-press"
        data-look="quiet"
        aria-label={phrase('Zoom to 100%. Now {round}%', { round: Math.round(zoom * 100) })}
        onClick={props.resetZoom}
      >
        {Math.round(zoom * 100)}%
      </button>
      <IconPress says={phrase('Zoom in')} icon="plus" onPress={() => props.scale(1.25)} />
      <Press says={phrase('Fit')} onPress={props.fit} />
      {icons('find', 'grid', 'fullScreen', 'shortcuts')}
      <BarGap />
      {icons('present')}
      {panel}
    </>
  )
  return (
    <div className="ao-board-tools" role="toolbar" aria-label={phrase('Board tools')} onKeyDown={walkBar}>
      {room === 'wide' ? long : short(room)}
      {!can('addFrame') ? null : form === 'diagram' ? (
        <AddDiagram {...props} send={props.insert} close={close} />
      ) : form === 'link' ? (
        <AddLink {...props} send={props.insert} close={close} />
      ) : form === 'notes' ? (
        <AddNotes {...props} send={props.insert} close={close} />
      ) : form === 'formula' ? (
        <AddFormula {...props} send={props.insert} close={close} />
      ) : null}
      {brush === undefined || (form !== undefined && form !== 'diagram') ? null : (
        <DrawingBar brush={brush} change={props.ink} isShort={room !== 'wide'} />
      )}
    </div>
  )
}
function ActionIcons({ actions }: { readonly actions: readonly Action[] }): ReactNode {
  return actions.map(({ id, icon, says, keys, on, off, run }) =>
    icon === undefined ? null : (
      <button
        key={id}
        type="button"
        className="ao-press"
        title={`${says} (${shownKeys(keys?.[0] ?? '')})`}
        aria-keyshortcuts={keys?.map(spokenKeys).join(' ')}
        aria-label={says}
        aria-pressed={on}
        disabled={off}
        onClick={run}
      >
        <Icon name={icon} />
      </button>
    ),
  )
}
