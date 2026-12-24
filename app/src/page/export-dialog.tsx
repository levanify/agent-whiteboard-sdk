import type { Frame } from '@agent-whiteboard/engine'
import { Press, perLanguage, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { save, type Taken, takeFile, takePicture } from './files.ts'
import { LeftOut } from './left-out.tsx'
import { Dialog, useAction, Wrong } from './parts.tsx'

const formats = perLanguage(
  () =>
    ({
      png: phrase('PNG picture'),
      jpeg: phrase('JPEG picture'),
      svg: phrase('SVG picture'),
      pdf: 'PDF',
      pptx: 'PowerPoint',
      csv: phrase('Table as CSV'),
      texts: phrase('All texts as CSV'),
      board: phrase('Board file'),
    }) as const,
)
type Format = keyof typeof formats
const isFormat = (said: string): said is Format => said in formats
const formatOf = (said: string): Format => (isFormat(said) ? said : 'png')
const kindOf = ({ artwork, matrix }: Frame): string =>
  artwork?.kind === 'ink'
    ? phrase('Drawing')
    : artwork !== undefined
      ? phrase('Picture')
      : matrix !== undefined
        ? phrase('Table')
        : phrase('Frame')
/** Drawing programs take an SVG from its words, so those are always there. */
function copied(taken: Promise<Taken>, format: 'png' | 'svg'): ClipboardItem {
  const file = taken.then((one) => one.file)
  if (format === 'png') return new ClipboardItem({ 'image/png': file })
  const drawing = 'image/svg+xml',
    words = file.then(async (one) => new Blob([await one.text()], { type: 'text/plain' }))
  return new ClipboardItem({ 'text/plain': words, ...(ClipboardItem.supports?.(drawing) ? { [drawing]: file } : {}) })
}
const nameOf = (frame: Frame, place: number): string =>
  frame.label.split('\n')[0]?.trim() || `${kindOf(frame)} ${place + 1}`

export function ExportDialog({
  board,
  frames,
  chosen,
  close,
}: {
  readonly board: string
  readonly frames: readonly Frame[]
  readonly chosen: readonly string[]
  readonly close: () => void
}): ReactNode {
  const [format, setFormat] = useState<Format>('png')
  const [what, setWhat] = useState<'all' | 'selected' | 'some'>(chosen.length > 0 ? 'selected' : 'all')
  const [some, setSome] = useState<readonly string[]>([])
  const [scale, setScale] = useState(2)
  const [isClear, setClear] = useState(false)
  const [pages, setPages] = useState<'one' | 'frames'>('one')
  const [done, setDone] = useState<{ readonly says: string; readonly leftOut: readonly string[] }>()
  const action = useAction()
  const ids = what === 'all' ? undefined : what === 'selected' ? chosen : some,
    isReady = !action.busy && ids?.length !== 0
  const take = (): Promise<Taken> =>
    format === 'png' || format === 'jpeg'
      ? takePicture(board, ids, format, scale, isClear)
      : takeFile(board, { format, ids, pages, clear: isClear })
  const run = (work: () => Promise<{ readonly says: string; readonly leftOut: readonly string[] }>) => {
    setDone(undefined)
    void action.run(async () => setDone(await work()))
  }
  return (
    <Dialog title={phrase('Export')} close={close}>
      <div className="aw-form">
        <label className="ao-field">
          {phrase('What')}
          <select
            className="ao-input"
            value={what}
            onChange={({ currentTarget: { value } }) =>
              setWhat(value === 'some' || value === 'selected' ? value : 'all')
            }
          >
            <option value="all">{phrase('The whole board')}</option>
            {chosen.length > 0 ? <option value="selected">{phrase('What is selected')}</option> : null}
            <option value="some">{phrase('Some frames')}</option>
          </select>
        </label>
        {what !== 'some' ? null : frames.length === 0 ? (
          <p className="ao-empty">{phrase('There is nothing on this board yet.')}</p>
        ) : (
          <fieldset className="aw-choices" aria-label={phrase('Frames to export')}>
            {frames.map((frame, place) => (
              <label key={frame.id}>
                <input
                  type="checkbox"
                  checked={some.includes(frame.id)}
                  onChange={({ currentTarget: { checked } }) =>
                    setSome(checked ? [...some, frame.id] : some.filter((id) => id !== frame.id))
                  }
                />
                <span>{nameOf(frame, place)}</span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="ao-field">
          {phrase('As')}
          <select
            className="ao-input"
            value={format}
            onChange={({ currentTarget: { value } }) => setFormat(formatOf(value))}
          >
            {Object.entries(formats).map(([format, name]) => (
              <option key={format} value={format}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {format === 'png' || format === 'jpeg' ? (
          <label className="ao-field">
            {phrase('Size')}
            <select
              className="ao-input"
              value={scale}
              onChange={({ currentTarget: { value } }) => setScale(Number(value))}
            >
              {[1, 2, 3, 4].map((times) => (
                <option key={times} value={times}>
                  {times === 1 ? phrase('As on the board') : phrase('{times} times as large', { times })}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {format === 'png' || format === 'svg' ? (
          <label className="aw-row">
            <input type="checkbox" checked={isClear} onChange={({ currentTarget: { checked } }) => setClear(checked)} />
            {phrase('Transparent background')}
          </label>
        ) : null}
        {format === 'pdf' || format === 'pptx' ? (
          <label className="ao-field">
            {format === 'pdf' ? phrase('Pages') : phrase('Slides')}
            <select
              className="ao-input"
              value={pages}
              onChange={({ currentTarget: { value } }) => setPages(value === 'frames' ? 'frames' : 'one')}
            >
              <option value="one">{phrase('All on one')}</option>
              <option value="frames">{phrase('One for each outer frame')}</option>
            </select>
          </label>
        ) : null}
        <p className="ao-quiet">
          {format === 'csv'
            ? phrase('One table, for a spreadsheet. Formulas are there as their results.')
            : format === 'texts'
              ? phrase(
                  'A line for each text, for a spreadsheet: what it is, the section it is in, its tags, and the author of a note if that is known.',
                )
              : format === 'board'
                ? phrase(
                    'Open this file later to get the same board again. Cropped pictures are whole in it, with the part that you hid.',
                  )
                : phrase('Of a cropped picture, only the part that shows is in the file.')}
        </p>
      </div>
      <Wrong error={action.error} />
      {done === undefined ? null : <LeftOut {...done} />}
      <div className="ao-question-buttons">
        {format === 'png' || format === 'svg' ? (
          <Press
            says={format === 'png' ? phrase('Copy as PNG') : phrase('Copy as SVG')}
            look="plain"
            off={!isReady}
            onPress={() =>
              run(async () => {
                const taken = take()
                // Safari allows this only if the clipboard is asked at once, before the picture is ready.
                const [{ leftOut }] = await Promise.all([taken, navigator.clipboard.write([copied(taken, format)])])
                return { says: phrase('Copied.'), leftOut }
              })
            }
          />
        ) : null}
        <Press
          says={action.busy ? phrase('Working') : phrase('Export')}
          look="main"
          off={!isReady}
          onPress={() =>
            run(async () => {
              const taken = await take()
              save(taken)
              return { says: phrase('{name} is in your downloads.', { name: taken.name }), leftOut: taken.leftOut }
            })
          }
        />
      </div>
    </Dialog>
  )
}
