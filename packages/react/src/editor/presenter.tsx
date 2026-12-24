import {
  type BoardReader,
  type Connector,
  extentOf,
  type FontBook,
  isRefusal,
  partsOf,
  type Role,
  type Step,
  slidesOf,
  stepBack,
  stepOn,
  type Viewport,
  viewport,
} from '@agent-whiteboard/engine'
import { type KeyboardEvent, type ReactNode, useState } from 'react'
import type { Herald } from '../controls/herald.ts'
import { watchSize } from '../controls/hooks/frames.ts'
import { usableIn } from '../controls/hooks/keep-focus.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { Spoken } from '../controls/spoken.tsx'
import { phrase } from '../language/phrase.ts'
import type { Together } from '../together.ts'
import { nothing } from './chosen.ts'
import { ConnectorLayer } from './connectors.tsx'
import { watchSwipe } from './fingers.ts'
import { FrameFace } from './frame-face.tsx'
import type { WorldFrame } from './frame-properties.tsx'
import { groundKind, groundStyle } from './ground.ts'
import { isTyping } from './keys.ts'
import { MindMaps } from './mind-map.tsx'
import { paperUnder } from './on-canvas.ts'
import { Others } from './others.tsx'
import { before, isNear, type Move, moveFrom, type Size, slideSight } from './sight.ts'
import type { Telling } from './telling.ts'
import { onSlide } from './tree.ts'
import { spotOf, World } from './world.tsx'

interface Input extends Board {
  readonly together: Together | undefined
  readonly role: Role
  readonly issue: (message: string | undefined) => void
  readonly voice: Herald
  readonly background: BoardReader['background']
  readonly end: () => void
}
interface Board {
  readonly tell: Telling
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly fonts: FontBook
  readonly faces: number
}
const nobody = (): void => undefined,
  never = (): boolean => false,
  free: ReadonlySet<string> = new Set()
const isStill = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches
const timing = { duration: 550, easing: 'cubic-bezier(0.4, 0, 0.1, 1)' }
/** Full screen, or the whole window where the browser does not allow that. */
const takeScreen = (end: () => void) => (stage: HTMLDivElement | null) => {
  if (stage === null) return undefined
  const page = stage.ownerDocument,
    before = page.activeElement
  const change = () => {
    if (page.fullscreenElement === null) end()
  }
  stage.focus()
  page.addEventListener('fullscreenchange', change)
  void stage.requestFullscreen?.().catch(nobody)
  return () => {
    page.removeEventListener('fullscreenchange', change)
    if (page.fullscreenElement === stage) void page.exitFullscreen().catch(nobody)
    if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  }
}

/**
 * The slides one after another, drawn from the board itself, so changes by others show at once. Whoever follows the
 * person who presents sees each slide on their own board.
 */
export function Presenter(props: Input): ReactNode {
  const { frames, edges, fonts, faces, together, role, issue, tell, voice, background, end } = props
  const [{ step: asked, move }, go] = useState<{ readonly step: Step; readonly move?: Move | undefined }>({
    step: { at: 0, shown: 0 },
  })
  const [size, setSize] = useState<Size>({ width: innerWidth, height: innerHeight })
  const [notes, showNotes] = useState(false)
  const [take] = useState(() => takeScreen(end)),
    [swipe] = useState(watchSwipe)
  const [measure] = useState(() => (box: HTMLDivElement | null) => {
    if (box === null) return undefined
    const read = () => setSize({ width: box.clientWidth, height: box.clientHeight })
    read()
    return watchSize(box, read)
  })
  const slides = slidesOf(frames),
    parts = slides.map((slide) => partsOf(slide, frames)),
    counts = parts.map((ids) => ids.length)
  // Somebody may delete slides meanwhile.
  const at = Math.max(0, Math.min(asked.at, slides.length - 1)),
    step = { at, shown: Math.min(asked.shown, counts[at] ?? 0) }
  const slide = slides[at]
  const cameraOf = (one: WorldFrame) => slideSight(extentOf(one), size)
  const view = slide === undefined ? undefined : viewport({ ...cameraOf(slide), ...size }),
    late = new Set<string>(parts[at]?.slice(step.shown)),
    omitted = new Set<string>()
  for (const frame of frames)
    if (frame.hidden === true || late.has(frame.id) || (frame.parent !== null && omitted.has(frame.parent)))
      omitted.add(frame.id)
  const show = (next: Step | undefined): void => {
    if (next === undefined) return
    const to = slides[next.at],
      byId = new Map<string, WorldFrame>(frames.map((frame) => [frame.id, frame]))
    // The slide itself is a drawing. A screen reader hears which one it is, and each part as it appears.
    if (to !== undefined && next.at !== at)
      voice.say(
        phrase('Slide {at} of {slides}: {called}', {
          at: next.at + 1,
          slides: slides.length,
          called: tell.called(to.id),
        }),
        'slide',
      )
    else
      for (const id of parts[at]?.slice(step.shown, next.shown) ?? []) {
        const part = byId.get(id)
        if (part !== undefined) voice.say(tell.frame(part).name)
      }
    if (slide === undefined || to === undefined || next.at === at) go({ step: next, move })
    else go({ step: next, move: moveFrom(cameraOf(slide), cameraOf(to)) })
  }
  const press = (event: KeyboardEvent): void => {
    event.stopPropagation()
    if (event.key === 'Tab') {
      // The rest of the page is covered, so the focus goes round in here.
      const items = usableIn(event.currentTarget),
        edge = event.shiftKey ? items[0] : items.at(-1)
      if (event.target !== edge && !(event.shiftKey && event.target === event.currentTarget)) return
      event.preventDefault()
      ;(event.shiftKey ? items.at(-1) : items[0])?.focus()
      return
    }
    if (isTyping(event.target)) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const isButton = event.target instanceof HTMLButtonElement
    switch (event.key) {
      case 'Enter':
      case ' ':
        if (isButton) return
        show(stepOn(counts, step))
        break
      case 'ArrowRight':
      case 'ArrowDown':
      case 'PageDown':
        show(stepOn(counts, step))
        break
      case 'ArrowLeft':
      case 'ArrowUp':
      case 'PageUp':
      case 'Backspace':
        show(stepBack(counts, step))
        break
      case 'Home':
        show({ at: 0, shown: 0 })
        break
      case 'End':
        show({ at: slides.length - 1, shown: counts.at(-1) ?? 0 })
        break
      case 'n':
      case 'N':
        showNotes(!notes)
        break
      case 'Escape':
        end()
        break
      default:
        return
    }
    event.preventDefault()
  }
  return (
    <div
      ref={take}
      className="ao ao-stage"
      role="dialog"
      aria-modal="true"
      aria-label={phrase('Presentation')}
      tabIndex={-1}
      onKeyDown={press}
      onPointerDown={swipe.down}
      onPointerCancel={swipe.cancel}
      onPointerUp={(event) => {
        const way = swipe.up(event)
        if (way !== undefined) show((way === 'on' ? stepOn : stepBack)(counts, step))
      }}
      onClick={(event) => {
        const isTool =
          (event.target as Element).closest(
            '.ao-stage-bar, .ao-stage-notes, .ao-others-bar, .ao-board-top, .ao-vote-mark',
          ) !== null
        if (!isTool) show(stepOn(counts, step))
      }}
    >
      <div
        ref={measure}
        className="ao-stage-screen"
        data-ground={groundKind(background)}
        style={view === undefined || isRefusal(view) ? {} : groundStyle(background, view, false)}
        inert
      >
        {slide === undefined || view === undefined ? null : isRefusal(view) ? (
          <p role="alert">{view.message}</p>
        ) : (
          <Slide
            slide={slide}
            omitted={omitted}
            view={view}
            move={move}
            frames={frames}
            edges={edges}
            fonts={fonts}
            faces={faces}
            tell={tell}
          />
        )}
      </div>
      {slide === undefined ? null : (
        <section
          className="ao-unseen"
          aria-label={phrase('Slide {at} of {slides}', { at: at + 1, slides: slides.length })}
        >
          <h2>{tell.called(slide.id)}</h2>
          <ul>
            {onSlide(slide, frames).map((frame) => {
              if (omitted.has(frame.id)) return null
              const { name, about } = tell.frame(frame)
              return <li key={frame.id}>{about === '' ? name : `${name}: ${about}`}</li>
            })}
          </ul>
        </section>
      )}
      <Spoken region={voice.region} />
      {together === undefined || view === undefined || isRefusal(view) ? null : (
        <Others
          together={together}
          role={role}
          frames={new Map(frames.map((frame) => [frame.id, frame]))}
          edges={edges}
          omitted={omitted}
          viewport={view}
          chosen={[]}
          move={nobody}
          issue={issue}
          presenting
        />
      )}
      {slide === undefined ? (
        <p className="ao-stage-empty">{phrase('There is nothing to present on this board yet.')}</p>
      ) : null}
      {notes ? (
        <section className="ao-stage-notes" aria-label={phrase('Speaker notes')}>
          {slide?.speakerNotes ?? phrase('This slide has no notes. Write them in the outline, under Slides.')}
        </section>
      ) : null}
      <div
        className="ao-stage-bar"
        // The keys stay with the slides after a press here.
        onPointerDown={(event) => event.preventDefault()}
      >
        <IconPress
          icon="left"
          says={phrase('Back')}
          off={stepBack(counts, step) === undefined}
          onPress={() => show(stepBack(counts, step))}
        />
        <output aria-live="off">{slides.length === 0 ? '0 / 0' : `${at + 1} / ${slides.length}`}</output>
        <IconPress
          icon="right"
          says={phrase('Next')}
          off={stepOn(counts, step) === undefined}
          onPress={() => show(stepOn(counts, step))}
        />
        <Press says={phrase('Notes@speaker')} on={notes} onPress={() => showNotes(!notes)} />
        <Press says={phrase('End')} onPress={end} />
      </div>
    </div>
  )
}

interface Shown extends Board {
  readonly slide: WorldFrame
  /** What is hidden, and the parts that have not appeared yet. */
  readonly omitted: ReadonlySet<string>
  readonly view: Viewport
  readonly move: Move | undefined
}
/** The reactions on a slide are shown and cannot be changed there. */
const looking = { me: undefined, react: undefined }
function Slide({ slide, omitted, view, move, frames, edges, fonts, faces, tell }: Shown): ReactNode {
  const animate = (layer: HTMLDivElement | null) => {
    if (layer === null || move === undefined || isStill()) return undefined
    const from = `translate(${move.x}px, ${move.y}px) scale(${move.scale})`
    const moving = layer.animate([{ transform: from }, { transform: 'none' }], timing)
    return () => moving.cancel()
  }
  const reveal = (cover: HTMLDivElement | null) => {
    if (cover === null || move === undefined || isStill()) return undefined
    const fading = cover.animate([{ opacity: 0.4 }, { opacity: 1 }], timing)
    return () => fading.cancel()
  }
  const { zoom } = view.camera,
    // During a move, more of the board passes by than the slide.
    screens = [view.region, ...(move === undefined ? [] : [before(view.region, zoom, move)])]
  const seen = frames.filter(
    ({ id, paint }) => !omitted.has(id) && paint != null && screens.some((screen) => isNear(paint, screen)),
  )
  const isOnPaper = paperUnder(frames),
    box = extentOf(slide),
    corner = view.project({ space: 'world', x: box.x, y: box.y })
  return (
    <div ref={animate} className="ao-stage-layer">
      <World viewport={view}>
        {seen.map((item) =>
          item.paint == null ? null : (
            <FrameFace
              key={item.id}
              item={item}
              {...tell.frame(item)}
              {...spotOf(item.paint)}
              selected={false}
              isLifted={false}
              isTiny={false}
              isOnPaper={isOnPaper(item)}
              fonts={fonts}
              faces={faces}
              reacting={looking}
              pixel={1 / zoom}
            />
          ),
        )}
      </World>
      <MindMaps frames={frames} omitted={omitted} viewport={view} isWhole />
      <ConnectorLayer
        frames={frames}
        edges={edges}
        omitted={omitted}
        viewport={view}
        near={{
          left: Math.min(...screens.map((screen) => screen.left)),
          right: Math.max(...screens.map((screen) => screen.right)),
          top: Math.min(...screens.map((screen) => screen.top)),
          bottom: Math.max(...screens.map((screen) => screen.bottom)),
        }}
        chosen={nothing}
        begin={undefined}
        nameOf={tell.line}
        select={nobody}
        writing={undefined}
        write={nobody}
        blocked={free}
        revision={0}
        can={never}
        send={never}
      />
      {isRefusal(corner) ? null : (
        <div
          ref={reveal}
          className="ao-stage-cover"
          style={{ left: corner.x, top: corner.y, width: box.width * zoom, height: box.height * zoom }}
        />
      )}
    </div>
  )
}
