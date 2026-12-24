import type { BoardReader, FileView, Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { type Action, pick } from './actions.ts'
import type { Chosen } from './chosen.ts'
import { FindBar } from './find-bar.tsx'
import type { Controls } from './frame-properties.tsx'
import { Gallery, type Inserting, StartCard } from './gallery.tsx'
import { findKeys, isPressed } from './keys.ts'
import { Minimap } from './minimap.tsx'
import type { Size } from './sight.ts'

/** What is open over the canvas. */
export type Over = 'find' | 'templates' | undefined
interface Input extends Inserting, Controls {
  readonly open: Over
  readonly setOpen: (open: Over) => void
  readonly actions: readonly Action[]
  readonly chosen: Chosen
  readonly map: boolean
  readonly view: FileView<BoardReader>
  /** The folded branches that are open for this person. */
  readonly opened: ReadonlySet<string>
  readonly unfold: (open: ReadonlySet<string>) => void
  readonly viewport: Viewport
  readonly size: Size
  readonly select: (id: string | undefined) => void
  readonly goTo: (center: { readonly x: number; readonly y: number }) => void
}
/** The board hears its own keys. Finding also works while nothing on the page has the focus. */
const listen = (find: () => void) => (place: HTMLElement | null) => {
  if (place === null) return undefined
  const page = place.ownerDocument
  const press = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.target !== page.body || !isPressed(findKeys, event)) return
    event.preventDefault()
    find()
  }
  page.addEventListener('keydown', press)
  return () => page.removeEventListener('keydown', press)
}

/** What lies over the canvas and stays in place when the board moves: finding, the map and a first step. */
export function OverCanvas(props: Input): ReactNode {
  const { frames, edges, view, viewport, size, can, send, look, select, goTo, open, setOpen, chosen, map } = props
  const [ref] = useState(() => listen(() => setOpen('find')))
  const close = () => setOpen(undefined)
  const [turnMap] = pick(props.actions, 'map')
  return (
    <div ref={ref} className="ao-over">
      <div className="ao-over-canvas" style={{ width: size.width, height: size.height }}>
        {open === 'find' ? (
          <FindBar {...{ view, viewport, can, send, look, select, close }} open={props.opened} unfold={props.unfold} />
        ) : null}
        {frames.length > 0 || edges.length > 0 ? (
          map ? (
            <Minimap
              frames={frames}
              edges={edges}
              ground={view.reader.background?.colour}
              viewport={viewport}
              center={goTo}
              hide={() => turnMap?.run()}
            />
          ) : null
        ) : can('insertFrames') ? (
          <StartCard {...props} more={() => setOpen('templates')} />
        ) : null}
      </div>
      {open === 'templates' && can('insertFrames') ? <Gallery {...props} chosen={[...chosen]} close={close} /> : null}
    </div>
  )
}
