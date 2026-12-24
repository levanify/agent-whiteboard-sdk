import {
  type Box,
  type Connector,
  drawnExtent,
  extentOf,
  type FontBook,
  type FrameGroup,
  formulasOf,
  freshIds,
  groupExtent,
  groupPicture,
  isRefusal,
  mondayOf,
  reachOf,
  templates,
} from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { Icon } from '../controls/icon.tsx'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, phrase } from '../language/phrase.ts'
import { roughLines } from './drawn-line.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'

/** Where a person keeps frames to use again. The app says where that is. */
export interface TemplateShelf {
  readonly list: () => Promise<readonly { readonly id: string; readonly title: string }[]>
  readonly content: (id: string) => Promise<FrameGroup>
  readonly save: (frames: readonly string[], title: string) => Promise<unknown>
  readonly remove: (id: string) => Promise<unknown>
}
export interface Inserting {
  /** Makes the changes and chooses what they added. */
  readonly add: Controls['send']
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly center: { readonly x: number; readonly y: number }
  readonly fonts: FontBook
  readonly look: (box: Box) => void
  readonly shelf: TemplateShelf | undefined
}
const newId = (): string => crypto.randomUUID().replaceAll('-', '')

/** Puts a copy where people look, or to the right of all that is there if something is in the way. */
function insert({ frames, edges, center, add, look }: Inserting, { title, content }: Shown): boolean {
  const group = freshIds(content, newId)
  if (isRefusal(group)) return false
  const whole = groupExtent(group),
    lines = roughLines(edges, frames),
    taken = [...frames.map(extentOf), ...lines.map(reachOf)]
  if (whole === undefined) return false
  let place = { x: Math.round(center.x - whole.width / 2), y: Math.round(center.y - whole.height / 2) }
  const isFree = taken.every(
    (box) =>
      box.x >= place.x + whole.width + 40 ||
      box.x + box.width + 40 <= place.x ||
      box.y >= place.y + whole.height + 40 ||
      box.y + box.height + 40 <= place.y,
  )
  const all = drawnExtent(frames, lines)
  if (!isFree && all !== undefined) place = { x: Math.ceil(all.x + all.width + 80), y: Math.round(all.y) }
  // The edit counts from the frames. A title or the branches of a mind map may reach further up.
  const at = { x: place.x - whole.x, y: place.y - whole.y }
  if (!add([{ edit: 'insertFrames', ...group, ...at }], `Add ${title.slice(0, 200)}`)) return false
  look({ ...whole, ...place })
  return true
}

interface Shown {
  readonly id: string
  readonly title: string
  readonly says?: string
  readonly content: FrameGroup
}
const ready = (): readonly Shown[] => templates.map((one) => ({ ...one, content: one.content(mondayOf(new Date())) }))
/** Pictures of the built-in templates, which are the same for everybody. */
const drawn = new WeakMap<FrameGroup, string>()
function pictureOf(content: FrameGroup, fonts: FontBook): string | undefined {
  const known = drawn.get(content)
  if (known !== undefined) return known
  const picture = groupPicture(content, fonts)
  if (isRefusal(picture)) return undefined
  const address = `data:image/svg+xml,${encodeURIComponent(new TextDecoder().decode(picture.bytes))}`
  drawn.set(content, address)
  return address
}

function Card({
  item,
  fonts,
  choose,
}: {
  readonly item: Shown
  readonly fonts: FontBook
  readonly choose: () => void
}): ReactNode {
  return (
    <button type="button" className="ao-template" onClick={choose}>
      <img alt="" src={pictureOf(item.content, fonts)} />
      {/* A template that somebody kept has the name they gave it, and none of ours. */}
      <b>{item.says === undefined ? item.title : nameIn(item.title)}</b>
      {item.says === undefined ? null : <span className="ao-quiet">{nameIn(item.says)}</span>}
    </button>
  )
}

/** A template that is deleted cannot come back, so this is pressed twice. */
function DeleteTemplate({ title, remove }: { readonly title: string; readonly remove: () => void }): ReactNode {
  const [isAsked, ask] = useState(false)
  return (
    <button
      type="button"
      className="ao-press"
      data-look={isAsked ? 'danger' : 'quiet'}
      title={isAsked ? undefined : phrase('Delete {title}', { title })}
      aria-label={isAsked ? phrase('Delete {title} for good', { title }) : phrase('Delete {title}', { title })}
      onBlur={() => ask(false)}
      onClick={(event) => {
        // The second half of a double click is not a second thought.
        if (event.detail > 1) return
        ask(!isAsked)
        if (isAsked) remove()
      }}
    >
      <Icon name="bin" />
      {isAsked ? phrase('Delete for good') : null}
    </button>
  )
}
interface Kept {
  readonly items?: readonly Shown[]
  readonly error?: string
}
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : phrase('Something went wrong'))
async function readShelf(shelf: Inserting['shelf']): Promise<Kept> {
  if (shelf === undefined) return {}
  try {
    const listed = await shelf.list()
    const items = await Promise.all(listed.map(async (one) => ({ ...one, content: await shelf.content(one.id) })))
    // Without what draws them, the pictures show the LaTeX instead.
    await formulasOf(items.flatMap(({ content }) => content.frames)).catch(() => undefined)
    return { items }
  } catch (error) {
    return { error: messageOf(error) }
  }
}
export function Gallery(
  props: Inserting & { readonly chosen: readonly string[]; readonly close: () => void },
): ReactNode {
  const { fonts, shelf, chosen, close } = props
  const [kept, setKept] = useState<Kept>({}),
    [text, search] = useState('')
  const [read] = useState(() => async () => {
    const now = await readShelf(shelf)
    setKept((old) => (now.error === undefined ? now : { ...old, ...now }))
  })
  const [open] = useState(() => (dialog: HTMLDialogElement | null) => {
    if (dialog === null || dialog.open) return
    dialog.showModal()
    void read()
  })
  const change = (work: Promise<unknown>) =>
    void work.then(read, (error: unknown) => setKept((old) => ({ ...old, error: messageOf(error) })))
  const words = text.trim().toLowerCase(),
    fits = ({ title, says }: Shown) =>
      (says === undefined ? title : `${nameIn(title)} ${nameIn(says)}`).toLowerCase().includes(words)
  const choose = (item: Shown) => {
    if (insert(props, item)) close()
  }
  const all = ready().filter(fits),
    mine = kept.items?.filter(fits) ?? []
  return (
    <dialog
      ref={open}
      className="ao ao-question ao-gallery"
      aria-label={phrase('Templates')}
      onClose={close}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="ao-row">
        <h2>{phrase('Templates')}</h2>
        <input
          className="ao-input"
          type="search"
          aria-label={phrase('Search templates')}
          placeholder={phrase('Search')}
          value={text}
          onChange={(event) => search(event.currentTarget.value)}
        />
        <IconPress icon="close" says={phrase('Close')} onPress={close} />
      </div>
      {kept.error === undefined ? null : (
        <p role="alert" className="ao-wrong">
          {kept.error}
        </p>
      )}
      <div className="ao-gallery-list">
        {shelf === undefined ? null : (
          <section aria-label={phrase('Yours')}>
            <h3 className="ao-panel-title">{phrase('Yours')}</h3>
            {chosen.length === 0 ? (
              <p className="ao-quiet">
                {phrase('Choose something on the board, then come here to keep it as a template.')}
              </p>
            ) : (
              <form
                className="ao-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  const title = String(new FormData(event.currentTarget).get('title')).trim()
                  if (title === '') return
                  event.currentTarget.reset()
                  change(shelf.save(chosen, title))
                }}
              >
                <input
                  name="title"
                  className="ao-input"
                  required
                  maxLength={200}
                  aria-label={phrase('Name of the template')}
                  placeholder={phrase('Name')}
                />
                <button type="submit" className="ao-press" data-look="plain">
                  {phrase('Keep what is chosen')}
                </button>
              </form>
            )}
            <div className="ao-templates">
              {mine.map((item) => (
                <div key={item.id} className="ao-template-own">
                  <Card item={item} fonts={fonts} choose={() => choose(item)} />
                  <DeleteTemplate title={item.title} remove={() => change(shelf.remove(item.id))} />
                </div>
              ))}
            </div>
          </section>
        )}
        <section aria-label={phrase('Ready to use')}>
          <h3 className="ao-panel-title">{phrase('Ready to use')}</h3>
          <div className="ao-templates">
            {all.map((item) => (
              <Card key={item.id} item={item} fonts={fonts} choose={() => choose(item)} />
            ))}
          </div>
          <p className="ao-quiet" role="status">
            {all.length === 0 ? phrase('No template is called that.') : ''}
          </p>
        </section>
      </div>
    </dialog>
  )
}

const first = ['kanban', 'mind-map', 'flowchart', 'retrospective']
/** What an empty board offers. */
export function StartCard(props: Inserting & { readonly more: () => void }): ReactNode {
  return (
    <section className="ao-start" aria-label={phrase('Start with a template')}>
      <p>{phrase('Or start with a template')}</p>
      <div className="ao-templates">
        {ready()
          .filter((one) => first.includes(one.id))
          .map((item) => (
            <Card key={item.id} item={{ ...item, says: '' }} fonts={props.fonts} choose={() => insert(props, item)} />
          ))}
      </div>
      <Press icon="deck" says={phrase('All templates')} onPress={props.more} />
    </section>
  )
}
