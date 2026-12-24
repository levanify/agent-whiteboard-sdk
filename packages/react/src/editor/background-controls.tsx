import { type BoardReader, isDeep, type Pattern } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { colourName, englishName } from '../controls/colour-name.ts'
import { nameIn, phrase } from '../language/phrase.ts'
import type { Controls } from './frame-properties.tsx'
import { whenChanged } from './style-controls.tsx'

/** All light, since lines and words keep their colours, and most of those are dark. */
const colours = ['#ffffff', '#fbf7ec', '#eef5fd', '#eef7f0', '#fdf0f3', '#f3f0fb', '#e6e9ee', '#d3dbe6']
const patterns: readonly (readonly [pattern: Pattern | null, says: string])[] = [
  [null, 'Usual'],
  ['plain', 'Plain'],
  ['dots', 'Dots'],
  ['lines', 'Lines'],
  ['squares', 'Squares'],
]
interface Input extends Controls {
  readonly background: BoardReader['background']
  readonly revision: number
}
/** The colour and the pattern of the board itself, for everybody. */
export function BackgroundControls({ background, revision, can, send }: Input): ReactNode {
  if (!can('setBackground')) return null
  const { colour, pattern } = background ?? {},
    isOwn = colour !== undefined && !colours.includes(colour)
  const paint = (next: string | null) => {
    if (next !== (colour ?? null))
      send(
        [{ edit: 'setBackground', colour: next }],
        `Background: ${next === null ? 'usual' : englishName(next)}`,
        revision,
      )
  }
  return (
    <div className="ao-panel-part ao-look ao-ground" role="group" aria-label={phrase('Background of the board')}>
      <span>{phrase('Background')}</span>
      <div className="ao-look-row" role="group" aria-label={phrase('Colour of the background')}>
        <button
          type="button"
          className="ao-colour"
          title={phrase('Usual')}
          aria-label={phrase('Usual background')}
          aria-pressed={colour === undefined}
          onClick={() => paint(null)}
        />
        {colours.map((one) => (
          <button
            key={one}
            type="button"
            className="ao-colour"
            title={colourName(one)}
            aria-label={phrase('Background {one}', { one: colourName(one) })}
            aria-pressed={colour === one}
            style={{ background: one }}
            onClick={() => paint(one)}
          />
        ))}
        <input
          key={colour}
          type="color"
          className="ao-colour"
          data-own={isOwn}
          title={phrase('Another colour')}
          aria-label={phrase('Another colour for the background')}
          defaultValue={colour ?? '#ffffff'}
          ref={whenChanged(paint)}
        />
      </div>
      <label className="ao-look-row">
        <span>{phrase('Pattern')}</span>
        <select
          className="ao-input"
          value={pattern ?? ''}
          onChange={({ currentTarget: { value } }) => {
            const [next, says] = patterns.find(([one]) => (one ?? '') === value) ?? [null, '']
            send([{ edit: 'setBackground', pattern: next }], `Background: ${says.toLowerCase()}`, revision)
          }}
        >
          {patterns.map(([one, says]) => (
            <option key={says} value={one ?? ''}>
              {nameIn(says)}
            </option>
          ))}
        </select>
      </label>
      <p className="ao-quiet">
        {colour !== undefined && isDeep(colour)
          ? phrase(
              'Everybody sees it, and it is in every export. Lines and words on it keep their colours, so give them light ones.',
            )
          : phrase('Everybody sees it, and it is in every export.')}
      </p>
    </div>
  )
}
