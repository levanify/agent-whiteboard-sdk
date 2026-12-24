import { slidesOf } from '@agent-whiteboard/engine'
import { type DragEvent, type ReactNode, useState } from 'react'
import { bringIn, useRowsInSight } from '../controls/hooks/rows-in-sight.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { insideOf, nameOf } from './tree.ts'

interface Input extends Controls {
  readonly frames: readonly WorldFrame[]
  readonly chosen: string | undefined
  readonly select: (id: string | undefined, recenter?: boolean) => void
}
/** Which frames are slides and in which order, and what to say about each. */
export function Slides({ frames, chosen, select, can, send }: Input): ReactNode {
  const [dragged, drag] = useState<string>()
  const slides = slidesOf(frames),
    ids = slides.map((slide) => slide.id as string),
    shown = new Set(ids),
    inside = insideOf(frames),
    may = can('arrangeSlides')
  const others = frames.filter((frame) => frame.parent === null && frame.hidden !== true && !shown.has(frame.id)),
    hasOrder = frames.some((frame) => frame.slide !== undefined),
    slide = slides.find((one) => one.id === chosen)
  const arrange = (next: readonly string[]) => {
    if (next.join() !== ids.join() || !hasOrder) send([{ edit: 'arrangeSlides', slides: [...next] }], 'Arrange slides')
  }
  const moved = (id: string, to: number) => ids.filter((one) => one !== id).toSpliced(to, 0, id)
  const drop = (event: DragEvent, at: number) => {
    event.preventDefault()
    if (dragged !== undefined) arrange(moved(dragged, at))
    drag(undefined)
  }
  return (
    <div className="ao-slides">
      <Rows count={slides.length} at={slides.findIndex((one) => one.id === chosen)}>
        {(index) => {
          const one = slides[index]
          if (one === undefined) return null
          const name = nameOf(one, inside)
          return (
            <li
              key={one.id}
              aria-current={one.id === chosen}
              aria-posinset={index + 1}
              aria-setsize={slides.length}
              style={{ top: index * tall, height: tall }}
              draggable={may}
              onDragStart={() => drag(one.id)}
              onDragEnd={() => drag(undefined)}
              onDragOver={(event) => {
                if (dragged !== undefined) event.preventDefault()
              }}
              onDrop={(event) => drop(event, index)}
            >
              <button type="button" className="ao-slide-name" onClick={() => select(one.id, true)}>
                <span>{index + 1}</span>
                {name}
              </button>
              {may ? (
                <>
                  <IconPress
                    icon="up"
                    says={phrase('Show {name} earlier', { name })}
                    off={index === 0}
                    onPress={() => arrange(moved(one.id, index - 1))}
                  />
                  <IconPress
                    icon="down"
                    says={phrase('Show {name} later', { name })}
                    off={index === slides.length - 1}
                    onPress={() => arrange(moved(one.id, index + 1))}
                  />
                  <IconPress
                    icon="close"
                    says={phrase('Leave out {name}', { name })}
                    off={slides.length === 1}
                    onPress={() => arrange(ids.filter((id) => id !== one.id))}
                  />
                </>
              ) : null}
            </li>
          )
        }}
      </Rows>
      {slide === undefined ? (
        <p className="ao-quiet">{phrase('Choose a slide to see its speaker notes.')}</p>
      ) : (
        <Script key={slide.id} slide={slide} may={can('setSlide')} send={send} />
      )}
      {may && hasOrder ? (
        <Press
          says={phrase('Use the usual slides, from the top left')}
          look="plain"
          onPress={() => send([{ edit: 'arrangeSlides', slides: [] }], 'Arrange slides')}
        />
      ) : null}
      {others.length === 0 ? null : (
        <>
          <h3 className="ao-panel-title">{phrase('Not shown')}</h3>
          <Rows count={others.length} at={others.findIndex((one) => one.id === chosen)}>
            {(index) => {
              const one = others[index]
              if (one === undefined) return null
              const name = nameOf(one, inside)
              return (
                <li key={one.id} style={{ top: index * tall, height: tall }}>
                  <button type="button" className="ao-slide-name" onClick={() => select(one.id, true)}>
                    {name}
                  </button>
                  {may ? (
                    <IconPress
                      icon="plus"
                      says={phrase('Show {name} last', { name })}
                      onPress={() => arrange([...ids, one.id])}
                    />
                  ) : null}
                </li>
              )
            }}
          </Rows>
        </>
      )}
    </div>
  )
}

const tall = 30
/** A list of its own height that scrolls. A board can have thousands of frames, so only the rows in sight are made. */
function Rows({
  count,
  at,
  children,
}: {
  readonly count: number
  /** The row that is chosen, or -1. */
  readonly at: number
  readonly children: (index: number) => ReactNode
}): ReactNode {
  const { ref, first, end } = useRowsInSight(tall)
  return (
    <div ref={ref} className="ao-rows" style={{ minHeight: Math.min(count, 3) * tall }}>
      <ol style={{ height: count * tall }}>
        {Array.from({ length: Math.max(0, Math.min(end, count) - first) }, (_, index) => children(first + index))}
      </ol>
      {at < 0 ? null : (
        <span
          key={at}
          ref={bringIn}
          aria-hidden="true"
          className="ao-row-place"
          style={{ top: at * tall, height: tall }}
        />
      )}
    </div>
  )
}

function Script({
  slide,
  may,
  send,
}: {
  readonly slide: WorldFrame
  readonly may: boolean
  readonly send: Controls['send']
}): ReactNode {
  const { id, staged } = slide,
    speakerNotes = slide.speakerNotes ?? ''
  return (
    <>
      <label className="ao-field">
        {phrase('Speaker notes')}
        <textarea
          // Notes changed elsewhere show at once. The key stays here, so leaving the field keeps the tick box in place.
          key={speakerNotes}
          className="ao-input"
          rows={4}
          maxLength={10_000}
          readOnly={!may}
          defaultValue={speakerNotes}
          onBlur={(event) => {
            const notes = event.currentTarget.value
            if (notes.trim() !== speakerNotes.trim()) send([{ edit: 'setSlide', id, notes }], 'Write speaker notes')
          }}
        />
        <span className="ao-quiet">{phrase('Everybody who can open this board can read them.')}</span>
      </label>
      <label className="ao-row">
        <span>{phrase('Show its parts one after another')}</span>
        <input
          type="checkbox"
          disabled={!may}
          checked={staged === true}
          onChange={(event) => send([{ edit: 'setSlide', id, staged: event.currentTarget.checked }], 'Stage a slide')}
        />
      </label>
    </>
  )
}
