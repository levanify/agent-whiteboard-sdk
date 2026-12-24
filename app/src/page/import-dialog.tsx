import { boardFileEnd } from '@agent-whiteboard/engine'
import { ChooseFiles, phrase, pictureKinds } from '@agent-whiteboard/react'
import { type ReactNode, useState, useSyncExternalStore } from 'react'
import type { Choice, ImportWork, Wish } from './import-work.ts'
import { LeftOut } from './left-out.tsx'
import { mostPages, pageNumbers } from './page-numbers.ts'
import { Dialog, Form, Wrong } from './parts.tsx'

const kinds = `.pdf,.pptx,.xlsx,.docx,.excalidraw,.json,.csv,.tsv,.txt,${boardFileEnd},${pictureKinds}`

export function ImportDialog({ work }: { readonly work: ImportWork }): ReactNode {
  const step = useSyncExternalStore(work.subscribe, work.read),
    choice = step.at === 'busy' || step.at === 'choose' ? step.choice : undefined,
    isBusy = step.at === 'busy'
  return (
    <Dialog title={phrase('Import')} close={work.close}>
      {choice === undefined ? (
        <Start work={work} isBusy={isBusy} />
      ) : (
        <Choose key={choice.name} choice={choice} isBusy={isBusy} bring={(wish) => void work.bring(choice, wish)} />
      )}
      <p role="status" className="ao-quiet">
        {step.at === 'busy' ? step.says : ''}
      </p>
      <Wrong error={step.at === 'start' || step.at === 'choose' ? step.error : undefined} />
      {step.at === 'done' ? <LeftOut says={phrase('It is on the board.')} leftOut={step.leftOut} /> : null}
    </Dialog>
  )
}

function Start({ work, isBusy }: { readonly work: ImportWork; readonly isBusy: boolean }): ReactNode {
  const [formulas, setFormulas] = useState(false)
  return (
    <>
      <p className="ao-quiet">
        {phrase(
          'A PDF, a PowerPoint, Excel or Word file, an Excalidraw drawing, a table as CSV or a picture goes to the right of what is here. You can also drop it on the board. A board file opens as a new board.',
        )}
      </p>
      <ChooseFiles
        says={phrase('File to import')}
        shown={isBusy ? phrase('Reading') : phrase('Choose a file')}
        accept={kinds}
        off={isBusy}
        onFiles={(files) => void work.open(files, formulas)}
      />
      <Form onSend={(fields) => void work.addCells(String(fields.get('cells')), formulas)}>
        <label className="ao-field">
          {phrase('Or paste cells from a spreadsheet. The first row has the headings')}
          <textarea name="cells" className="ao-input" rows={5} required />
        </label>
        <label className="ao-tick">
          <input
            type="checkbox"
            checked={formulas}
            onChange={({ currentTarget: { checked } }) => setFormulas(checked)}
          />
          {phrase('Keep formulas, here and in a CSV file')}
        </label>
        <div className="ao-question-buttons">
          <button type="submit" className="ao-press" data-look="main" disabled={isBusy}>
            {phrase('Add table')}
          </button>
        </div>
      </Form>
    </>
  )
}

interface Asking {
  readonly choice: Choice
  readonly isBusy: boolean
  readonly bring: (wish: Wish) => void
}
function Choose({ choice, isBusy, bring }: Asking): ReactNode {
  const [wrong, setWrong] = useState<string>()
  const wishFrom = (fields: FormData): Wish | string => {
    if (choice.kind === 'xlsx') return { sheet: String(fields.get('sheet')), range: String(fields.get('range')) }
    if (choice.kind === 'pptx') {
      const slides = fields.getAll('slide').map(Number)
      return slides.length === 0 ? phrase('Choose at least one slide') : { slides }
    }
    const pages = pageNumbers(String(fields.get('pages')), choice.count)
    if (pages === undefined) return phrase('Write pages from 1 to {count}, such as 1-3, 5', { count: choice.count })
    return { pages }
  }
  return (
    <Form
      onSend={(fields) => {
        const wish = wishFrom(fields)
        setWrong(typeof wish === 'string' ? wish : undefined)
        if (typeof wish !== 'string') bring(wish)
      }}
    >
      <b>{choice.name}</b>
      {choice.kind === 'pdf' ? <Pages count={choice.count} /> : null}
      {choice.kind === 'pptx' ? <Slides slides={choice.slides} /> : null}
      {choice.kind === 'xlsx' ? <Cells sheets={choice.sheets} /> : null}
      <Wrong error={wrong} />
      <div className="ao-question-buttons">
        <button type="submit" className="ao-press" data-look="main" disabled={isBusy}>
          {phrase('Add to the board')}
        </button>
      </div>
    </Form>
  )
}
const Pages = ({ count }: { readonly count: number }): ReactNode => (
  <label className="ao-field">
    {phrase('Pages, of {count}. Each becomes a picture. At most {mostPages} at a time', { count, mostPages })}
    <input name="pages" className="ao-input" defaultValue={`1-${Math.min(count, mostPages)}`} required />
  </label>
)
type Of<Kind extends Choice['kind']> = Extract<Choice, { readonly kind: Kind }>
function Slides({ slides }: Pick<Of<'pptx'>, 'slides'>): ReactNode {
  const [box, setBox] = useState<HTMLFieldSetElement | null>(null)
  const mark = (isOn: boolean) => {
    for (const field of box?.querySelectorAll('input') ?? []) field.checked = isOn
  }
  return (
    <>
      <div className="aw-row">
        <span>{phrase('Slides')}</span>
        <span className="ao-spread" />
        <button type="button" className="ao-press" onClick={() => mark(true)}>
          {phrase('All')}
        </button>
        <button type="button" className="ao-press" onClick={() => mark(false)}>
          {phrase('None')}
        </button>
      </div>
      <fieldset ref={setBox} className="aw-choices" aria-label={phrase('Slides')}>
        {slides.map(({ name, isHidden }, index) => (
          <label key={index}>
            <input type="checkbox" name="slide" value={index + 1} defaultChecked={!isHidden} />
            <span>
              {isHidden ? phrase('{number}. {name} (hidden)', { number: index + 1, name }) : `${index + 1}. ${name}`}
            </span>
          </label>
        ))}
      </fieldset>
    </>
  )
}
const Cells = ({ sheets }: Pick<Of<'xlsx'>, 'sheets'>): ReactNode => (
  <>
    <label className="ao-field">
      {phrase('Sheet')}
      <select name="sheet" className="ao-input" defaultValue={sheets.find(({ isHidden }) => !isHidden)?.name}>
        {sheets.map(({ name, isHidden }) => (
          <option key={name} value={name}>
            {isHidden ? phrase('{name} (hidden)', { name }) : name}
          </option>
        ))}
      </select>
    </label>
    <label className="ao-field">
      {phrase('Cells, such as A1:D20. Leave it empty for all of them')}
      <input name="range" className="ao-input" autoComplete="off" />
    </label>
  </>
)
