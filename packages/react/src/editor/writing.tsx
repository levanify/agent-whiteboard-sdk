import { type FontBook, isRefusal, type Viewport, wordsOf } from '@agent-whiteboard/engine'
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useState } from 'react'
import { useModel } from '../controls/hooks/use-model.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { writingKey } from './keys.ts'
import { inkOn, schemeOn } from './on-canvas.ts'
import { inks } from './style-controls.tsx'
import { wordless, writingLook, writingPlace } from './writing-look.ts'
import { begin, linkOf, type Message, type On, update } from './writing-model.ts'
import { editFor, hasLooks, lookOf, partOf, runsIn } from './written-words.ts'

const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[letter] ?? letter)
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
  /** What stands on the frame now. Others can write here too. */
  const now = isGone ? undefined : inFull(frame.label, frame.runs)
  const [field, setField] = useState<HTMLElement | null>(null),
    [{ on, isEmpty, asking, address }, change] = useModel(() => begin(frame.label, now), update)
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
  const focus = () => field?.focus({ preventScroll: true })
  const dispatch = (message: Message) => {
    for (const command of change(message))
      switch (command._tag) {
        case 'Done':
          done(command.keeps && field !== null ? wordsIn(field).edit : undefined)
          break
        case 'Issue':
          issue(command.says)
          break
        case 'FocusField':
          // The field may be losing the focus just now.
          requestAnimationFrame(focus)
          break
        default:
          linkTo(command)
      }
  }
  const wordsIn = (box: HTMLElement) => {
    const runs = runsIn(box, look),
      label = wordsOf(runs)
    return { mine: inFull(label, hasLooks(runs) ? runs : undefined), label, edit: editFor(frame, runs, label, isGone) }
  }
  const end = (how: 'Kept' | 'Left') => {
    if (field === null) return done(undefined)
    const { mine, label } = wordsIn(field)
    dispatch({
      ...{ _tag: how, now, mine, mayWrite },
      ...{ label: isGone ? undefined : frame.label, isEmpty: label.trim() === '' },
    })
  }
  const keep = () => end('Kept')
  const put = (name: string, value?: string) => {
    command(name, value)
    dispatch({ _tag: 'LookRead', on: onNow() })
  }
  const linkTo = ({
    on: range,
    link,
    words,
  }: {
    readonly on: Range
    readonly link: string
    readonly words: string
  }) => {
    const selection = document.getSelection()
    focus()
    selection?.removeAllRanges()
    selection?.addRange(range)
    if (range.collapsed) put('insertHTML', `<a href="${escaped(link)}">${escaped(words)}</a>`)
    else put('createLink', link)
  }
  const press = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    const does = writingKey(event, { isCode, touches })
    if (does === undefined) return
    event.preventDefault()
    if (does === 'tab') command('insertText', '\t')
    else if (does === 'line') command('insertLineBreak')
    else end(event.key === 'Escape' ? 'Left' : 'Kept')
  }
  const paste = (event: ClipboardEvent) => {
    event.preventDefault()
    event.stopPropagation()
    command('insertHTML', escaped(event.clipboardData.getData('text/plain').replaceAll(/\r\n?/g, '\n')))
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
        onSelect={() => dispatch({ _tag: 'LookRead', on: onNow() })}
        // A browser leaves a line break in a field that was emptied.
        onInput={(event) => dispatch({ _tag: 'Written', isEmpty: event.currentTarget.innerText.trim() === '' })}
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
                  } else dispatch({ _tag: 'LinkAsked', on: selection.getRangeAt(0).cloneRange() })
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
                onChange={(event) => dispatch({ _tag: 'AddressWritten', address: event.currentTarget.value })}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    dispatch({ _tag: 'LinkMade' })
                  }
                  if (event.key === 'Escape') dispatch({ _tag: 'LinkLeft' })
                }}
              />
              <button
                type="button"
                className="ao-press"
                data-look="main"
                disabled={linkOf(address) === undefined}
                onClick={() => dispatch({ _tag: 'LinkMade' })}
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
