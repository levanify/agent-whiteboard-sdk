import { atLeast, type BoardReader, type Connector, type FileHost, type FileView } from '@agent-whiteboard/engine'
import { type ReactNode, useId } from 'react'
import type { Herald } from '../controls/herald.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { Tabs } from '../controls/tabs.tsx'
import { phrase } from '../language/phrase.ts'
import type { Action } from './actions.ts'
import { BackgroundControls } from './background-controls.tsx'
import { CardEditor } from './cards.tsx'
import { ChartEditor } from './chart-editor.tsx'
import { isTurnable, type Picked, type Chosen as Selected } from './chosen.ts'
import { CommentsPanel, type Pin } from './comments.tsx'
import { ConnectorControls } from './connector-controls.tsx'
import { Describing } from './describing.tsx'
import { type Controls, FrameProperties, type WorldFrame } from './frame-properties.tsx'
import { LaneControls } from './lane-controls.tsx'
import { LayerControls } from './layer-controls.tsx'
import { LayoutControls } from './layout-controls.tsx'
import { MapLook } from './map-look.tsx'
import { SelectedMedia } from './media-controls.tsx'
import { type Reacting, Reactions } from './on-frame.tsx'
import { Outline } from './outline.tsx'
import type { CropControls } from './picture-crop.tsx'
import { PlaceControls } from './place-controls.tsx'
import { ScheduleEditor } from './schedule-editor.tsx'
import { SectionControls } from './sections.tsx'
import { Several } from './several.tsx'
import { TableEditor } from './table-editor.tsx'
import { TagControls, TagList } from './tags.tsx'
import type { Telling } from './telling.ts'
import { ThemeList } from './themes.tsx'

export type Tab = 'properties' | 'outline' | 'slides' | 'comments'
interface Input extends Controls {
  readonly host: FileHost<BoardReader>
  readonly view: FileView<BoardReader>
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly pins: readonly Pin[]
  readonly commenting: Pick<Parameters<typeof CommentsPanel>[0], 'place' | 'written' | 'nameOf' | 'visit'>
  readonly blocked: ReadonlySet<string>
  /** The one frame that is chosen, or the one connector. */
  readonly active: WorldFrame | undefined
  readonly chosen: string | undefined
  /** Everything that is chosen. */
  readonly all: Selected
  readonly toggle: (id: string) => void
  readonly count: number
  /** What can be styled of several: the frames and connectors among them that are not locked. */
  readonly styled: { readonly frames: readonly WorldFrame[]; readonly edges: readonly Connector[] }
  /** What of the choice can be moved and sized. */
  readonly movable: Picked
  readonly actions: readonly Action[]
  readonly tab: Tab
  readonly show: (tab: Tab) => void
  /** Where the panel covers the board, it has a button to close it. */
  readonly close: (() => void) | undefined
  readonly touches: boolean
  readonly select: (id: string | undefined, recenter?: boolean) => void
  readonly choose: (ids: readonly string[]) => void
  readonly reacting: Reacting
  readonly tell: Telling
  readonly remove: () => void
  readonly duplicate: () => void
  readonly issue: (message: string | undefined) => void
  readonly say: Herald['say']
  readonly crop: CropControls | undefined
  readonly startCrop: (id: string) => void
  readonly branch: string | undefined
  readonly pickBranch: (branch: string | undefined) => void
  readonly shut: (keys: readonly string[]) => void
}
export function Properties(props: Input): ReactNode {
  const { host, view, tab, pins } = props
  const open = pins.filter(({ comment }) => comment.open).length
  const panel = useId()
  return (
    <aside className="ao-panel" aria-label={phrase('Properties and comments')}>
      <div className="ao-panel-head">
        <Tabs
          says={phrase('What the panel shows')}
          panel={panel}
          on={tab === 'slides' ? 'outline' : tab}
          show={props.show}
          tabs={[
            ['properties', phrase('Properties')],
            ['outline', phrase('Outline')],
            ['comments', open === 0 ? phrase('Comments') : phrase('Comments ({open})', { open })],
          ]}
        />
        {props.close === undefined ? null : (
          <IconPress icon="close" says={phrase('Close the panel')} onPress={props.close} />
        )}
      </div>
      <div id={panel} role="tabpanel" aria-labelledby={`${panel}-${tab === 'slides' ? 'outline' : tab}`}>
        {tab === 'comments' ? (
          <CommentsPanel
            host={host}
            view={view}
            pins={pins}
            {...props.commenting}
            issue={props.issue}
            say={props.say}
          />
        ) : tab === 'outline' || tab === 'slides' ? (
          <Outline {...props} />
        ) : (
          <Chosen {...props} />
        )}
      </div>
    </aside>
  )
}
function Chosen(props: Input): ReactNode {
  const { view, frames, edges, blocked, active, chosen, can, send, select, remove } = props
  const { revision } = view
  if (props.count > 1)
    return (
      <>
        <Several
          count={props.count}
          {...props.styled}
          movable={props.movable}
          all={frames}
          actor={view.me?.id}
          revision={revision}
          actions={props.actions}
          can={can}
          send={send}
        />
        <TagControls targets={props.styled.frames} frames={frames} can={can} send={send} />
      </>
    )
  if (active === undefined)
    return (
      <>
        {props.count > 0 ? null : (
          <>
            <ThemeList theme={view.reader.theme} revision={revision} can={can} send={send} />
            <BackgroundControls background={view.reader.background} revision={revision} can={can} send={send} />
            <TagList frames={frames} choose={props.choose} />
          </>
        )}
        <ConnectorControls
          frames={frames}
          edges={edges}
          blocked={blocked}
          can={can}
          send={send}
          revision={revision}
          chosen={chosen}
          choose={select}
          remove={remove}
          tell={props.tell}
        />
        {atLeast(view.role, 'editor') ? (
          <p className="ao-panel-part ao-quiet">
            {props.touches
              ? phrase(
                  'Tap the board twice to add a note, or a frame to write on it. Tap a frame to choose it, and then drag it. Drag a dot beside it to connect it. Hold a finger on anything for its menu. Two fingers zoom, and a pen draws at once.',
                )
              : phrase(
                  'Double-click the board to add a note, or a frame to write on it. Drag a dot beside a frame to connect it. Double-click a line to write on it, or drag it to bend it. Hold Ctrl or ⌘ while scrolling to zoom, and Space to move the board. Press ? for all shortcuts, and Shift+O for a list of all that is on the board.',
                )}
          </p>
        ) : props.count === 0 ? (
          <p className="ao-panel-part ao-quiet">
            {props.touches
              ? phrase('Tap a frame to read about it here.')
              : phrase('Click a frame to read about it here.')}
          </p>
        ) : null}
      </>
    )
  const styling = { frames, actor: view.me?.id, revision, can, send }
  const free = !active.locked && !blocked.has(active.id)
  const { matrix, calendar } = active
  const numbers = active.chart === undefined ? matrix : active.source
  return (
    <>
      <FrameProperties
        key={JSON.stringify([active.id, active.label])}
        frame={active}
        frames={frames}
        blocked={blocked}
        actor={view.me?.id}
        members={view.members}
        can={can}
        send={send}
      />
      {free ? (
        <PlaceControls
          picked={props.movable}
          turns={isTurnable(frames, active) ? [active] : []}
          actions={props.actions}
          frames={frames}
          revision={revision}
          can={can}
          send={send}
        />
      ) : null}
      {free ? <SectionControls frame={active} actions={props.actions} can={can} send={send} /> : null}
      {free ? (
        <MapLook frame={active} branch={props.branch} pick={props.pickBranch} shut={props.shut} can={can} send={send} />
      ) : null}
      <Reactions frame={active} {...props.reacting} />
      {free ? <TagControls key={`t${active.id}`} targets={[active]} frames={frames} can={can} send={send} /> : null}
      {free && matrix !== undefined && can('setBoardCell') ? (
        <TableEditor frame={active} table={matrix} can={can} send={send} issue={props.issue} />
      ) : null}
      {free && numbers !== undefined && can('setChart') ? (
        <ChartEditor frame={active} table={numbers} can={can} send={send} />
      ) : null}
      {free ? <CardEditor frame={active} reader={view.reader} can={can} send={send} /> : null}
      {free && calendar !== undefined && can('setCalendar') ? (
        <ScheduleEditor frame={active} plan={calendar} can={can} send={send} />
      ) : null}
      {active.artwork?.kind === 'picture' ? null : (
        <Describing key={`a${active.id}/${active.alt}`} frame={active} can={free ? can : () => false} send={send} />
      )}
      {free && active.artwork !== undefined ? (
        <SelectedMedia
          key={`${active.id}/${revision}`}
          host={props.host}
          item={active}
          revision={revision}
          send={send}
          can={can}
          issue={props.issue}
          crop={props.crop}
          startCrop={props.startCrop}
        />
      ) : null}
      {free && can('styleFrame') ? <LayoutControls key={`l${active.id}`} frame={active} {...styling} /> : null}
      {free && can('stackFrame') ? (
        <LayerControls key={`s${active.id}`} frame={active} frames={frames} can={can} send={send} revision={revision} />
      ) : null}
      {free && can('resizeLane') ? (
        <LaneControls key={`n${active.id}`} frame={active} frames={frames} revision={revision} send={send} />
      ) : null}
      {free && can('deleteFrame') ? (
        <div className="ao-panel-part ao-sides">
          <Press icon="duplicate" says={phrase('Duplicate')} look="plain" onPress={props.duplicate} />
          <Press icon="bin" says={phrase('Delete')} look="plain" onPress={remove} />
        </div>
      ) : null}
    </>
  )
}
