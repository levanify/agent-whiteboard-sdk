import type { ReactNode } from 'react'
import { colourName } from '../controls/colour-name.ts'
import { BarGap, IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Brush, penChoices, penOf, withPen } from './pens.ts'

interface Input {
  readonly brush: Brush
  readonly change: (brush: Brush | undefined) => void
  /** On a phone and a tablet only pictures fit. The pen in the toolbar puts it away. */
  readonly isShort: boolean
}
/** The pens, over the top of the board while drawing. */
export function DrawingBar({ brush, change, isShort }: Input): ReactNode {
  const pen = penOf(brush),
    { colours, widths } = penChoices[pen.highlighter ? 'highlighter' : 'ink'],
    Button = isShort ? IconPress : Press
  const pens = brush.pens.map(({ name, colour }, index) => (
    <button
      key={name}
      type="button"
      className="ao-press"
      title={name}
      aria-label={name}
      aria-pressed={!brush.erases && index === brush.chosen}
      onClick={() => change({ ...brush, chosen: index, erases: false })}
    >
      <span className="ao-pen-colour" style={{ background: colour }} />
      {isShort ? null : name}
    </button>
  ))
  const inks = (
    <>
      {colours.map((colour) => (
        <button
          key={colour}
          type="button"
          className="ao-colour"
          title={colourName(colour)}
          aria-label={phrase('Colour {colour}', { colour: colourName(colour) })}
          aria-pressed={pen.colour === colour}
          style={{ background: colour }}
          onClick={() => change(withPen(brush, { colour }))}
        />
      ))}
      <input
        type="color"
        className="ao-pen-any"
        aria-label={phrase('Another colour')}
        title={phrase('Another colour')}
        value={pen.colour}
        onChange={(event) => change(withPen(brush, { colour: event.currentTarget.value }))}
      />
    </>
  )
  const sizes = widths.map(([says, width], index) => (
    <button
      key={says}
      type="button"
      className="ao-press"
      title={says}
      aria-label={says}
      aria-pressed={pen.width === width}
      onClick={() => change(withPen(brush, { width }))}
    >
      <span className="ao-pen-width" style={{ width: 4 + index * 4, height: 4 + index * 4 }} />
    </button>
  ))
  const tidy = pen.highlighter ? null : (
    <Button
      icon="shape"
      says={phrase('Tidy shapes')}
      on={brush.shapes}
      onPress={() => change({ ...brush, shapes: !brush.shapes })}
    />
  )
  const stylus = () => change({ ...brush, stylus: !brush.stylus })
  return (
    <div className="ao-board-float" role="toolbar" aria-label={phrase('Drawing')}>
      {pens}
      <Button
        icon="eraser"
        says={phrase('Eraser')}
        on={brush.erases}
        onPress={() => change({ ...brush, erases: true })}
      />
      {brush.erases ? (
        <span className="ao-quiet">{phrase('Drag over strokes. Locked ones, and ones with comments, stay.')}</span>
      ) : isShort ? (
        <>
          {sizes}
          <IconPress icon="pen" says={phrase('Stylus only')} on={brush.stylus} onPress={stylus} />
          {inks}
          {tidy}
        </>
      ) : (
        <>
          <BarGap />
          {inks}
          <BarGap />
          {sizes}
          <BarGap />
          {tidy}
          <Press says={phrase('Stylus only')} on={brush.stylus} onPress={stylus} />
        </>
      )}
      {isShort ? null : <IconPress icon="close" says={phrase('Stop drawing')} onPress={() => change(undefined)} />}
    </div>
  )
}
