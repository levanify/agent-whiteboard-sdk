import type { ReactNode } from 'react'
import { colourName } from '../controls/colour-name.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, perLanguage, phrase } from '../language/phrase.ts'
import { BarMenu } from './bar-menu.tsx'
import type { Command, Controls } from './frame-properties.tsx'
import { whenChanged } from './style-controls.tsx'
import type { Table } from './table-range.ts'

type CellLook = NonNullable<Table['rows'][number]['looks']>[number]
const letters = ['#b42318', '#1c4fa8', '#0b6b3a', '#5b6b7d'] as const
const sizes = [10, 12, 14, 16, 18, 24, 32, 48] as const
const levels = perLanguage(
  () =>
    [
      ['top', 'topEdge', phrase('At the top')],
      ['middle', 'middleLine', phrase('In the middle@height')],
      ['bottom', 'bottomEdge', phrase('At the bottom')],
    ] as const,
)
type Look = Omit<Extract<Command, { edit: 'styleBoardCells' }>, 'edit' | 'id' | 'from' | 'to'>
type Part = Omit<Extract<Command, { edit: 'setBoardTable' }>, 'edit' | 'id'>

interface Input {
  readonly id: string
  readonly table: Table
  /** How the cell looks that is written in, or nothing if no cell is chosen. */
  readonly look: CellLook | undefined
  readonly hasCells: boolean
  /** Whether more than one column or row is chosen, which can then be made equal. */
  readonly many: { readonly rows: boolean; readonly columns: boolean }
  readonly styled: (look: Look) => void
  readonly send: Controls['send']
}
/** How the chosen cells and the whole table look, as far as it is not on the bar itself. */
export function CellLooks({ id, table, look, hasCells, many, styled, send }: Input): ReactNode {
  const size = look?.size ?? 12
  const whole = (part: Part, says: string) => send([{ edit: 'setBoardTable', id, ...part }], says)
  const line = Object.values(look?.lines ?? {}).find((one) => one?.startsWith('#')),
    colour = line === undefined ? {} : { borderColour: line }
  return (
    <BarMenu id={`${id}-looks`} icon="table" says={phrase('Looks')} whole={phrase('Looks of the table')}>
      {hasCells ? (
        <>
          <div className="ao-look-row" role="group" aria-label={phrase('Letters')}>
            <span>{phrase('Letters')}</span>
            <IconPress
              icon="italic"
              says={phrase('Italic')}
              on={look?.italic === true}
              onPress={() => styled({ italic: look?.italic !== true })}
            />
            <IconPress
              icon="underline"
              says={phrase('Underline')}
              on={look?.underline === true}
              onPress={() => styled({ underline: look?.underline !== true })}
            />
            <select
              className="ao-input"
              aria-label={phrase('Size of the letters')}
              value={size}
              onChange={(event) => styled({ size: Number(event.currentTarget.value) })}
            >
              {[...new Set<number>([...sizes, size])]
                .toSorted((a, b) => a - b)
                .map((one) => (
                  <option key={one} value={one}>
                    {one}
                  </option>
                ))}
            </select>
          </div>
          <div className="ao-look-row" role="group" aria-label={phrase('Colour of the letters')}>
            <span>{phrase('Colour')}</span>
            {letters.map((one) => (
              <button
                key={one}
                type="button"
                className="ao-colour"
                title={colourName(one)}
                aria-label={phrase('Letters {one}', { one: colourName(one) })}
                aria-pressed={look?.colour === one}
                style={{ background: one }}
                onClick={() => styled({ colour: look?.colour === one ? null : one })}
              />
            ))}
            <input
              key={look?.colour ?? ''}
              type="color"
              className="ao-colour"
              title={phrase('Another colour')}
              aria-label={phrase('Another colour for the letters')}
              defaultValue={look?.colour ?? '#192738'}
              ref={whenChanged((picked) => styled({ colour: picked }))}
            />
            <Press
              says={phrase('Usual')}
              whole={phrase('Usual colour of the letters')}
              onPress={() => styled({ colour: null })}
            />
          </div>
          <div className="ao-look-row" role="group" aria-label={phrase('Height of the text in the cell')}>
            <span>{phrase('Text')}</span>
            {levels.map(([level, icon, says]) => (
              <IconPress
                key={level}
                icon={icon}
                says={says}
                on={(look?.vertical ?? 'middle') === level}
                onPress={() => styled({ vertical: level })}
              />
            ))}
          </div>
          <div className="ao-look-row" role="group" aria-label={phrase('Borders')}>
            <span>{phrase('Borders')}</span>
            <Press
              says={phrase('All')}
              whole={phrase('Borders around all cells')}
              onPress={() => styled({ borders: 'all', ...colour })}
            />
            <Press
              says={phrase('Outer')}
              whole={phrase('A border around the chosen cells')}
              onPress={() => styled({ borders: 'outer', ...colour })}
            />
            <Press says={phrase('None')} whole={phrase('No borders')} onPress={() => styled({ borders: 'none' })} />
            <Press says={phrase('Usual')} whole={phrase('Usual borders')} onPress={() => styled({ borders: null })} />
          </div>
          <div className="ao-look-row">
            <span>{phrase('Border colour')}</span>
            <input
              key={line ?? ''}
              type="color"
              className="ao-colour"
              title={phrase('Border colour')}
              aria-label={phrase('All borders in another colour')}
              defaultValue={line ?? '#192738'}
              ref={whenChanged((picked) => styled({ borders: 'all', borderColour: picked }))}
            />
          </div>
          <div className="ao-look-row">
            <span>{phrase('Equal')}</span>
            <Press
              says={phrase('Widths')}
              whole={phrase('Make the chosen columns equally wide')}
              off={!many.columns}
              onPress={() => styled({ equalWidths: true })}
            />
            <Press
              says={phrase('Heights')}
              whole={phrase('Make the chosen rows equally high')}
              off={!many.rows}
              onPress={() => styled({ equalHeights: true })}
            />
          </div>
        </>
      ) : null}
      {(
        [
          ['headingColumn', 'First column as names'],
          ['footer', 'Last row as totals'],
          ['stripes', 'Stripes'],
        ] as const
      ).map(([part, says]) => (
        <label key={part} className="ao-look-check">
          <input
            type="checkbox"
            checked={table[part] === true}
            onChange={(event) => whole({ [part]: event.currentTarget.checked }, says)}
          />
          {nameIn(says)}
        </label>
      ))}
    </BarMenu>
  )
}
