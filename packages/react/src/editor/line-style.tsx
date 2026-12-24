import { type Connector, dashes, flows, heads, lines, lookOf, wordsOnLine } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { colourName } from '../controls/colour-name.ts'
import { PickColour } from '../controls/pick-colour.tsx'
import { IconPress } from '../controls/press.tsx'
import { nameWithin, perLanguage, phrase } from '../language/phrase.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { LineLabels } from './line-labels.tsx'
import { whenChanged } from './style-controls.tsx'

type Look = ReturnType<typeof lookOf>
const colours = ['#192738', '#7a8699', '#d92d20', '#e8590c', '#11734a', '#1f5eff', '#7a3ff2']
const widths = [1, 2, 4, 8]
const dashNames: Readonly<Record<Look['dash'], string>> = perLanguage(() => ({
  solid: phrase('Solid'),
  dashed: phrase('Dashed'),
  dotted: phrase('Dotted'),
  dashDot: phrase('Dashes and dots'),
}))
const dashLooks: Readonly<Record<Look['dash'], string | undefined>> = {
  solid: undefined,
  dashed: '5 4',
  dotted: '0 4',
  dashDot: '5 4 0 4',
}
const lineNames: Readonly<Record<Look['line'], string>> = perLanguage(() => ({
  straight: phrase('Straight'),
  elbow: phrase('Elbow'),
  curved: phrase('Curved'),
}))
const lineShapes: Readonly<Record<Look['line'], string>> = {
  straight: 'M3 13L21 3',
  elbow: 'M3 13H12V3H21',
  curved: 'M3 13C14 13 10 3 21 3',
}
const headNames: Readonly<Record<Look['toHead'], string>> = perLanguage(() => ({
  none: phrase('None'),
  arrow: phrase('Arrow'),
  triangle: phrase('Triangle'),
  triangleOpen: phrase('Open triangle'),
  circle: phrase('Circle'),
  circleOpen: phrase('Open circle'),
  diamond: phrase('Diamond'),
  diamondOpen: phrase('Open diamond'),
  bar: phrase('Bar'),
  bars: phrase('Two bars'),
  cross: phrase('Cross'),
  one: phrase('One'),
  many: phrase('Many'),
  zeroOrOne: phrase('Zero or one'),
  oneOrMany: phrase('One or many'),
  zeroOrMany: phrase('Zero or many'),
}))
const flowNames: Readonly<Record<(typeof flows)[number], string>> = perLanguage(() => ({
  slow: phrase('Slow'),
  medium: phrase('Medium'),
  fast: phrase('Fast'),
}))
/** The first colour behind a label, when somebody asks for one. */
const firstFill = '#ffec99'
const labelSizes = [10, 13, 16, 20, 28, 40]

interface Sample {
  readonly says: string
  readonly on: boolean
  readonly d?: string
  readonly width?: number
  readonly dash?: string | undefined
  readonly press: () => void
}
/** A button that shows the line it makes. */
function LineSample({ says, on, d, width, dash, press }: Sample): ReactNode {
  return (
    <button type="button" className="ao-press" title={says} aria-label={says} aria-pressed={on} onClick={press}>
      <svg width={24} height={16} viewBox="0 0 24 16" aria-hidden="true">
        <path
          d={d ?? 'M3 8H21'}
          fill="none"
          stroke="currentColor"
          strokeWidth={width ?? 1.75}
          strokeDasharray={dash}
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}
interface Palette {
  readonly says: string
  readonly value: string
  readonly offered?: readonly string[]
  readonly pick: (colour: string) => void
}
function Colours({ says, value, offered, pick }: Palette): ReactNode {
  return (
    <div className="ao-sides" role="group" aria-label={says}>
      {offered?.map((colour) => (
        <button
          key={colour}
          type="button"
          className="ao-colour"
          title={colourName(colour)}
          aria-label={`${says} ${colourName(colour)}`}
          aria-pressed={value === colour}
          style={{ background: colour }}
          onClick={() => pick(colour)}
        />
      ))}
      <input
        key={value}
        type="color"
        className="ao-colour"
        title={phrase('Another colour')}
        aria-label={phrase('Another {what}', { what: nameWithin(says) })}
        defaultValue={value}
        // React tells of every colour passed on the way. The browser's own event tells of the one that was chosen.
        ref={(field) => {
          const chosen = () => field !== null && field.value !== value && pick(field.value)
          field?.addEventListener('change', chosen)
          return () => field?.removeEventListener('change', chosen)
        }}
      />
      <PickColour says={says} pick={pick} />
    </div>
  )
}

interface Input extends Pick<Controls, 'send'> {
  readonly edges: readonly [Connector, ...Connector[]]
  readonly revision: number
}
/** The look of one connector, or of several at once. It shows how the first of them looks. */
export function LineStyle({ edges, send, revision }: Input): ReactNode {
  const [edge] = edges,
    look = lookOf(edge),
    isOne = edges.length === 1
  const style = (
    change: Omit<Extract<Command, { edit: 'styleConnectors' }>, 'edit' | 'ids'>,
    says = isOne ? 'Style a line' : 'Style lines',
  ) => send([{ edit: 'styleConnectors', ids: edges.map(({ id }) => id), ...change }], says, revision)
  const head = (says: string, end: 'fromHead' | 'toHead') => (
    <label className="ao-field">
      {says}
      <select
        className="ao-input"
        value={look[end]}
        onChange={(event) => {
          const next = heads.find((one) => one === event.currentTarget.value)
          if (next !== undefined) style({ [end]: next })
        }}
      >
        {heads.map((one) => (
          <option key={one} value={one}>
            {headNames[one]}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <div className="ao-panel-part" role="group" aria-label={phrase('Line style')}>
      <Colours
        says={phrase('Line colour')}
        value={look.colour}
        offered={colours}
        pick={(colour) => style({ colour })}
      />
      <div className="ao-line-samples">
        {lines.map((line) => (
          <LineSample
            key={line}
            says={lineNames[line]}
            on={look.line === line}
            d={lineShapes[line]}
            press={() => style({ line })}
          />
        ))}
        {dashes.map((dash) => (
          <LineSample
            key={dash}
            says={dashNames[dash]}
            on={look.dash === dash}
            dash={dashLooks[dash]}
            press={() => style({ dash })}
          />
        ))}
        {widths.map((width) => (
          <LineSample
            key={width}
            says={phrase('Width {width}', { width })}
            on={look.width === width}
            width={width}
            press={() => style({ width })}
          />
        ))}
      </div>
      {edges.every((one) => one.semantic === undefined) ? (
        <div className="ao-line-heads">
          {head(phrase('Start'), 'fromHead')}
          <IconPress
            icon="swap"
            says={phrase('Turn the line round')}
            onPress={() =>
              send(
                [{ edit: 'turnConnectors', ids: edges.map(({ id }) => id) }],
                isOne ? 'Turn a line round' : 'Turn lines round',
                revision,
              )
            }
          />
          {head(phrase('End@line'), 'toHead')}
        </div>
      ) : null}
      <label className="ao-look-row">
        <span>{phrase('Opacity')}</span>
        <input
          key={look.opacity}
          type="range"
          min={5}
          max={100}
          step={5}
          aria-label={phrase('Opacity of the line')}
          defaultValue={look.opacity * 100}
          ref={whenChanged((value) => style({ opacity: Number(value) / 100 }, 'Change opacity'))}
        />
      </label>
      <label className="ao-field">
        {phrase('Moving dots')}
        <select
          className="ao-input"
          value={look.flow ?? 'off'}
          onChange={(event) => {
            const flow = flows.find((one) => one === event.currentTarget.value) ?? null
            style({ flow }, flow === null ? 'Stop the dots on a line' : 'Move dots along a line')
          }}
        >
          <option value="off">{phrase('Off')}</option>
          {flows.map((flow) => (
            <option key={flow} value={flow}>
              {flowNames[flow]}
            </option>
          ))}
        </select>
      </label>
      {isOne ? <LineLabels edge={edge} send={send} revision={revision} /> : null}
      {edges.every((one) => wordsOnLine(one).length === 0) ? null : (
        <>
          <div className="ao-row">
            <select
              className="ao-input"
              aria-label={phrase('Label size')}
              value={look.labelSize}
              onChange={(event) => style({ labelSize: Number(event.currentTarget.value) })}
            >
              {[...new Set([...labelSizes, look.labelSize])]
                .sort((a, b) => a - b)
                .map((size) => (
                  <option key={size} value={size}>
                    {phrase('Text {size}', { size })}
                  </option>
                ))}
            </select>
            <Colours
              says={phrase('Label colour')}
              value={look.labelColour}
              pick={(labelColour) => style({ labelColour })}
            />
          </div>
          <div className="ao-row">
            <select
              className="ao-input"
              aria-label={phrase('Behind the label')}
              value={look.labelFill === undefined ? 'board' : look.labelFill === 'none' ? 'none' : 'colour'}
              onChange={(event) => {
                const { value } = event.currentTarget
                style({ labelFill: value === 'board' ? null : value === 'none' ? 'none' : firstFill })
              }}
            >
              <option value="board">{phrase('Board behind it')}</option>
              <option value="colour">{phrase('Colour behind it')}</option>
              <option value="none">{phrase('Nothing behind it')}</option>
            </select>
            {look.labelFill === undefined || look.labelFill === 'none' ? null : (
              <Colours
                says={phrase('Label background')}
                value={look.labelFill}
                pick={(labelFill) => style({ labelFill })}
              />
            )}
          </div>
        </>
      )}
    </div>
  )
}
