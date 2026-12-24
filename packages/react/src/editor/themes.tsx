import { type BoardReader, type Theme, themeNames, themes, usualLook } from '@agent-whiteboard/engine'
import { type ReactNode, useRef, useState } from 'react'
import { nameIn, phrase } from '../language/phrase.ts'
import type { Controls } from './frame-properties.tsx'
import { OwnTheme } from './own-theme.tsx'

/** The colours of a board without a theme. */
const usual = [
  usualLook('ellipse').fill,
  usualLook('note').fill,
  usualLook('rect').fill,
  '#192738',
  usualLook('text').colour,
]
const samples = ({ shape, note, paper, line, text }: Theme) => [shape, note, paper, line, text]

interface Input extends Controls {
  readonly theme: BoardReader['theme']
  readonly revision: number
}
/** One press gives the whole board other colours and another font, and one undo takes them back. */
export function ThemeList({ theme, revision, can, send }: Input): ReactNode {
  const [isOpen, open] = useState(false),
    opener = useRef<HTMLButtonElement>(null)
  if (!can('setTheme')) return null
  const choices = [
    { key: null, name: phrase('Usual'), colours: usual },
    ...themeNames.map((key) => ({ key, name: themes[key].name, colours: samples(themes[key]) })),
  ]
  const known = choices.some(({ name }) => name === theme?.name)
  return (
    <div className="ao-panel-part ao-themes" role="group" aria-label={phrase('Theme of the board')}>
      <span>{phrase('Theme')}</span>
      <div>
        {choices.map(({ key, name, colours }) => {
          const isOn = theme === undefined ? key === null : theme.name === name
          return (
            <button
              key={name}
              type="button"
              className="ao-press"
              aria-pressed={isOn}
              onClick={() => {
                if (!isOn) send([{ edit: 'setTheme', theme: key }], `Theme: ${name}`, revision)
              }}
            >
              <span className="ao-theme-colours" aria-hidden="true">
                {colours.map((colour, i) => (
                  <i key={i} style={{ background: colour }} />
                ))}
              </span>
              {nameIn(name)}
            </button>
          )
        })}
      </div>
      {theme === undefined || known ? null : <p className="ao-quiet">{phrase('Now: {name}', { name: theme.name })}</p>}
      <button ref={opener} type="button" className="ao-press" aria-expanded={isOpen} onClick={() => open(!isOpen)}>
        {phrase('Your own colours')}
      </button>
      {isOpen ? (
        <OwnTheme
          theme={theme}
          use={(own) => {
            if (send([{ edit: 'setTheme', theme: own }], `Theme: ${own.name}`, revision)) {
              open(false)
              opener.current?.focus()
            }
          }}
        />
      ) : null}
      <p className="ao-quiet">{phrase('New things follow it. Colours that somebody chose stay.')}</p>
    </div>
  )
}
