import { cssFont, fontNames, type Theme, themeProblem, usualLook } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Command } from './frame-properties.tsx'

type Written = Exclude<Extract<Command, { edit: 'setTheme' }>['theme'], string | null>
type Own = Omit<Written, 'name'> & { readonly name: string }
const parts = perLanguage(
  () =>
    ({
      text: phrase('Text'),
      shape: phrase('Shapes'),
      paper: phrase('Paper (boxes, cards)'),
      note: phrase('Notes'),
      line: phrase('Lines and borders'),
    }) as const,
)
const names = Object.keys(parts) as (keyof typeof parts)[]
const usual: Own = {
  name: 'My colours',
  text: usualLook('rect').colour,
  shape: usualLook('ellipse').fill,
  paper: usualLook('rect').fill,
  note: usualLook('note').fill,
  line: '#44566c',
}

interface Input {
  /** What the board has now, to begin with. */
  readonly theme: Theme | undefined
  readonly use: (theme: Own) => void
}
/** Colours of a person's own for the whole board. What nobody could read is said at once, and is not used. */
export function OwnTheme({ theme, use }: Input): ReactNode {
  const [own, change] = useState<Own>(() => (theme === undefined ? usual : { ...theme, name: usual.name })),
    problem = themeProblem(own)
  const { text, line, font } = own
  return (
    <form
      className="ao-own-theme"
      aria-label={phrase('Your own colours')}
      onSubmit={(event) => {
        event.preventDefault()
        if (problem === undefined) use({ ...own, name: own.name.trim() || usual.name })
      }}
    >
      <label>
        {phrase('Name')}
        <input
          className="ao-input"
          maxLength={40}
          value={own.name}
          onChange={(event) => change({ ...own, name: event.currentTarget.value })}
        />
      </label>
      {names.map((name) => (
        <label key={name}>
          {parts[name]}
          <input
            type="color"
            className="ao-colour"
            data-own
            value={own[name]}
            onChange={(event) => change({ ...own, [name]: event.currentTarget.value })}
          />
        </label>
      ))}
      <label>
        {phrase('Font')}
        <select
          className="ao-input"
          value={font ?? ''}
          onChange={(event) => {
            const { font: _font, ...rest } = own,
              picked = fontNames.find((one) => one === event.currentTarget.value)
            change(picked === undefined ? rest : { ...rest, font: picked })
          }}
        >
          <option value="">{phrase('As it is')}</option>
          {fontNames.map((one) => (
            <option key={one}>{one}</option>
          ))}
        </select>
      </label>
      <div className="ao-own-theme-sample" aria-hidden="true" style={{ color: text, fontFamily: cssFont(own) }}>
        {(['shape', 'paper', 'note'] as const).map((name) => (
          <span key={name} style={{ background: own[name], borderColor: line }}>
            Abc
          </span>
        ))}
      </div>
      <p role="status">{problem}</p>
      <button type="submit" className="ao-press" data-look="main" disabled={problem !== undefined}>
        {phrase('Use these colours')}
      </button>
    </form>
  )
}
