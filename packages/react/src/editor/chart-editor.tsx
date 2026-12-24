import {
  chartIn,
  isRefusal,
  isScattered,
  isSingle,
  paletteOf,
  type plotKind,
  seriesOf,
  slicesOf,
  stacks,
  type Viewport,
} from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { CellField } from './cell-field.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { whenChanged } from './style-controls.tsx'

type Table = NonNullable<WorldFrame['matrix']>
type Kind = (typeof plotKind.options)[number]
const kinds: Readonly<Record<Kind, string>> = perLanguage(() => ({
  column: phrase('Column chart'),
  bar: phrase('Bar chart'),
  line: phrase('Line chart'),
  area: phrase('Area chart'),
  pie: phrase('Pie chart'),
  doughnut: phrase('Doughnut chart'),
  scatter: phrase('Scatter chart'),
  bubble: phrase('Bubble chart'),
  radar: phrase('Radar chart'),
  funnel: phrase('Funnel chart'),
  waterfall: phrase('Waterfall chart'),
}))
const isKind = (text: string): text is Kind => text in kinds

interface Input extends Controls {
  readonly frame: WorldFrame
  /** Where the numbers are: on this frame, or on the frame that the chart follows. */
  readonly table: Table
}
/** How the numbers of a table are drawn, one part at a time. */
export function ChartEditor({ frame, table, send }: Input): ReactNode {
  const { id } = frame,
    { columns, rows } = table,
    isOwn = frame.chart === undefined,
    plot = frame.chart?.plot ?? table.plot
  const set = (part: Omit<Extract<Command, { edit: 'setChart' }>, 'edit' | 'id'>) =>
    send([{ edit: 'setChart', id, ...part }], 'Change chart')
  const numbers = columns.filter((_, at) => rows.some((row) => typeof row.cells[at] === 'number'))
  const shown: readonly string[] = plot === undefined ? [] : seriesOf(plot),
    // One series only, and for round charts a colour for each slice.
    isOne = plot !== undefined && isSingle(plot.kind),
    isRound = plot?.kind === 'pie' || plot?.kind === 'doughnut',
    isScatter = plot !== undefined && isScattered(plot.kind),
    onRight: readonly string[] = plot?.lines ?? []
  const own = plot?.colours ?? [],
    { series } = paletteOf(frame.style)
  const slices = plot === undefined || !isRound ? [] : slicesOf(table, plot, paletteOf(frame.style)),
    painted = plot?.slices ?? []
  const colourOf = (column: string) =>
    own.find((one) => one.column === column)?.colour ?? series[shown.indexOf(column) % series.length] ?? '#257de0'
  const choice = (
    <label className="ao-field">
      {phrase('Show as')}
      <select
        className="ao-input"
        value={plot?.kind ?? 'table'}
        onChange={(event) => {
          const kind = event.currentTarget.value
          if (kind === 'table') send([{ edit: 'plotBoardTable', id, kind }], 'Show as a table')
          else if (!isKind(kind)) return
          else if (plot === undefined) send([{ edit: 'plotBoardTable', id, kind }], 'Show as a chart')
          else set({ kind })
        }}
      >
        {isOwn ? <option value="table">{phrase('Table')}</option> : null}
        {Object.entries(kinds).map(([kind, says]) => (
          <option
            key={kind}
            value={kind}
            disabled={numbers.length < (kind === 'bubble' ? 3 : kind === 'scatter' ? 2 : 1)}
          >
            {says}
          </option>
        ))}
      </select>
    </label>
  )
  const words = (part: 'title' | 'xTitle' | 'yTitle' | 'rightTitle' | 'prefix' | 'suffix', says: string) => (
    <div className="ao-field">
      {says}
      <CellField
        key={plot?.[part] ?? ''}
        says={says}
        value={plot?.[part] ?? ''}
        save={(text) => set({ [part]: text === '' ? null : text })}
      />
    </div>
  )
  return (
    <section className="ao-panel-part" aria-label={phrase('Chart')}>
      <h3 className="ao-panel-title">{phrase('Chart')}</h3>
      {choice}
      {numbers.length === 0 ? <p className="ao-quiet">{phrase('A chart needs a column with numbers.')}</p> : null}
      {plot === undefined ? null : (
        <>
          <label className="ao-field">
            {isScatter ? phrase('Numbers along x') : phrase('Names')}
            <select
              className="ao-input"
              value={plot.labels}
              onChange={(event) => {
                const labels = event.currentTarget.value,
                  values = shown.filter((one) => one !== labels)
                set({ labels, ...(values.length > 0 ? { values } : {}) })
              }}
            >
              {(isScatter ? numbers : columns).map((column) => (
                <option key={column.id} value={column.id}>
                  {column.label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="ao-board-series">
            <legend>{phrase('Numbers')}</legend>
            {numbers
              .filter((column) => column.id !== plot.labels)
              .map((column) => {
                const isOn = shown.includes(column.id),
                  colour = colourOf(column.id)
                return (
                  <div key={column.id}>
                    <label>
                      <input
                        type={isOne ? 'radio' : 'checkbox'}
                        name={isOne ? `${id}-numbers` : undefined}
                        checked={isOne ? shown[0] === column.id : isOn}
                        disabled={!isOne && ((isOn && shown.length === 1) || (!isOn && shown.length >= 8))}
                        onChange={() =>
                          set({
                            values: isOne
                              ? [column.id]
                              : isOn
                                ? shown.filter((one) => one !== column.id)
                                : [...shown, column.id],
                          })
                        }
                      />
                      {column.label}
                    </label>
                    {isOn && !isRound && (!isOne || shown[0] === column.id) ? (
                      <input
                        key={colour}
                        type="color"
                        className="ao-colour"
                        data-own
                        title={phrase('Colour of {label}', { label: column.label })}
                        aria-label={phrase('Colour of {label}', { label: column.label })}
                        defaultValue={colour}
                        ref={whenChanged((picked) =>
                          set({
                            colours: [
                              ...own.filter((one) => one.column !== column.id),
                              { column: column.id, colour: picked },
                            ],
                          }),
                        )}
                      />
                    ) : null}
                    {isOn && plot.kind === 'column' && shown.length > 1 ? (
                      <label title={phrase('With an axis of its own at the right')}>
                        <input
                          type="checkbox"
                          aria-label={phrase('{label} as a line on the right', { label: column.label })}
                          checked={onRight.includes(column.id)}
                          disabled={!onRight.includes(column.id) && onRight.length >= shown.length - 1}
                          onChange={(event) => {
                            const lines = event.currentTarget.checked
                              ? [...onRight, column.id]
                              : onRight.filter((one) => one !== column.id)
                            set({ lines: lines.length === 0 ? null : lines })
                          }}
                        />
                        {phrase('Line')}
                      </label>
                    ) : null}
                  </div>
                )
              })}
            {own.length === 0 || isRound ? null : (
              <Press says={phrase('Usual colours')} onPress={() => set({ colours: null })} />
            )}
          </fieldset>
          {slices.length === 0 ? null : (
            <fieldset className="ao-board-series">
              <legend>{phrase('Slices')}</legend>
              {slices.map(({ row, name, colour }) =>
                row === undefined ? null : (
                  <div key={row}>
                    <span>{name}</span>
                    <input
                      key={colour}
                      type="color"
                      className="ao-colour"
                      data-own
                      title={phrase('Colour of {name}', { name })}
                      aria-label={phrase('Colour of {name}', { name })}
                      defaultValue={colour}
                      ref={whenChanged((picked) =>
                        set({ slices: [...painted.filter((one) => one.row !== row), { row, colour: picked }] }),
                      )}
                    />
                  </div>
                ),
              )}
              {painted.length === 0 ? null : (
                <Press says={phrase('Usual colours')} onPress={() => set({ slices: null })} />
              )}
            </fieldset>
          )}
          {plot.kind === 'bubble' ? (
            <label className="ao-field">
              {phrase('Size of the bubbles')}
              <select
                className="ao-input"
                value={plot.sizes ?? ''}
                onChange={(event) => set({ sizes: event.currentTarget.value })}
              >
                {plot.sizes === undefined ? <option value="">{phrase('Gone')}</option> : null}
                {numbers.map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {stacks(plot.kind) && (shown.length > 1 || plot.stack !== undefined) ? (
            <label className="ao-field">
              {phrase('Several series')}
              <select
                className="ao-input"
                value={plot.stack ?? ''}
                onChange={(event) => {
                  const stack = event.currentTarget.value
                  set({ stack: stack === 'normal' || stack === 'percent' ? stack : null })
                }}
              >
                <option value="">{plot.kind === 'area' ? phrase('Over each other') : phrase('Side by side')}</option>
                <option value="normal">{phrase('Stacked')}</option>
                <option value="percent">{phrase('Stacked to 100%')}</option>
              </select>
            </label>
          ) : null}
          {words('title', phrase('Title'))}
          {onRight.length > 0 ? words('rightTitle', phrase('Title at the right')) : null}
          {isRound || plot.kind === 'funnel' || plot.kind === 'radar' ? null : (
            <div className="ao-pair">
              {words('xTitle', plot.kind === 'bar' ? phrase('Title of the names') : phrase('Title below'))}
              {words('yTitle', plot.kind === 'bar' ? phrase('Title of the numbers') : phrase('Title beside'))}
            </div>
          )}
          <label className="ao-field">
            {phrase('Numbers look like')}
            <select
              className="ao-input"
              value={plot.format ?? ''}
              onChange={(event) => {
                const format = event.currentTarget.value
                set({ format: format === 'full' || format === 'compact' || format === 'percent' ? format : null })
              }}
            >
              <option value="">{phrase('Short when they are large')}</option>
              <option value="full">1,284,000</option>
              <option value="compact">1.28M</option>
              <option value="percent">{phrase('0.25 as 25%')}</option>
            </select>
          </label>
          <div className="ao-pair">
            {words('prefix', phrase('Before each number'))}
            {words('suffix', phrase('After each number'))}
          </div>
          <label className="ao-field">
            {phrase('Numbers on the chart')}
            <select
              className="ao-input"
              value={plot.numbers === undefined ? '' : plot.numbers ? 'yes' : 'no'}
              onChange={(event) => {
                const numbers = event.currentTarget.value
                set({ numbers: numbers === '' ? null : numbers === 'yes' })
              }}
            >
              <option value="">{phrase('As usual')}</option>
              <option value="yes">{phrase('Wherever there is room')}</option>
              <option value="no">{phrase('None')}</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={plot.legend ?? (isRound || plot.kind === 'waterfall' || shown.length > 1)}
              onChange={(event) => set({ legend: event.currentTarget.checked })}
            />{' '}
            {phrase('Legend')}
          </label>
        </>
      )}
    </section>
  )
}

export interface Tip {
  readonly x: number
  readonly y: number
  readonly says: string
}
/** What the pointer is on in a chart, with its place on the board. */
export function tipAt(
  frame: WorldFrame | undefined,
  { x, y }: { readonly x: number; readonly y: number },
): Tip | undefined {
  if (frame === undefined || (frame.chart ?? frame.matrix?.plot) === undefined) return undefined
  const [left, top] = [x - frame.x, y - frame.y]
  const near = chartIn(frame)
    ?.spots.filter(
      (spot) => left >= spot.x && left <= spot.x + spot.width && top >= spot.y && top <= spot.y + spot.height,
    )
    .map((spot) => ({ spot, far: Math.hypot(spot.x + spot.width / 2 - left, spot.y + spot.height / 2 - top) }))
    .sort((a, b) => a.far - b.far)[0]?.spot
  return near && { x: frame.x + near.x + near.width / 2, y: frame.y + near.y, says: near.says }
}
/** The one before, if it says the same, so that nothing is drawn again. */
export const keptTip = (old: Tip | undefined, next: Tip | undefined): Tip | undefined =>
  old?.says === next?.says && old?.x === next?.x ? old : next

export function ChartTip({ tip, viewport }: { readonly tip: Tip | undefined; readonly viewport: Viewport }): ReactNode {
  const at = tip && viewport.project({ space: 'world', x: tip.x, y: tip.y })
  if (tip === undefined || at === undefined || isRefusal(at)) return null
  return (
    <span className="ao-chart-tip" role="tooltip" style={{ left: at.x, top: at.y - 6 }}>
      {tip.says}
    </span>
  )
}
