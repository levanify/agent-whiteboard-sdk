import { borderOf, contentName, fontNames, paletteOf, plain, type StyleSet } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { colourName } from '../controls/colour-name.ts'
import { enterLeaves } from '../controls/enter-leaves.ts'
import { usePart } from '../controls/hooks/use-part.ts'
import { PickColour } from '../controls/pick-colour.tsx'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, nameWithin, perLanguage, phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { ShapePicker } from './shape-picker.tsx'
import { copyStyle, pasteStyle, styleClipboard } from './style-clipboard.ts'

export const fills = ['none', '#ffffff', '#ffe27a', '#ffc9b0', '#f9c5d8', '#d9ccf5', '#c4dcfb', '#bfe8d4', '#e4e7ec']
export const inks = ['#192738', '#5b6b7d', '#ffffff', '#c22f2f', '#b25e09', '#11734a', '#1f5eff', '#7a3ff2']
/** The main colour inside a table, a chart, a schedule, a card or a mind map. */
export const accents = ['#257de0', '#c22f2f', '#b25e09', '#11734a', '#0f6b7a', '#6a4ce2', '#a3357c', '#192738']
const dashNames = perLanguage(
  () =>
    ({
      solid: phrase('Solid'),
      dashed: phrase('Dashed'),
      dotted: phrase('Dotted'),
      none: phrase('No border'),
    }) as const,
)
const widths = [1, 2, 3, 4, 6, 8]

/** Hears the native change event, which comes once at the end. React's own comes at every step on the way. */
export const whenChanged = (done: (value: string) => void) => (field: HTMLInputElement | null) => {
  if (field === null) return undefined
  const go = () => done(field.value)
  field.addEventListener('change', go)
  return () => field.removeEventListener('change', go)
}
interface Colours {
  readonly says: string
  readonly value: string
  readonly choices: readonly string[]
  readonly pick: (colour: string) => void
}
export function Colours({ says, value, choices, pick }: Colours): ReactNode {
  const isOwn = !choices.includes(value)
  return (
    <div className="ao-look-row" role="group" aria-label={says}>
      <span>{says}</span>
      {choices.map((colour) => (
        <button
          key={colour}
          type="button"
          className="ao-colour"
          data-none={colour === 'none' ? '' : undefined}
          title={colour === 'none' ? phrase('No fill') : colourName(colour)}
          aria-label={colour === 'none' ? phrase('No fill') : `${says} ${colourName(colour)}`}
          aria-pressed={value === colour}
          style={colour === 'none' ? {} : { background: colour }}
          onClick={() => pick(colour)}
        />
      ))}
      <input
        key={value}
        type="color"
        className="ao-colour"
        data-own={isOwn}
        title={phrase('Another colour')}
        aria-label={phrase('Another colour for {what}', { what: nameWithin(says) })}
        defaultValue={value === 'none' ? '#ffffff' : value}
        ref={whenChanged(pick)}
      />
      <PickColour says={says} pick={pick} />
    </div>
  )
}
interface Typed {
  readonly says: string
  readonly value: string
  readonly hint?: string
  /** False if it was not taken, and then the field shows the old value again. */
  readonly set: (value: string) => boolean
}
/** A field that is done when the person leaves it or presses Enter. */
export function Typed({
  says,
  value,
  hint,
  set,
  ...more
}: Typed & { readonly inputMode?: 'decimal' | 'url' }): ReactNode {
  return (
    <input
      key={value}
      className="ao-input"
      aria-label={says}
      title={says}
      placeholder={hint}
      defaultValue={value}
      data-was={value}
      {...more}
      onBlur={(event) => {
        const field = event.currentTarget
        if (field.value.trim() !== value && !set(field.value.trim())) field.value = value
      }}
      onKeyDown={enterLeaves}
    />
  )
}
/** A link as people type it: example.com and ann@example.com are enough. */
export function wholeLink(typed: string): string | null {
  if (typed === '') return null
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed)) return typed
  return /^[^\s@/]+@[^\s@/]+$/.test(typed) ? `mailto:${typed}` : `https://${typed}`
}

interface Input extends Controls {
  /** What the controls change. They show the style of the first one. */
  readonly targets: readonly [WorldFrame, ...WorldFrame[]]
  readonly actor: string | undefined
  readonly revision: number
}
export function StyleControls({ targets, actor, revision, can, send }: Input): ReactNode {
  const [first] = targets,
    ids = targets.map(({ id }) => id),
    style = first.style ?? plain,
    border = borderOf(style)
  const held = usePart(styleClipboard, 'style', styleClipboard.held)
  const isCode = style.preset === 'code'
  const isDrawn = targets.every((frame) => frame.artwork === undefined),
    hasLabel = targets.every((frame) => frame.artwork === undefined && contentName(frame) === undefined),
    hasInside = targets.every(({ matrix, chart, calendar, branches, card }) =>
      [matrix, chart, calendar, branches, card].some((part) => part !== undefined),
    ),
    hasFont = isDrawn && targets.every((frame) => frame.formula === undefined),
    /** A formula has a colour, a size and a side, but letters of its own. */
    hasWords = targets.every(
      (frame) => frame.formula !== undefined || (frame.artwork === undefined && contentName(frame) === undefined),
    )
  const set = (parts: StyleSet, says: string): boolean =>
    send([{ edit: 'restyleFrames', ids, set: parts }], says, revision)
  const number = (says: string, value: number, message: string, change: (n: number) => StyleSet): ReactNode => (
    <Typed
      says={says}
      value={String(value)}
      inputMode="decimal"
      set={(typed) => typed !== '' && Number.isFinite(Number(typed)) && set(change(Number(typed)), message)}
    />
  )
  const fonts = (
    <select
      className="ao-input"
      aria-label={phrase('Font')}
      value={style.font ?? (isCode ? 'Courier New' : 'Arial')}
      onChange={(event) => {
        const font = fontNames.find((name) => name === event.currentTarget.value)
        if (font !== undefined) set({ font }, 'Change font')
      }}
    >
      {fontNames.map((name) => (
        <option key={name}>{name}</option>
      ))}
    </select>
  )
  const own = (owner: 'self' | 'clear', says: string): ReactNode => (
    <Press
      says={nameIn(says)}
      onPress={() => {
        const note = { width: first.width, height: first.height, owner }
        send([{ edit: 'styleFrame', id: first.id, ...style, note }], says, revision)
      }}
    />
  )
  return (
    <div className="ao-look" role="group" aria-label={phrase('Style')}>
      {hasLabel ? (
        <div className="ao-look-row">
          <span>{phrase('Shape')}</span>
          <ShapePicker
            current={style.outline === undefined ? style.preset : undefined}
            onPick={(to) => send([{ edit: 'convertFrames', ids, to }], 'Change shape', revision)}
          />
        </div>
      ) : null}
      {targets.every((frame) => frame.style?.preset === 'code') ? (
        <div className="ao-look-row">
          <span>{phrase('Code')}</span>
          <Typed
            says={phrase('Language')}
            hint={phrase('Language, such as python')}
            value={style.language ?? ''}
            set={(typed) => set({ language: typed === '' ? null : typed }, 'Change language')}
          />
        </div>
      ) : null}
      {isDrawn ? (
        <>
          <Colours
            says={phrase('Fill')}
            value={style.fill}
            choices={fills}
            pick={(fill) => set({ fill }, 'Change fill')}
          />
          <Colours
            says={phrase('Border')}
            value={border?.colour ?? 'none'}
            choices={inks}
            pick={(borderColour) =>
              set(border === undefined ? { borderColour, dash: 'solid' } : { borderColour }, 'Change border')
            }
          />
          <div className="ao-look-row">
            <span />
            <select
              className="ao-input"
              aria-label={phrase('Border line')}
              value={border?.dash ?? 'none'}
              onChange={(event) => {
                const dash = (['solid', 'dashed', 'dotted', 'none'] as const).find(
                  (d) => d === event.currentTarget.value,
                )
                if (dash !== undefined) set({ dash }, 'Change border')
              }}
            >
              {Object.entries(dashNames).map(([dash, says]) => (
                <option key={dash} value={dash}>
                  {says}
                </option>
              ))}
            </select>
            <select
              className="ao-input"
              aria-label={phrase('Border width')}
              disabled={border === undefined}
              value={border?.width ?? 1}
              onChange={(event) => set({ borderWidth: Number(event.currentTarget.value) }, 'Change border')}
            >
              {[...new Set([...widths, border?.width ?? 1])]
                .sort((a, b) => a - b)
                .map((width) => (
                  <option key={width} value={width}>
                    {width} px
                  </option>
                ))}
            </select>
          </div>
        </>
      ) : null}
      {hasInside ? (
        <Colours
          says={phrase('Accent')}
          value={paletteOf(style).accent}
          choices={accents}
          pick={(accent) => set({ accent }, 'Change colours inside')}
        />
      ) : null}
      {isDrawn && !hasWords ? (
        <>
          <Colours
            says={phrase('Text')}
            value={style.colour}
            choices={inks}
            pick={(colour) => set({ colour }, 'Change text')}
          />
          {hasFont ? (
            <div className="ao-look-row">
              <span />
              {fonts}
            </div>
          ) : null}
        </>
      ) : null}
      {hasWords ? (
        <>
          <Colours
            says={phrase('Text')}
            value={style.colour}
            choices={inks}
            pick={(colour) => set({ colour }, 'Change text')}
          />
          <div className="ao-look-row">
            <span />
            {hasLabel ? fonts : null}
            {number(phrase('Text size'), style.size, 'Change text size', (size) => ({ size }))}
          </div>
          {hasLabel ? (
            <div className="ao-look-row">
              <span />
              {(['bold', 'italic', 'underline', 'strike'] as const).map((name) => (
                <IconPress
                  key={name}
                  icon={name}
                  says={
                    {
                      bold: phrase('Bold'),
                      italic: phrase('Italic'),
                      underline: phrase('Underline'),
                      strike: phrase('Strikethrough'),
                    }[name]
                  }
                  on={style[name] ?? false}
                  onPress={() => set({ [name]: !(style[name] ?? false) }, 'Change text')}
                />
              ))}
              {(['bullets', 'numbers'] as const).map((list) => (
                <IconPress
                  key={list}
                  icon={list}
                  says={list === 'bullets' ? phrase('Bulleted list') : phrase('Numbered list')}
                  on={style.list === list}
                  onPress={() => set({ list: style.list === list ? null : list }, 'Change list')}
                />
              ))}
            </div>
          ) : null}
          <div className="ao-look-row">
            <span />
            {(
              [
                ['left', 'alignLeft', phrase('Left')],
                ['center', 'alignCentre', phrase('Centre')],
                ['right', 'alignRight', phrase('Right')],
              ] as const
            ).map(([align, icon, says]) => (
              <IconPress
                key={align}
                icon={icon}
                says={says}
                on={(style.align ?? (style.preset === 'section' || isCode ? 'left' : 'center')) === align}
                onPress={() => set({ align }, 'Align text')}
              />
            ))}
            {style.preset === 'section'
              ? null
              : (
                  [
                    ['top', phrase('Top')],
                    ['middle', phrase('Middle')],
                    ['bottom', phrase('Bottom')],
                  ] as const
                ).map(([verticalAlign, says]) => (
                  <IconPress
                    key={verticalAlign}
                    icon={verticalAlign}
                    says={says}
                    on={(style.verticalAlign ?? (isCode ? 'top' : 'middle')) === verticalAlign}
                    onPress={() => set({ verticalAlign }, 'Align text')}
                  />
                ))}
          </div>
        </>
      ) : null}
      <label className="ao-look-row">
        <span>{phrase('Opacity')}</span>
        <input
          key={style.opacity ?? 1}
          type="range"
          min={0}
          max={100}
          step={5}
          aria-label={phrase('Opacity')}
          defaultValue={(style.opacity ?? 1) * 100}
          ref={whenChanged((value) => set({ opacity: Number(value) / 100 }, 'Change opacity'))}
        />
      </label>
      {targets.length === 1 && can('linkFrame') ? (
        <div className="ao-look-row">
          <span>{phrase('Link')}</span>
          <Typed
            says={phrase('Link')}
            hint="https://"
            value={first.link ?? ''}
            inputMode="url"
            set={(typed) =>
              send([{ edit: 'linkFrame', id: first.id, link: wholeLink(typed) }], 'Change link', revision)
            }
          />
        </div>
      ) : null}
      <div className="ao-look-row">
        <Press says={phrase('Copy style')} onPress={() => styleClipboard.keep(copyStyle(first))} />
        <Press
          says={phrase('Paste style')}
          off={held === undefined}
          onPress={() => {
            if (held !== undefined) send(pasteStyle(held, ids), 'Paste style', revision)
          }}
        />
        {targets.length > 1 || style.preset !== 'note' || !hasLabel
          ? null
          : first.noteOwner === undefined
            ? own('self', 'Assign to me')
            : first.noteOwner === actor
              ? own('clear', 'Release mine')
              : null}
      </div>
    </div>
  )
}
