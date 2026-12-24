import { linkHead, linkWords, liveEmbed, webAddress } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Aim, byPointer, readied } from './aiming.ts'
import type { Box } from './chosen.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import type { inFreeRoom } from './free-room.ts'

interface Add extends Controls {
  readonly center: { readonly x: number; readonly y: number }
  readonly frames: Parameters<typeof inFreeRoom>[2]
  /** Moves the board so that a box is in the middle. */
  readonly look: (box: Box) => void
  /** Lets a person point to the place. */
  readonly aim: Aim
  readonly close: () => void
}
export function AddLink({ center, frames, look, send, aim, close }: Add): ReactNode {
  const [address, setAddress] = useState(''),
    [title, setTitle] = useState('')
  const url = webAddress(address),
    live = url === undefined ? undefined : liveEmbed(url.href)
  const add = (isPointed: boolean) => {
    if (url === undefined) return
    const step = { edit: 'insertLink', address, title: title.trim(), x: 0, y: 0 } as const,
      ready = readied(phrase('Link'), 'Add a link', step, { center, frames, send, look })
    if (ready === undefined) return void send([step], 'Add a link')
    if (isPointed) aim(ready)
    else if (!ready.middle()) return
    close()
  }
  return (
    <form
      className="ao-board-float"
      aria-label={phrase('Add a link')}
      onSubmit={(event) => {
        event.preventDefault()
        add(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <input
        autoFocus
        className="ao-input"
        aria-label={phrase('Web address')}
        placeholder="https://example.com"
        value={address}
        onChange={(event) => setAddress(event.currentTarget.value)}
      />
      <input
        className="ao-input"
        aria-label={phrase('Title')}
        placeholder={phrase('Title')}
        maxLength={500}
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
      />
      <button
        type="submit"
        className="ao-press"
        data-look="main"
        disabled={url === undefined}
        onClick={(event) => {
          if (!byPointer(event)) return
          event.preventDefault()
          add(true)
        }}
      >
        {phrase('Add')}
      </button>
      <Press says={phrase('Cancel')} onPress={close} />
      {address.trim() === '' || url !== undefined ? null : (
        <span className="ao-wrong">{phrase('Give a web address, such as https://example.com')}</span>
      )}
      {live === undefined ? null : (
        <span className="ao-quiet">{phrase('Can be shown live from {service}', { service: live.service })}</span>
      )}
    </form>
  )
}

interface Selected extends Controls {
  readonly item: WorldFrame
  readonly address: string
  readonly revision: number
}
export function SelectedLink({ item, address, can, send, revision }: Selected): ReactNode {
  const [typed, setTyped] = useState(address)
  if (!can('setLink')) return null
  return (
    <form
      className="ao-board-fields"
      onSubmit={(event) => {
        event.preventDefault()
        send([{ edit: 'setLink', id: item.id, address: typed }], 'Change a link', revision)
      }}
    >
      <label>
        {phrase('Web address')}
        <input className="ao-input" value={typed} onChange={(event) => setTyped(event.currentTarget.value)} />
      </label>
      <button type="submit" className="ao-press" disabled={typed === address || webAddress(typed) === undefined}>
        {phrase('Change address')}
      </button>
    </form>
  )
}

interface Card {
  readonly item: WorldFrame
  readonly address: string
  /** The size of a pixel in units of the board. */
  readonly pixel: number
}
/** The canvas takes every pointer for itself. Taking it back makes the click land on the button. */
const own = (event: PointerEvent) => {
  event.stopPropagation()
  event.currentTarget.setPointerCapture(event.pointerId)
}
/** The buttons on a link card, and the page itself for the few services that can show live. */
export function LinkCard({ item, address, pixel }: Card): ReactNode {
  // What was asked for, and not that something was: a card that comes to lead elsewhere does not load by itself.
  const [asked, ask] = useState<string>()
  const { width, height, label, link, style } = item,
    url = webAddress(address),
    live = height < linkHead + 60 ? undefined : liveEmbed(address),
    isLive = live !== undefined && asked === live.source
  if (url === undefined) return null
  const name = label === '' ? linkWords(address).host : label
  return (
    <div className="ao-board-card" style={{ width, height, opacity: style?.opacity }}>
      <span
        className="ao-board-card-head"
        // Beside the button for the link of the frame, which does not grow with the board.
        style={link === undefined ? undefined : { right: 10 + 24 * pixel }}
      >
        {isLive ? (
          <button type="button" className="ao-press" onPointerDown={own} onClick={() => ask(undefined)}>
            {phrase('Stop')}
          </button>
        ) : null}
        <a
          draggable={false}
          className="ao-press"
          href={url.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={phrase('Open {name} in a new tab', { name })}
          onPointerDown={own}
        >
          {phrase('Open')}
        </a>
      </span>
      {live === undefined ? null : isLive ? (
        <iframe
          title={phrase('{name}, from {service}', { name, service: live.service })}
          src={live.source}
          sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
          allow="fullscreen; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin"
          style={{ top: linkHead, height: height - linkHead - 1 }}
        />
      ) : (
        <button
          type="button"
          className="ao-press ao-board-card-show"
          data-look="main"
          style={{ top: linkHead + (height - linkHead) / 2 - 22 }}
          aria-label={phrase('Show {name} here, from {service}', { name, service: live.service })}
          onPointerDown={own}
          onClick={() => ask(live.source)}
        >
          {phrase('Show here')}
        </button>
      )}
    </div>
  )
}
