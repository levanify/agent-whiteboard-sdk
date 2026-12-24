import { type ShapeKind, shapeKinds } from '@agent-whiteboard/engine'
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react'
import { Icon } from '../controls/icon.tsx'
import { phrase } from '../language/phrase.ts'
import type { Action, ActionId } from './actions.ts'
import { shownKeys } from './keys.ts'

/** Something to choose by its name. */
export interface Choice extends Pick<Action, 'says' | 'run' | 'off' | 'icon' | 'keys'> {
  readonly id: string
}
/** What other whiteboards call the same, for somebody who comes from one. */
const otherNames: Readonly<Record<string, string>> = {
  across: 'distribute spread horizontal',
  down: 'distribute spread vertical',
  tidy: 'arrange clean up auto layout',
  centre: 'center horizontal',
  middle: 'center vertical',
  note: 'sticky',
  box: 'shape rectangle square',
  section: 'frame',
  line: 'connector',
  draw: 'pen pencil freehand',
  erase: 'eraser rubber',
  hand: 'pan',
  fit: 'zoom to fit all screen',
  map: 'minimap overview',
  outline: 'layers list',
  front: 'layer order',
  back: 'layer order',
  copyStyle: 'format painter',
  pasteStyle: 'format painter',
  duplicate: 'copy clone',
  copyLink: 'share url',
  picture: 'image photo',
  taskCard: 'task',
  schedule: 'gantt timeline',
  diagram: 'mermaid',
  grid: 'snapping',
} satisfies Partial<Record<ActionId, string>>
const shapes: Readonly<Record<string, ShapeKind>> = shapeKinds
const alsoCalled = (id: string): string => otherNames[id] ?? shapes[id.replace(/^add /, '')]?.words ?? ''
/** What can be chosen now and has all these words in its name, the best ones first. */
export function matching<One extends Choice>(choices: readonly One[], text: string): readonly One[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean),
    whole = words.join(' ')
  const rank = (says: string): number =>
    says.startsWith(whole)
      ? 0
      : words.every((word) => ` ${says}`.includes(` ${word}`))
        ? 1
        : words.every((word) => says.includes(word))
          ? 2
          : 3
  return choices
    .filter((one) => one.id !== 'palette' && one.off !== true)
    .map((one) => ({ one, says: one.says.toLowerCase() }))
    .filter(({ one, says }) =>
      words.every((word) => says.includes(word) || ` ${alsoCalled(one.id)}`.includes(` ${word}`)),
    )
    .sort((a, b) => rank(a.says) - rank(b.says))
    .map(({ one }) => one)
}

const open = (dialog: HTMLDialogElement | null) => {
  if (dialog !== null && !dialog.open) dialog.showModal()
}
const keepInSight = (item: HTMLElement | null) => item?.scrollIntoView({ block: 'nearest' })
interface Input {
  /** What the choice is for, such as "Find an action". */
  readonly asks: string
  /** What there is to choose from, in one word. */
  readonly list: string
  /** Said when nothing has the name that was typed. */
  readonly none: string
  readonly choices: readonly Choice[]
  readonly close: () => void
}
/** A list to find something in by its name: what can be done now, or a frame or a line on the board. */
export function Palette({ asks, list: listed, none, choices, close }: Input): ReactNode {
  const [text, setText] = useState(''),
    [at, setAt] = useState(0),
    list = useId()
  const found = matching(choices, text),
    current = found[at]
  const run = (choice: Choice) => {
    close()
    choice.run()
  }
  const press = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') setAt(found.length === 0 ? 0 : (at + 1) % found.length)
    else if (event.key === 'ArrowUp') setAt(at === 0 ? Math.max(0, found.length - 1) : at - 1)
    else if (event.key === 'Enter') {
      if (current !== undefined) run(current)
    } else return
    event.preventDefault()
  }
  return (
    <dialog
      ref={open}
      className="ao-question ao-board-palette"
      aria-label={asks}
      onClose={close}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="ao-palette-top">
        <input
          autoFocus
          className="ao-input"
          role="combobox"
          aria-label={asks}
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={list}
          aria-activedescendant={current === undefined ? undefined : `${list}-${current.id}`}
          placeholder={asks}
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value)
            setAt(0)
          }}
          onKeyDown={press}
        />
        <button type="button" className="ao-press" onClick={close}>
          {phrase('Close')}
        </button>
      </div>
      <div id={list} role="listbox" aria-label={listed}>
        {found.map((choice, i) => (
          <button
            type="button"
            tabIndex={-1}
            key={choice.id}
            ref={i === at ? keepInSight : undefined}
            id={`${list}-${choice.id}`}
            role="option"
            aria-selected={i === at}
            onPointerMove={() => setAt(i)}
            onClick={() => run(choice)}
          >
            {choice.icon === undefined ? <span /> : <Icon name={choice.icon} />}
            {choice.says}
            {choice.keys?.[0] === undefined ? null : <kbd>{shownKeys(choice.keys[0])}</kbd>}
          </button>
        ))}
      </div>
      <p className="ao-quiet" role="status">
        {found.length === 0 ? none : ''}
      </p>
    </dialog>
  )
}
