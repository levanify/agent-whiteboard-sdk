import {
  areFormulasLoaded,
  bareFormula,
  formulaLook,
  formulaMarks,
  formulaProblem,
  formulaSize,
  isRefusal,
  loadFormulas,
  longestFormula,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type CSSProperties, type ReactNode, useDeferredValue, useState } from 'react'
import { usePart } from '../controls/hooks/use-part.ts'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { type Aim, byPointer } from './aiming.ts'
import type { Box } from './chosen.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { Marks } from './marks.tsx'
import { freePlace, newFrameId } from './steps.ts'

const typesetter = {
  follow: (_part: string, go: () => void) => {
    let isOver = false
    // Without it a formula shows what somebody wrote. The next one on the screen asks for it again.
    const told = () => {
      if (!isOver) go()
    }
    loadFormulas().then(told, () => undefined)
    return () => {
      isOver = true
    }
  },
}
/** Whether formulas can be drawn. The first one that asks gets what draws them. */
const useFormulas = (): boolean => usePart(typesetter, 'formula', areFormulasLoaded)

/** The formula of a frame, drawn like in every export. */
export function Formula({ item, onto }: { readonly item: WorldFrame; readonly onto: boolean }): ReactNode {
  const isReady = useFormulas()
  return <Outlines key={String(isReady)} item={item} onto={onto} />
}
const Outlines = ({ item, onto }: { readonly item: WorldFrame; readonly onto: boolean }): ReactNode => (
  <Marks marks={formulaMarks(item)} onto={onto} />
)

const parts = perLanguage(
  () =>
    [
      ['a⁄b', phrase('Fraction'), '\\frac{a}{b}'],
      ['xⁿ', phrase('Power'), '^{n}'],
      ['xₙ', phrase('Index'), '_{n}'],
      ['√', phrase('Root'), '\\sqrt{x}'],
      ['∑', phrase('Sum'), '\\sum_{i=1}^{n}'],
      ['∫', phrase('Integral'), '\\int_{a}^{b}'],
      ['≤', phrase('At most'), '\\le '],
      ['α', phrase('Greek letter'), '\\alpha '],
      ['( )', phrase('Large brackets'), '\\left( x \\right)'],
      ['[⋮]', phrase('Matrix'), '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'],
    ] as const,
)

interface Input {
  readonly source: string
  readonly says: string
  readonly colour?: string | undefined
  readonly place?: CSSProperties
  readonly keep: (source: string, isPointed: boolean) => void
  readonly close: () => void
}
/** Writes a formula, and shows what it looks like on the way. */
function FormulaForm({ source: old, says, colour, place, keep, close }: Input): ReactNode {
  const [written, write] = useState(old)
  const isReady = useFormulas()
  // A long one takes a moment, which must not hold up the typing.
  const source = bareFormula(useDeferredValue(written)),
    problem = isReady && source !== '' ? formulaProblem(source) : undefined
  const size = formulaSize(source, 22),
    isFine = isReady && source !== '' && problem === undefined
  const done = (isPointed: boolean) => {
    const now = bareFormula(written)
    if (isReady && now !== '' && formulaProblem(now) === undefined) keep(now, isPointed)
  }
  return (
    <form
      className="ao-board-float ao-formula"
      aria-label={phrase('Formula')}
      style={place}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      onSubmit={(event) => {
        event.preventDefault()
        done(false)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') close()
      }}
    >
      <div className="ao-formula-view">
        {isFine ? (
          <svg
            role="img"
            aria-label={phrase('Formula {source}', { source })}
            viewBox={`0 0 ${size.width} ${size.height}`}
            width={size.width}
            height={size.height}
          >
            <Marks
              marks={formulaMarks({
                ...size,
                formula: source,
                style: { colour: colour ?? formulaLook.colour, size: 22 },
              })}
              onto
            />
          </svg>
        ) : (
          <span>
            {isReady
              ? source === ''
                ? phrase('Your formula shows here')
                : ''
              : phrase('Getting ready to draw formulas')}
          </span>
        )}
        <p role="status" className="ao-wrong" hidden={problem === undefined}>
          {problem}
        </p>
      </div>
      <textarea
        autoFocus
        className="ao-input"
        rows={3}
        maxLength={longestFormula}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={phrase('Formula in LaTeX')}
        placeholder={phrase('LaTeX, such as E = mc^2')}
        value={written}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => write(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          done(false)
        }}
      />
      <div className="ao-formula-parts" role="group" aria-label={phrase('Parts of a formula')}>
        {parts.map(([shows, name, latex]) => (
          <button
            key={name}
            type="button"
            className="ao-press"
            title={name}
            aria-label={name}
            onClick={(event) => {
              const field = event.currentTarget.closest('form')?.querySelector('textarea')
              if (field == null) return
              const { selectionStart: start, selectionEnd: end } = field
              // Focus chooses all of the text, so the part goes in after it.
              field.focus()
              field.setRangeText(latex, start, end, 'end')
              write(field.value)
            }}
          >
            {shows}
          </button>
        ))}
      </div>
      <button
        type="submit"
        className="ao-press"
        data-look="main"
        disabled={!isFine}
        onClick={(event) => {
          if (!byPointer(event)) return
          event.preventDefault()
          done(true)
        }}
      >
        {says}
      </button>
      <Press says={phrase('Cancel')} onPress={close} />
    </form>
  )
}

interface Add extends Controls {
  readonly center: { readonly x: number; readonly y: number }
  readonly frames: readonly Box[]
  readonly look: (box: Box) => void
  /** Lets a person point to the place. */
  readonly aim: Aim
  readonly close: () => void
}
/** Asks for a formula and puts it in the middle, or beside what is there. `send` also chooses what it adds. */
export const AddFormula = ({ center, frames, look, send, aim, close }: Add): ReactNode => (
  <FormulaForm
    source=""
    says={phrase('Add')}
    close={close}
    keep={(source, isPointed) => {
      const size = formulaSize(source, formulaLook.size),
        put = (at: { readonly x: number; readonly y: number }) =>
          send([{ edit: 'addFormula', id: newFrameId(), source, x: at.x, y: at.y }], 'Add formula')
      const middle = () => {
        const at = freePlace(
          { x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2), ...size },
          frames,
        )
        if (!put(at)) return false
        look({ ...at, ...size })
        return true
      }
      if (isPointed) aim({ name: phrase('Formula'), size, put, middle })
      else if (!middle()) return
      close()
    }}
  />
)

/** Another formula in a frame. A frame that was as large as its formula stays so, from the same corner. */
export function rewritten(frame: WorldFrame, source: string): readonly Command[] {
  const size = frame.style?.size ?? 14,
    old = formulaSize(frame.formula ?? '', size),
    next = formulaSize(source, size),
    isOwnSize = old.width === frame.width && old.height === frame.height
  return [
    { edit: 'setFormula', id: frame.id, source },
    ...(isOwnSize && (next.width !== old.width || next.height !== old.height)
      ? [{ edit: 'resizeFrame' as const, id: frame.id, ...next }]
      : []),
  ]
}
interface Edit {
  readonly frame: WorldFrame
  readonly viewport: Viewport
  /** With the changes to make, or nothing if the formula stays as it was. */
  readonly done: (edits: readonly Command[]) => void
}
/** Writes the formula of a frame, right below it. */
export function EditFormula({ frame, viewport, done }: Edit): ReactNode {
  const at = viewport.project({ space: 'world', x: frame.x, y: frame.y + frame.height })
  if (isRefusal(at)) return null
  const { width, height } = viewport.camera
  return (
    <FormulaForm
      source={frame.formula ?? ''}
      says={phrase('Keep')}
      colour={frame.style?.colour}
      place={{ left: Math.max(4, Math.min(at.x, width - 344)), top: Math.max(4, Math.min(at.y + 8, height - 270)) }}
      close={() => done([])}
      keep={(source) => done(source === frame.formula ? [] : rewritten(frame, source))}
    />
  )
}
