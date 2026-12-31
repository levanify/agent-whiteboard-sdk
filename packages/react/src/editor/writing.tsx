import {
  type FontBook,
  isRefusal,
  joinedRuns,
  plain,
  readAs,
  type Viewport,
  type WrittenRun,
  webLink,
  wordsOf,
} from '@agent-whiteboard/engine'
import { Result } from 'effect'
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useState } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { writingKey } from './keys.ts'
import { inkOn, schemeOn } from './on-canvas.ts'
import { inks, wholeLink } from './style-controls.tsx'
import { wordless, writingLook, writingPlace } from './writing-look.ts'
import { askToReplace, endOf, mayNotKeep } from './written-over.ts'

type Look = Required<Pick<NonNullable<WorldFrame['style']>, 'bold' | 'italic'>> & {
  readonly underline: boolean
  readonly strike: boolean
}
const lookOf = ({ style = plain }: Pick<WorldFrame, 'style'>): Look => ({
  bold: style.bold,
  italic: style.italic,
  underline: style.underline ?? false,
  strike: style.strike ?? false,
})
const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter] ?? letter)
const isLink = (link: string | null): link is string => Result.isSuccess(readAs(webLink, link))

/** One run as an element. Lines under and through a text cannot be taken off by a part of it, so each part has its own. */
function partOf(run: WrittenRun, look: Look): HTMLElement {
  const part = document.createElement(run.link === undefined ? 'span' : 'a')
  if (run.link !== undefined) part.setAttribute('href', run.link)
  if (run.bold !== undefined) part.style.fontWeight = run.bold ? '700' : '400'
  if (run.italic !== undefined) part.style.fontStyle = run.italic ? 'italic' : 'normal'
  if (run.colour !== undefined) part.style.color = run.colour
  const lines = [
    (run.underline ?? look.underline) ? 'underline' : '',
    (run.strike ?? look.strike) ? 'line-through' : '',
  ].filter((line) => line !== '')
  if (lines.length > 0) part.style.textDecoration = lines.join(' ')
  part.textContent = run.text
  return part
}
const hexOf = (colour: string): string | undefined => {
  const numbers = colour.match(/\d+(?:\.\d+)?/g)?.slice(0, 3)
  if (/^#[0-9a-f]{6}$/i.test(colour)) return colour.toLowerCase()
  return numbers?.length === 3
    ? `#${numbers.map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')}`
    : undefined
}
/** What stands in the field, as runs that say only what differs from the style of the frame. */
function runsIn(field: HTMLElement, look: Look): readonly WrittenRun[] {
  const runs: WrittenRun[] = []
  const walk = (node: Node): void => {
    if (node instanceof Text) {
      const parent = node.parentElement ?? field,
        css = getComputedStyle(parent)
      let link: string | undefined,
        colour: string | undefined,
        lines = ''
      for (let at: HTMLElement | null = parent; at !== null && at !== field; at = at.parentElement) {
        link ??= at.getAttribute('href') ?? undefined
        colour ??= hexOf(at.style.color)
        lines += ` ${at.style.textDecorationLine} ${at.tagName === 'U' ? 'underline' : ''} ${/^(?:S|STRIKE)$/.test(at.tagName) ? 'line-through' : ''}`
      }
      const bold = Number(css.fontWeight) >= 600,
        italic = css.fontStyle === 'italic',
        underline = lines.includes('underline'),
        strike = lines.includes('line-through')
      runs.push({
        text: node.data,
        ...(bold === look.bold ? {} : { bold }),
        ...(italic === look.italic ? {} : { italic }),
        // A link has a line under it anyway.
        ...(underline === look.underline || link !== undefined ? {} : { underline }),
        ...(strike === look.strike ? {} : { strike }),
        ...(colour === undefined ? {} : { colour }),
        ...(link === undefined ? {} : { link }),
      })
      return
    }
    if (node.nodeName === 'BR') runs.push({ text: '\n' })
    else {
      if (/^(?:DIV|P)$/.test(node.nodeName) && runs.length > 0 && !(runs.at(-1)?.text.endsWith('\n') ?? false))
        runs.push({ text: '\n' })
      for (const child of node.childNodes) walk(child)
    }
  }
  for (const child of field.childNodes) walk(child)
  let last: Node | null = field
  while (last?.lastChild != null) last = last.lastChild
  // The browser ends a text with a line break that only holds the cursor.
  if (last?.nodeName === 'BR') runs.pop()
  return joinedRuns(runs)
}

const command = (name: string, value?: string): boolean => document.execCommand(name, false, value)
const marks = perLanguage(
  () =>
    [
      ['bold', 'bold', phrase('Bold')],
      ['italic', 'italic', phrase('Italic')],
      ['underline', 'underline', phrase('Underline')],
      ['strike', 'strikeThrough', phrase('Strikethrough')],
    ] as const,
)
type On = Readonly<Partial<Record<(typeof marks)[number][0] | 'link', boolean>>>
const linkAt = (): Element | null => {
  const node = document.getSelection()?.focusNode ?? null
  return (node instanceof Element ? node : node?.parentElement)?.closest('.ao-board-writing a') ?? null
}
const onNow = (): On => ({
  ...Object.fromEntries(marks.map(([name, does]) => [name, document.queryCommandState(does)])),
  link: linkAt() !== null,
})

const hintFor = ({ style }: WorldFrame): string =>
  style?.preset === 'note'
    ? phrase('Write a note')
    : style?.preset === 'code'
      ? phrase('Write or paste code')
      : phrase('Write something')
const barWidth = 344,
  barHeight = 38
interface Write {
  readonly frame: WorldFrame
  readonly isOnPaper: boolean
  readonly viewport: Viewport
  readonly fonts: FontBook
  /** On the keyboard of a phone Enter starts a line, for there is no Shift and Enter. A button keeps the text. */
  readonly touches: boolean
  /** With the change to make, or nothing if the text stays as it was. */
  readonly done: (edit: Command | undefined) => void
  readonly issue: (says: string | undefined) => void
  /** Somebody deleted the frame. This is how it was. */
  readonly isGone: boolean
  readonly mayWrite: boolean
}
const inFull = (label: string, runs: unknown) => JSON.stringify([label, runs])
/**
 * Writing on the frame itself, where parts can get a look of their own. Enter and Escape keep it, Shift+Enter starts a
 * line. In code, Enter and Tab write, and Ctrl or Cmd with Enter keeps it.
 */
export function WritingField({
  frame,
  isOnPaper,
  viewport,
  fonts,
  touches,
  done,
  issue,
  isGone,
  mayWrite,
}: Write): ReactNode {
  const isCode = frame.style?.preset === 'code',
    look = lookOf(frame)
  const [on, setOn] = useState<On>({}),
    [field, setField] = useState<HTMLElement | null>(null),
    [asking, ask] = useState<Range>(),
    [address, setAddress] = useState(''),
    [isEmpty, setEmpty] = useState(frame.label === '')
  /** The words that this person knows of. Others can write here too. */
  const now = isGone ? undefined : inFull(frame.label, frame.runs)
  const [opened, setOpened] = useState(now),
    /** They were told that their words could not go on the board just so. From then on Escape lets them go. */
    [told, setTold] = useState<'role' | 'others'>()
  // React must not touch what the person writes, so it is filled once and read at the end.
  const [fill] = useState(() => (box: HTMLDivElement | null) => {
    setField(box)
    if (box === null || box.childNodes.length > 0) return
    const parts = (frame.runs ?? [{ text: frame.label }]).filter(({ text }) => text !== '')
    box.append(...parts.map((run) => partOf(run, look)))
    // Without it the cursor of an empty field stands at its top, and not where the first letter will be.
    if (frame.label === '' || frame.label.endsWith('\n')) box.append(document.createElement('br'))
    box.focus({ preventScroll: true })
    command('styleWithCSS', 'true')
    if (frame.label === '') document.getSelection()?.collapse(box, 0)
    else document.getSelection()?.selectAllChildren(box)
  })
  const at = viewport.project({ space: 'world', x: frame.x, y: frame.y })
  if (isRefusal(at)) return null
  const { zoom, width } = viewport.camera,
    place = writingPlace(frame, fonts, at, zoom)
  const keep = () => {
    if (field === null) return done(undefined)
    const runs = runsIn(field, look),
      label = wordsOf(runs),
      hasLooks = runs.some(({ text: _text, ...parts }) => Object.keys(parts).length > 0)
    const end = endOf({ opened, now, mine: inFull(label, hasLooks ? runs : undefined) })
    if (end === 'nothing' || (isGone && label.trim() === '')) return done(undefined)
    if (!mayWrite || end === 'ask') {
      // Whoever goes on elsewhere after they were told lets the words go.
      if (!mayWrite && told === 'role') return done(undefined)
      setTold(mayWrite ? 'others' : 'role')
      setOpened(now)
      issue(mayWrite ? askToReplace(isGone ? undefined : frame.label) : mayNotKeep())
      requestAnimationFrame(() => field.focus({ preventScroll: true }))
      return
    }
    if (isGone) return done({ edit: 'insertNotes', notes: [label], x: frame.x, y: frame.y })
    if (!hasLooks && frame.runs === undefined) return done({ edit: 'renameFrame', id: frame.id, label })
    return done({ edit: 'writeFrame', id: frame.id, runs: [...runs] })
  }
  const put = (name: string, value?: string) => {
    command(name, value)
    setOn(onNow())
  }
  const press = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    const does = writingKey(event, { isCode, touches })
    if (does === undefined) return
    if (event.key === 'Escape' && told !== undefined) {
      issue(undefined)
      return done(undefined)
    }
    event.preventDefault()
    if (does === 'tab') command('insertText', '\t')
    else if (does === 'line') command('insertLineBreak')
    else keep()
  }
  const paste = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopPropagation()
    command('insertHTML', escaped(event.clipboardData.getData('text/plain').replaceAll(/\r\n?/g, '\n')))
  }
  const addLink = () => {
    const link = wholeLink(address.trim()),
      selection = document.getSelection()
    if (asking === undefined || !isLink(link) || selection === null) return
    field?.focus({ preventScroll: true })
    selection.removeAllRanges()
    selection.addRange(asking)
    if (selection.isCollapsed) put('insertHTML', `<a href="${escaped(link)}">${escaped(address.trim())}</a>`)
    else put('createLink', link)
    ask(undefined)
    setAddress('')
  }
  return (
    <div
      className="ao-board-write"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep()
      }}
    >
      <div
        ref={fill}
        role="textbox"
        aria-multiline="true"
        aria-label={phrase('Label')}
        aria-placeholder={hintFor(frame)}
        data-hint={hintFor(frame)}
        data-empty={isEmpty ? '' : undefined}
        className="ao-board-writing"
        contentEditable
        tabIndex={0}
        suppressContentEditableWarning
        spellCheck={!isCode}
        style={{
          background:
            wordless(frame) !== undefined
              ? 'transparent'
              : frame.style?.fill === 'none'
                ? isOnPaper
                  ? '#ffffff'
                  : 'var(--paper)'
                : (frame.style?.fill ?? '#ffffff'),
          color: inkOn(frame),
          ...schemeOn(isOnPaper),
          ...writingLook(frame),
          ...place,
        }}
        onSelect={() => setOn(onNow())}
        // A browser leaves a line break in a field that was emptied.
        onInput={(event) => setEmpty(event.currentTarget.innerText.trim() === '')}
        onKeyDown={press}
        onPaste={paste}
      />
      {isCode ? null : (
        <div
          className="ao-board-write-bar"
          role="toolbar"
          aria-label={phrase('Look of the chosen words')}
          style={
            // For fingers it lies right above the keyboard.
            touches
              ? undefined
              : {
                  left: Math.max(4, Math.min(place.left, width - barWidth - 4)),
                  // Below the field if there is no room above it.
                  top:
                    place.top < barHeight + 6 ? Math.max(4, place.top + place.height + 6) : place.top - barHeight - 6,
                }
          }
          // The field keeps the focus and what is chosen in it.
          onMouseDown={(event) => {
            // The canvas would take the focus for itself.
            event.stopPropagation()
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {asking === undefined ? (
            <>
              {marks.map(([name, does, says]) => (
                <IconPress key={name} icon={name} says={says} on={on[name] === true} onPress={() => put(does)} />
              ))}
              <IconPress
                icon="link"
                says={on.link === true ? phrase('Take the link off') : phrase('Link')}
                on={on.link === true}
                onPress={() => {
                  const selection = document.getSelection(),
                    link = linkAt()
                  if (selection === null || selection.rangeCount === 0) return
                  if (link !== null) {
                    selection.selectAllChildren(link)
                    put('unlink')
                  } else ask(selection.getRangeAt(0).cloneRange())
                }}
              />
              {inks.map((ink) => (
                <button
                  key={ink}
                  type="button"
                  className="ao-colour"
                  title={phrase('Text {ink}', { ink })}
                  aria-label={phrase('Text {ink}', { ink })}
                  style={{ background: ink }}
                  onClick={() => put('foreColor', ink)}
                />
              ))}
              {touches ? <Press says={phrase('Done')} look="main" onPress={keep} /> : null}
            </>
          ) : (
            <>
              <input
                autoFocus
                className="ao-input"
                aria-label={phrase('Address of the link')}
                placeholder="https://"
                value={address}
                onChange={(event) => setAddress(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addLink()
                  }
                  if (event.key === 'Escape') {
                    ask(undefined)
                    field?.focus({ preventScroll: true })
                  }
                }}
              />
              <button
                type="button"
                className="ao-press"
                data-look="main"
                disabled={!isLink(wholeLink(address.trim()))}
                onClick={addLink}
              >
                {phrase('Link')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
