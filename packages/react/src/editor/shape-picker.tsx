import { type Preset, type ShapeKind, shapeGroups, shapeIn, shapeKinds } from '@agent-whiteboard/engine'
import { type KeyboardEvent, type ReactNode, useState } from 'react'
import { Icon } from '../controls/icon.tsx'
import { nameIn, phrase } from '../language/phrase.ts'
import { language } from '../language/speaking.ts'

const presets = Object.keys(shapeKinds) as Preset[]
/** In small letters, each word with a space before it. */
const plain = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim()}`
/** The shapes whose name, group or other names have all these words, in this language or in English. Best ones first. */
export function shapesLike(text: string): readonly Preset[] {
  const words = plain(text).trim().split(' ').filter(Boolean)
  const said = text.trim().toLowerCase(),
    isForeign = said !== '' && language() !== 'en'
  const isNamed = (preset: Preset): boolean => isForeign && nameIn(shapeKinds[preset].says).toLowerCase().includes(said)
  if (words.length === 0) return isForeign ? presets.filter(isNamed) : presets
  const rank = (preset: Preset): number => {
    const { says, group, words: also = '' }: ShapeKind = shapeKinds[preset],
      name = plain(says),
      named = `${name} ${also}`,
      has = (all: string) => words.every((word) => all.includes(` ${word}`))
    if (name === ` ${words.join(' ')}` || isNamed(preset)) return 0
    if (has(name)) return name.startsWith(` ${words[0]}`) ? 1 : 2
    return has(named) ? 3 : has(`${named} ${group.toLowerCase()}`) ? 4 : Infinity
  }
  return presets
    .map((preset) => ({ preset, rank: rank(preset) }))
    .filter(({ rank }) => rank < Infinity)
    .sort((a, b) => a.rank - b.rank)
    .map(({ preset }) => preset)
}

export function ShapeIcon({ preset }: { readonly preset: Preset }): ReactNode {
  if (preset === 'text') return <Icon name="textColour" />
  const { outlines } = shapeIn({ preset }, 20, 16, 1.2)
  return (
    <svg className="ao-shape-icon" viewBox="0 0 20 16" aria-hidden="true">
      {preset === 'section' ? (
        <path d="M1 1h9M1 4.500h18v11h-18z" />
      ) : (
        outlines.map(({ d, stroke }, i) => (stroke ? <path key={i} d={d} /> : null))
      )}
    </svg>
  )
}
interface Input {
  readonly onPick: (preset: Preset) => void
  /** The shape of what is chosen, when the picker changes it. */
  readonly current?: Preset | undefined
  /** Leaves out the shapes that a page does not want. */
  readonly has?: (preset: Preset) => boolean
}
/** A button that opens all the shapes. */
export function ShapePicker({ onPick, current, has }: Input): ReactNode {
  const [isOpen, setOpen] = useState(false)
  return (
    <div
      className="ao-shapes"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return
        event.stopPropagation()
        setOpen(false)
      }}
    >
      <button
        type="button"
        className="ao-press"
        aria-label={
          current === undefined
            ? phrase('Shapes')
            : phrase('Shape: {shape}', { shape: nameIn(shapeKinds[current].says) })
        }
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        {current === undefined ? <Icon name="shape" /> : <ShapeIcon preset={current} />}
        {current === undefined ? phrase('Shapes') : nameIn(shapeKinds[current].says)}
      </button>
      {isOpen ? (
        <ShapeList
          isOpened
          current={current}
          {...(has && { has })}
          onPick={(preset) => {
            setOpen(false)
            onPick(preset)
          }}
        />
      ) : null}
    </div>
  )
}
/** In a row, as the style sheet has it. */
const across = 6
/** The arrow keys go from shape to shape, and from the search to the first one and back. */
function walkShapes(event: KeyboardEvent<HTMLElement>): void {
  const { key, currentTarget: list, target } = event,
    isSearch = target instanceof HTMLInputElement,
    by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[key]
  if (key === 'Escape' || key === 'Tab') return
  event.stopPropagation()
  if (by === undefined || event.nativeEvent.isComposing || (isSearch && key !== 'ArrowDown')) return
  const shapes = [...list.querySelectorAll('button')],
    now = shapes.findIndex((one) => one === target),
    to = isSearch ? 0 : now + by
  event.preventDefault()
  if (to < 0) list.querySelector('input')?.focus()
  else shapes[Math.min(to, shapes.length - 1)]?.focus()
}
/** All the shapes, small, in their groups, with a search. */
export function ShapeList({ onPick, current, has, isOpened }: Input & { readonly isOpened?: boolean }): ReactNode {
  const [text, setText] = useState(''),
    isHere = (preset: Preset) => has?.(preset) !== false,
    found = shapesLike(text).filter(isHere),
    isSearched = text.trim() !== ''
  const one = (preset: Preset) => (
    <button
      key={preset}
      type="button"
      className="ao-press"
      title={nameIn(shapeKinds[preset].says)}
      aria-label={nameIn(shapeKinds[preset].says)}
      aria-pressed={preset === current}
      onClick={() => onPick(preset)}
    >
      <ShapeIcon preset={preset} />
    </button>
  )
  return (
    <div className="ao-shapes-all" role="group" aria-label={phrase('Shapes')} tabIndex={-1} onKeyDown={walkShapes}>
      <input
        type="search"
        className="ao-input"
        autoFocus={isOpened === true}
        aria-label={phrase('Find a shape')}
        placeholder={phrase('Find a shape')}
        value={text}
        // A press in the menu around it would close that.
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !isSearched) return
          event.preventDefault()
          // A press, so that the menu around it closes.
          event.currentTarget.parentElement?.querySelector('button')?.click()
        }}
      />
      {isSearched ? (
        <div role="group" aria-label={phrase('Found shapes')}>
          {found.map(one)}
        </div>
      ) : (
        shapeGroups.map((group) => (
          <div key={group} role="group" aria-label={nameIn(group)}>
            <p className="ao-panel-title">{nameIn(group)}</p>
            {presets.filter((preset) => shapeKinds[preset].group === group && isHere(preset)).map(one)}
          </div>
        ))
      )}
      <p className="ao-quiet" role="status">
        {!isSearched
          ? ''
          : found.length === 0
            ? phrase('No shape has this name')
            : phrase('{count} found. Enter takes {shape}|{count} found. Enter takes {shape}', {
                count: found.length,
                shape: nameIn(shapeKinds[found[0] ?? 'rect'].says),
              })}
      </p>
    </div>
  )
}
