import type { BoardReader, FileHost, FileView } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { BarGap, IconPress, Press } from '../controls/press.tsx'
import { DiagramControls } from './diagrams.tsx'
import type { Controls } from './frame-properties.tsx'
import { AddMedia, type Brush } from './media-controls.tsx'
import type { Kind } from './steps.ts'

const kinds = [
  ['box', 'textBox', 'Box'],
  ['note', 'quote', 'Note'],
  ['diamond', 'shape', 'Decision'],
  ['table', 'table', 'Table'],
  ['schedule', 'freeze', 'Schedule'],
  ['mindMap', 'group', 'Mind map'],
] as const
interface Input extends Controls {
  readonly host: FileHost<BoardReader>
  readonly view: FileView<BoardReader>
  readonly center: { readonly x: number; readonly y: number }
  readonly zoom: number
  readonly brush: Brush | undefined
  readonly presenting: boolean
  readonly panel: boolean
  readonly add: (kind: Kind) => void
  readonly ink: (brush: Brush | undefined) => void
  readonly issue: (message: string | undefined) => void
  readonly scale: (factor: number) => void
  readonly resetZoom: () => void
  readonly fit: () => void
  readonly present: () => void
  readonly togglePanel: () => void
}
export function Toolbar(props: Input): ReactNode {
  const { host, view, can, send, center, zoom, brush, presenting } = props
  return (
    <div className="ao-board-tools" role="toolbar" aria-label="Board tools">
      {can('addFrame')
        ? kinds.map(([kind, icon, says]) => (
            <Press key={kind} icon={icon} says={says} onPress={() => props.add(kind)} />
          ))
        : null}
      <DiagramControls can={can} send={send} center={center} revision={view.revision} />
      <AddMedia
        host={host}
        revision={view.revision}
        center={center}
        issue={props.issue}
        brush={brush}
        ink={props.ink}
        can={can}
        send={send}
      />
      {can('addFrame') ? (
        <>
          <BarGap />
          <IconPress icon="undo" says="Undo" off={!view.canUndo} onPress={() => void host.undo()} />
          <IconPress icon="redo" says="Redo" off={!view.canRedo} onPress={() => void host.redo()} />
        </>
      ) : null}
      <span className="ao-spread" />
      <IconPress says="Zoom out" icon="minus" onPress={() => props.scale(0.8)} />
      <Press says={`${Math.round(zoom * 100)}%`} onPress={props.resetZoom} />
      <IconPress says="Zoom in" icon="plus" onPress={() => props.scale(1.25)} />
      <Press says="Fit" onPress={props.fit} />
      <BarGap />
      <IconPress
        says={presenting ? 'Stop presenting' : 'Present'}
        icon="play"
        on={presenting}
        onPress={props.present}
      />
      {presenting ? null : (
        <IconPress says="Properties and comments" icon="settings" on={props.panel} onPress={props.togglePanel} />
      )}
    </div>
  )
}
