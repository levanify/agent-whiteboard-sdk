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
import { useModel } from '../controls/hooks/use-model.ts'
import { Icon } from '../controls/icon.tsx'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, phrase } from '../language/phrase.ts'
import { roughLines } from './drawn-line.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { begin, type Command, type Message, type Shown, update } from './gallery-model.ts'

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
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : phrase('Something went wrong'))
async function readShelf(shelf: TemplateShelf): Promise<readonly Shown[]> {
  const listed = await shelf.list()
  const items = await Promise.all(listed.map(async (one) => ({ ...one, content: await shelf.content(one.id) })))
  // Without what draws them, the pictures show the LaTeX instead.
  await formulasOf(items.flatMap(({ content }) => content.frames)).catch(() => undefined)
  return items
}
/** Does what is left to do with the shelf, and says how that went. */
async function run(shelf: TemplateShelf, chosen: readonly string[], command: Command): Promise<Message> {
  const gone = command._tag === 'Remove' ? command.id : undefined
  try {
    if (command._tag === 'Read') return { _tag: 'Arrived', turn: command.turn, items: await readShelf(shelf) }
    await (command._tag === 'Save' ? shelf.save(chosen, command.title) : shelf.remove(command.id))
    return { _tag: 'Changed', gone }
  } catch (error) {
    const says = messageOf(error)
    return command._tag === 'Read'
      ? { _tag: 'ReadFailed', turn: command.turn, error: says }
      : { _tag: 'ChangeFailed', gone, error: says }
  }
}
export function Gallery(
  props: Inserting & { readonly chosen: readonly string[]; readonly close: () => void },
): ReactNode {
  const { fonts, shelf, chosen, close } = props
  const [{ search, items, error }, change] = useModel(begin, update)
  const dispatch = (message: Message) => {
    for (const command of change(message)) if (shelf !== undefined) void run(shelf, chosen, command).then(dispatch)
  }
  const [open] = useState(() => (dialog: HTMLDialogElement | null) => {
    if (dialog === null || dialog.open) return
    dialog.showModal()
    dispatch({ _tag: 'Opened' })
  })
  const words = search.trim().toLowerCase(),
    fits = ({ title, says }: Shown) =>
      (says === undefined ? title : `${nameIn(title)} ${nameIn(says)}`).toLowerCase().includes(words)
  const choose = (item: Shown) => {
    if (insert(props, item)) close()
  }
  const all = ready().filter(fits),
    mine = items?.filter(fits) ?? []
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
          value={search}
          onChange={(event) => dispatch({ _tag: 'Searched', search: event.currentTarget.value })}
        />
        <IconPress icon="close" says={phrase('Close')} onPress={close} />
      </div>
      {error === undefined ? null : (
        <p role="alert" className="ao-wrong">
          {error}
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
                  dispatch({ _tag: 'Saved', title })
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
                  <DeleteTemplate title={item.title} remove={() => dispatch({ _tag: 'Removed', id: item.id })} />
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
