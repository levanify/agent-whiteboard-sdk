import { type Frame, partsOf, slidesOf } from '@agent-whiteboard/engine'
import { Press, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { LeftOut } from './left-out.tsx'
import { Dialog, useAction, Wrong } from './parts.tsx'
import { printPages, takePages } from './print.ts'

const mostPages = 100
/** The same slides as in a presentation, each with what lies on it. */
export const pagesOf = (frames: readonly Frame[]): readonly (readonly string[])[] =>
  slidesOf(frames)
    .slice(0, mostPages)
    .map((slide) => [slide.id, ...partsOf({ ...slide, staged: true }, frames)])
export function PrintDialog({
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
  const [what, setWhat] = useState(chosen.length > 0 ? 'selected' : 'all')
  const [done, setDone] = useState<{ readonly says: string; readonly leftOut: readonly string[] }>()
  const action = useAction()
  const pages = pagesOf(frames)
  return (
    <Dialog title={phrase('Print')} close={close}>
      <div className="aw-form">
        <label className="ao-field">
          {phrase('What')}
          <select className="ao-input" value={what} onChange={({ currentTarget: { value } }) => setWhat(value)}>
            <option value="all">{phrase('The whole board on one page')}</option>
            {chosen.length > 0 ? <option value="selected">{phrase('What is selected, on one page')}</option> : null}
            {pages.length > 0 ? (
              <option value="pages">{phrase('The slides, one to a page ({pages})', { pages: pages.length })}</option>
            ) : null}
          </select>
        </label>
        <p className="ao-quiet">
          {phrase(
            'Next, your browser asks for a printer. It can also save the pages as a PDF. Take the paper on its side for wide pictures.',
          )}
        </p>
      </div>
      <Wrong error={action.error} />
      {done === undefined || done.leftOut.length === 0 ? null : <LeftOut {...done} />}
      <div className="ao-question-buttons">
        <Press
          says={action.busy ? phrase('Working') : phrase('Print')}
          look="main"
          off={action.busy}
          onPress={() =>
            void action.run(async () => {
              const { drawings, leftOut } = await takePages(
                board,
                what === 'all' ? [undefined] : what === 'selected' ? [chosen] : pages,
              )
              setDone({ says: phrase('Printed.'), leftOut })
              await printPages(drawings)
            })
          }
        />
      </div>
    </Dialog>
  )
}
