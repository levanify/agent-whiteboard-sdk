import {
  type BoardReader,
  type Box,
  type FileView,
  type Found,
  find,
  isRefusal,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, perLanguage, phrase } from '../language/phrase.ts'
import { foldsAbove } from './branch-steps.ts'
import { turnedBy } from './chosen.ts'
import type { Controls } from './frame-properties.tsx'

const kinds: Readonly<Record<Found['kind'], string>> = perLanguage(() => ({
  label: phrase('Label'),
  heading: phrase('Table heading'),
  cell: phrase('Table cell'),
  branch: phrase('Mind map'),
  task: phrase('Schedule'),
  comment: phrase('Comment'),
  connector: phrase('Connector'),
  link: phrase('Link'),
  address: phrase('Link card'),
  picture: phrase('What the picture shows'),
  alt: phrase('Description'),
  description: phrase('Card'),
  person: phrase('Person on a card'),
  status: phrase('Status of a card'),
  title: phrase('Chart title'),
  tag: phrase('Tag'),
  formula: phrase('Formula'),
}))
/** Takes the view and not its reader, which stays the same object when the board changes. */
const foundOn = (
  view: FileView<BoardReader>,
  text: string,
  matchCase: boolean,
  open: ReadonlySet<string>,
): readonly Found[] => find(view.reader, { text, matchCase, open })
/** The folded branches of a mind map that have to be open for this to be seen, with those that are open. */
function opening({ reader }: FileView<BoardReader>, { key, on, folded }: Found, open: ReadonlySet<string>) {
  const branches = [...reader.frames.values()].find(({ id }) => id === on)?.branches
  if (folded === undefined || branches === undefined) return open
  return new Set([...open, ...foldsAbove(branches, key.slice(on.length + 1)).map((id) => `${on}/${id}`)])
}

/** What replacing did, and what it left as it was. */
export function replacedIn(found: readonly Found[]): string {
  const kept = found.filter(({ keeps }) => keeps !== undefined),
    whys = [...new Set(kept.map(({ keeps = '' }) => nameIn(keeps)))].join(', ')
  const count = found.length - kept.length
  if (kept.length === 0) return phrase('Replaced in {count} place|Replaced in {count} places', { count })
  return phrase('{done}, and left {left} alone: {whys}', {
    done: phrase('Replaced in {count} place|Replaced in {count} places', { count }),
    left: phrase('{count} place|{count} places', { count: kept.length }),
    whys,
  })
}

/** Where the words are on the board, with the turn of their frame. */
export function placeOf({ box, turn }: Pick<Found, 'box' | 'turn'>): Box {
  if (turn === undefined) return box
  const { x, y } = turnedBy({ x: box.x + box.width / 2 - turn.x, y: box.y + box.height / 2 - turn.y }, turn.degrees)
  return { ...box, x: turn.x + x - box.width / 2, y: turn.y + y - box.height / 2 }
}
/** The one to go to once this one is replaced: the next that can be, from the top again after the last. */
export function afterReplacing(found: readonly Found[], at: number, now: readonly Found[]): Found | undefined {
  const next = [...found.slice(at + 1), ...found.slice(0, at)].filter(({ keeps }) => keeps === undefined)
  for (const { key } of next) {
    const still = now.find((one) => one.key === key)
    if (still !== undefined) return still
  }
  return now[0]
}

interface Input extends Controls {
  readonly view: FileView<BoardReader>
  readonly viewport: Viewport
  readonly look: (box: Box) => void
  readonly open: ReadonlySet<string>
  readonly unfold: (open: ReadonlySet<string>) => void
  readonly select: (id: string | undefined) => void
  readonly close: () => void
}
export function FindBar({ view, viewport, can, send, look, open, unfold, select, close }: Input): ReactNode {
  const [text, write] = useState(''),
    [matchCase, match] = useState(false),
    [by, writeBy] = useState(''),
    // The one that is shown keeps its place in the list by name, also when the board changes.
    [key, setKey] = useState<string>(),
    [said, say] = useState<string>()
  const found = foundOn(view, text, matchCase, open),
    at = found.findIndex((one) => one.key === key),
    current = found[at]
  const go = (one: Found | undefined, words = text, isCase = matchCase): void => {
    setKey(one?.key)
    say(undefined)
    if (one === undefined) return
    const now = opening(view, one, open)
    if (now !== open) unfold(now)
    // It has a place of its own only once it is unfolded.
    look(placeOf(now === open ? one : (foundOn(view, words, isCase, now).find(({ key }) => key === one.key) ?? one)))
    // A comment on the board itself is on nothing that can be chosen.
    select(one.on.startsWith('m_') ? undefined : one.on)
  }
  const search = (next: string, nextCase: boolean): void => {
    write(next)
    match(nextCase)
    const list = foundOn(view, next, nextCase, open)
    go(list.find((one) => one.key === key) ?? list[0], next, nextCase)
  }
  const step = (by: 1 | -1): void => go(found.at(at < 0 ? 0 : (at + by) % found.length))
  const changeable = found.filter((one) => one.keeps === undefined)
  const says = `Replace "${text.slice(0, 40)}"`
  const replaceAll = (): void => {
    if (send([{ edit: 'replaceText', find: text, by, matchCase }], says)) say(replacedIn(found))
  }
  const replaceOne = (): void => {
    if (current === undefined) return
    if (!send([{ edit: 'replaceText', find: text, by, matchCase, at: current.key }], says)) return
    go(afterReplacing(found, at, foundOn(view, text, matchCase, open)))
    say(replacedIn([current]))
  }
  return (
    <>
      <Marks found={found} current={current} viewport={viewport} />
      <search className="ao-find" aria-label={phrase('Find on the board')}>
        <div className="ao-row">
          <input
            autoFocus
            id="ao-find"
            className="ao-input"
            type="text"
            aria-label={phrase('Find')}
            placeholder={phrase('Find on the board')}
            maxLength={500}
            value={text}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => search(event.currentTarget.value, matchCase)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') step(event.shiftKey ? -1 : 1)
              else if (event.key === 'Escape') close()
              else return
              event.preventDefault()
              event.stopPropagation()
            }}
          />
          <output aria-live="polite">
            {text === ''
              ? ''
              : found.length === 0
                ? phrase('None')
                : phrase('{max} of {found}', { max: Math.max(at, 0) + 1, found: found.length })}
          </output>
          <IconPress icon="up" says={phrase('Previous')} off={found.length === 0} onPress={() => step(-1)} />
          <IconPress icon="down" says={phrase('Next')} off={found.length === 0} onPress={() => step(1)} />
          <button
            type="button"
            className="ao-press"
            title={phrase('Match capital letters')}
            aria-label={phrase('Match capital letters')}
            aria-pressed={matchCase}
            onClick={() => search(text, !matchCase)}
          >
            Aa
          </button>
          <IconPress icon="close" says={phrase('Close')} onPress={close} />
        </div>
        {can('replaceText') ? (
          <div className="ao-row">
            <input
              className="ao-input"
              type="text"
              aria-label={phrase('Replace with')}
              placeholder={phrase('Replace with')}
              maxLength={2000}
              value={by}
              onChange={(event) => writeBy(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                if (current?.keeps === undefined) replaceOne()
              }}
            />
            <Press
              says={phrase('Replace')}
              look="plain"
              off={current === undefined || current.keeps !== undefined}
              onPress={replaceOne}
            />
            <Press says={phrase('Replace all')} look="plain" off={changeable.length === 0} onPress={replaceAll} />
          </div>
        ) : null}
        <p className="ao-quiet" role="status" hidden={current === undefined}>
          {current === undefined ? '' : `${kinds[current.kind]}: ${current.text.slice(0, 120)}`}
          {current?.keeps === undefined || !can('replaceText')
            ? ''
            : phrase('. {why}, so replacing skips it.', { why: nameIn(current.keeps) })}
        </p>
        <p role="status" hidden={said === undefined}>
          {said}
        </p>
      </search>
    </>
  )
}

function Marks({
  found,
  current,
  viewport,
}: {
  readonly found: readonly Found[]
  readonly current: Found | undefined
  readonly viewport: Viewport
}): ReactNode {
  const { left, top, right, bottom } = viewport.region,
    { zoom } = viewport.camera
  const isNear = (one: Found): boolean => {
    const { x, y, width, height } = placeOf(one),
      // However it is turned, it reaches no further than this from its middle.
      reach = one.turn === undefined ? 0 : Math.hypot(width, height) / 2
    return x - reach < right && x + width + reach > left && y - reach < bottom && y + height + reach > top
  }
  return found
    .filter(isNear)
    .slice(0, 500)
    .map((one) => {
      const { x, y, width, height } = placeOf(one),
        at = viewport.project({ space: 'world', x, y })
      return isRefusal(at) ? null : (
        <span
          key={one.key}
          className="ao-found"
          data-current={one === current ? 'yes' : undefined}
          style={{
            left: at.x,
            top: at.y,
            width: width * zoom,
            height: height * zoom,
            transform: one.turn && `rotate(${one.turn.degrees}deg)`,
          }}
        />
      )
    })
}
