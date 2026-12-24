import { atLeast, topFrames } from '@agent-whiteboard/engine'
import { type LiveBoard, Press, phrase, useRead } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { ExportDialog } from './export-dialog.tsx'
import { PrintDialog } from './print-dialog.tsx'

/** `chosen` is what is selected in the editor. The export offers them first. */
export function FilesMenu({
  board,
  chosen,
  startImport,
}: {
  readonly board: LiveBoard
  readonly chosen?: readonly string[]
  readonly startImport: () => void
}): ReactNode {
  const [shows, show] = useState<'export' | 'print'>()
  // The browser would print the page around the board, and only what is in sight.
  const [hears] = useState(() => (place: HTMLElement | null) => {
    if (place === null) return undefined
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      event.preventDefault()
      if (document.querySelector('dialog[open]') === null) show('print')
    }
    addEventListener('keydown', press, { capture: true })
    return () => removeEventListener('keydown', press, { capture: true })
  })
  const picked = new Set(chosen)
  const { id, isEditor, frames, selected } = useRead(board, (view) => ({
    id: view.id,
    isEditor: atLeast(view.role, 'editor'),
    frames: shows !== undefined ? topFrames(view.reader) : [],
    // Somebody else may have deleted some of them since.
    selected: [...view.reader.frames.keys(), ...view.reader.edges.keys()].filter((id) => picked.has(id)),
  }))
  const close = () => show(undefined)
  return (
    <>
      {isEditor ? <Press icon="upload" says={phrase('Import')} onPress={startImport} /> : null}
      <Press icon="download" says={phrase('Export')} onPress={() => show('export')} />
      <span ref={hears} className="aw-print-button">
        <Press icon="print" says={phrase('Print')} onPress={() => show('print')} />
      </span>
      {shows === 'export' ? <ExportDialog board={id} frames={frames} chosen={selected} close={close} /> : null}
      {shows === 'print' ? <PrintDialog board={id} frames={frames} chosen={selected} close={close} /> : null}
    </>
  )
}
