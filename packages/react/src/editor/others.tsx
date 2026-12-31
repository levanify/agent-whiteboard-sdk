import {
  atLeast,
  type Camera,
  type Connector,
  reactions as emojis,
  framesOf,
  isRefusal,
  meetingNeeds,
  type PixelPoint,
  type PrivateRound,
  type Role,
  type Route,
  Router,
  type Spot,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type CSSProperties, type ReactNode, useState, useSyncExternalStore } from 'react'
import { Lifetime } from '../controls/hooks/lifetime.ts'
import { pointIn } from '../controls/hooks/place.ts'
import { useModel } from '../controls/hooks/use-model.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { walkBar } from '../controls/walk-bar.ts'
import { phrase } from '../language/phrase.ts'
import { asksToLook, type Emoji, type Peer, type Reaction, type Together } from '../together.ts'
import { placedAt } from './drawn-line.tsx'
import type { WorldFrame } from './frame-properties.tsx'
import { begin, type Message, update } from './meeting-model.ts'
import { TimerControls, TimerLeft } from './timer.tsx'
import { VoteBar, VoteMarks, VoteStart } from './vote.tsx'

declare module 'react' {
  interface CSSProperties {
    readonly [own: `--${string}`]: number
  }
}
interface Input {
  readonly together: Together
  readonly role: Role
  readonly frames: ReadonlyMap<string, WorldFrame>
  readonly edges: readonly Connector[]
  readonly omitted: ReadonlySet<string>
  readonly viewport: Viewport
  readonly chosen: readonly string[]
  readonly move: (camera: Camera) => void
  readonly issue: (message: string | undefined) => void
  /** On a slide only what is for the audience shows: lasers, reactions, the timer and a vote. */
  readonly presenting: boolean
}
/** Everything on the canvas that comes from other people. It lies over the canvas and lets the mouse through. */
export function Others(props: Input): ReactNode {
  const { together, role, frames, edges, omitted, viewport, chosen, move, issue, presenting } = props
  const { peers, reactions, following, asked, meeting, heard, laser, lit } = useSyncExternalStore(
    together.subscribe,
    together.view,
  )
  const [{ open, setup }, change] = useModel(begin, update)
  const [attach] = useState(() => (layer: HTMLDivElement | null) => follows(layer, together, move))
  const { camera, region } = viewport
  const runs = atLeast(role, meetingNeeds.run),
    votes = atLeast(role, meetingNeeds.vote)
  const visible = [...frames.values()].filter(
    (frame) =>
      !omitted.has(frame.id) &&
      frame.x < region.right &&
      frame.x + frame.width > region.left &&
      frame.y < region.bottom &&
      frame.y + frame.height > region.top,
  )
  const ask = (work: Promise<string | undefined>) => void work.then(issue)
  const dispatch = (message: Message) => {
    for (const command of change(message))
      if (command._tag === 'StartTimer') ask(together.startTimer(command.seconds))
      else ask(together.startVote(command.frames, command.each))
  }
  const react = (emoji: Emoji) => {
    const aside = ((Math.random() - 0.5) * camera.width) / 4 / camera.zoom
    ask(together.react(emoji, { x: camera.center.x + aside, y: camera.center.y }))
  }
  const place: CSSProperties = {
    '--left': region.left,
    '--top': region.top,
    '--zoom': camera.zoom,
    width: camera.width,
    height: camera.height,
  }
  return (
    <div ref={attach} className="ao-others" style={place} data-laser={laser ? 'yes' : undefined}>
      <Said together={together} viewport={viewport} chosen={chosen} />
      {presenting
        ? null
        : peers.map((peer) => (
            <Chosen
              key={peer.connection}
              peer={peer}
              frames={frames}
              edges={edges}
              omitted={omitted}
              viewport={viewport}
            />
          ))}
      {lit ? <Lasers together={together} width={camera.width} height={camera.height} /> : null}
      {meeting.vote === null && setup === undefined ? null : (
        <VoteMarks
          together={together}
          vote={meeting.vote}
          setup={setup}
          dispatch={dispatch}
          frames={visible}
          viewport={viewport}
          votes={votes}
          there={frames}
          ask={ask}
        />
      )}
      {presenting ? null : peers.map((peer) => <Pointer key={peer.connection} peer={peer} />)}
      {reactions.map((reaction) => (
        <Floating key={reaction.id} reaction={reaction} viewport={viewport} />
      ))}
      {following === undefined ? null : (
        <div className="ao-following" style={{ borderColor: following.colour }}>
          <span className="ao-board-chip" style={{ background: following.colour }}>
            {phrase('Following {name}. Move or press Escape to stop', { name: following.name })}
          </span>
        </div>
      )}
      <div className="ao-board-top">
        {asked === undefined || presenting ? null : (
          <div
            className="ao-together-card"
            role="group"
            aria-label={phrase('{name} asks you to look', { name: asked.name })}
          >
            {asksToLook(asked)}
            <Press says={phrase('Go there')} look="main" onPress={() => together.follow(asked.connection)} />
            <Press says={phrase('Not now')} onPress={together.notNow} />
          </div>
        )}
        {meeting.timer === null ? null : (
          <TimerLeft key={heard} timer={meeting.timer} heard={heard} together={together} runs={runs} ask={ask} />
        )}
        {meeting.round === null || presenting ? null : (
          <RoundBar round={meeting.round} runs={runs} ask={ask} together={together} />
        )}
        {setup === undefined ? (
          meeting.vote === null ? null : (
            <VoteBar vote={meeting.vote} frames={frames} together={together} runs={runs} votes={votes} ask={ask} />
          )
        ) : (
          <VoteStart setup={setup} dispatch={dispatch} visible={visible} />
        )}
      </div>
      <div
        className="ao-board-tools ao-others-bar"
        role="toolbar"
        aria-label={phrase('Together')}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || open === undefined) return walkBar(event)
          event.stopPropagation()
          dispatch({ _tag: 'ListClosed' })
        }}
      >
        <IconPress icon="laser" says={phrase('Laser pointer')} on={laser} onPress={together.toggleLaser} />
        <IconPress
          icon="smile"
          says={phrase('React')}
          on={open === 'react'}
          onPress={() => dispatch({ _tag: 'ListTurned', list: 'react' })}
        />
        {runs ? (
          <>
            <IconPress
              icon="clock"
              says={phrase('Timer')}
              on={open === 'timer'}
              onPress={() => dispatch({ _tag: 'ListTurned', list: 'timer' })}
            />
            <IconPress
              icon="vote"
              says={phrase('Vote')}
              on={setup !== undefined}
              off={meeting.vote?.state === 'open'}
              onPress={() => dispatch({ _tag: 'SetupTurned', frames: chosen.filter((id) => frames.has(id)) })}
            />
            <IconPress
              icon="lock"
              says={phrase('Private notes')}
              off={meeting.round !== null}
              onPress={() => ask(together.startRound())}
            />
            <IconPress
              icon="gather"
              says={phrase('Ask everybody to look here')}
              off={!peers.some(({ via }) => via === 'web')}
              onPress={() => ask(together.gather())}
            />
          </>
        ) : null}
        {open === 'react' ? (
          <span className="ao-others-more" role="group" aria-label={phrase('Reactions')}>
            {emojis.map((emoji, index) => (
              <button
                key={emoji}
                autoFocus={index === 0}
                type="button"
                className="ao-press"
                aria-label={phrase('React {emoji}', { emoji })}
                onClick={() => react(emoji)}
              >
                {emoji}
              </button>
            ))}
          </span>
        ) : null}
        {open === 'timer' && runs ? (
          <TimerControls start={(seconds) => dispatch({ _tag: 'TimerSet', seconds })} />
        ) : null}
      </div>
    </div>
  )
}

function RoundBar({
  round,
  runs,
  together,
  ask,
}: {
  readonly round: PrivateRound
  readonly runs: boolean
  readonly together: Together
  readonly ask: (work: Promise<string | undefined>) => void
}): ReactNode {
  const { length } = round.notes
  return (
    <div className="ao-together-card" role="group" aria-label={phrase('Private notes')}>
      <b>{phrase('Private notes')}</b>
      <span className="ao-quiet">
        {runs
          ? phrase('Only you see what you write on new notes. {count} so far', { count: length })
          : phrase('{count} so far', { count: length })}
      </span>
      {runs ? (
        <Press says={phrase('Reveal to everybody')} look="main" onPress={() => ask(together.reveal(round.id))} />
      ) : null}
    </div>
  )
}

/** Tells others what this window shows and what is chosen in it, each time that is drawn anew. */
function Said({
  together,
  viewport,
  chosen,
}: {
  readonly together: Together
  readonly viewport: Viewport
  readonly chosen: readonly string[]
}): ReactNode {
  const { center, zoom, width, height } = viewport.camera
  return (
    <span
      hidden
      ref={(drawn) => {
        if (drawn === null) return
        together.look({ x: center.x, y: center.y, zoom, width, height })
        together.choose(chosen)
      }}
    />
  )
}

/** Listens to the canvas under this layer: where the mouse is, and when this person goes their own way. */
function follows(layer: HTMLDivElement | null, together: Together, move: (camera: Camera) => void) {
  const canvas = layer?.previousElementSibling,
    around = layer?.parentElement
  if (layer === null || !(canvas instanceof HTMLElement) || around == null) return undefined
  const life = new Lifetime()
  const point = (event: PointerEvent) => {
    const { x, y } = pointIn(canvas, event),
      { camera } = together
    const isOutside = x < 0 || y < 0 || x > canvas.clientWidth || y > canvas.clientHeight
    if (camera === undefined) return
    together.point(
      isOutside
        ? null
        : { x: camera.x + (x - camera.width / 2) / camera.zoom, y: camera.y + (y - camera.height / 2) / camera.zoom },
    )
  }
  life.until(together.leads(move))
  life.listen<HTMLElementEventMap, 'pointermove'>(around, 'pointermove', point)
  life.listen<HTMLElementEventMap, 'pointerleave'>(around, 'pointerleave', () => together.point(null))
  life.listen<HTMLElementEventMap, 'pointerdown'>(canvas, 'pointerdown', together.stopFollowing)
  life.listen<HTMLElementEventMap, 'wheel'>(canvas, 'wheel', together.stopFollowing, { passive: true })
  // The wheel over a mark or the laser is meant for the canvas below it.
  life.listen<HTMLElementEventMap, 'wheel'>(
    layer,
    'wheel',
    (event) => {
      event.preventDefault()
      canvas.dispatchEvent(new WheelEvent('wheel', event))
    },
    { passive: false },
  )
  life.listen<DocumentEventMap, 'keydown'>(
    document,
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || together.view().following === undefined) return
      event.stopPropagation()
      together.stopFollowing()
    },
    { capture: true },
  )
  return life.close
}

const at = ({ x, y }: Spot): CSSProperties => ({ '--x': x, '--y': y })
function Pointer({ peer: { name, colour, via, here } }: { readonly peer: Peer }): ReactNode {
  if (here.pointer == null) return null
  return (
    <div className="ao-pointer" data-via={via} style={{ ...at(here.pointer), color: colour }}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 1.500 13.500 7 8.300 8.600 6 13.800z" />
      </svg>
      <span style={{ background: colour }}>{name}</span>
    </div>
  )
}
function Chosen({
  peer: { here, colour, name },
  frames,
  edges,
  omitted,
  viewport,
}: Pick<Input, 'frames' | 'edges' | 'omitted' | 'viewport'> & { readonly peer: Peer }): ReactNode {
  const shown = (here.chosen ?? []).flatMap((id) => {
    const frame = omitted.has(id) ? undefined : frames.get(id)
    return frame === undefined ? [] : [frame]
  })
  const [router] = useState(() => new Router())
  const { zoom } = viewport.camera,
    lines = linesOf(router, here.chosen ?? [], frames, edges, omitted),
    tag = <b style={{ background: colour }}>{name}</b>
  const marks = shown.map((frame, place) => (
    <span
      key={frame.id}
      className="ao-chosen-by"
      style={{
        left: (frame.x - viewport.region.left) * zoom,
        top: (frame.y - viewport.region.top) * zoom,
        width: frame.width * zoom,
        height: frame.height * zoom,
        color: colour,
      }}
    >
      {place === 0 ? tag : null}
    </span>
  ))
  const [first] = lines
  return (
    <>
      {marks}
      {first === undefined ? null : (
        <svg className="ao-chosen-lines" stroke={colour} aria-hidden="true">
          {lines.map((line) => (
            <path
              key={line.id}
              d={line.arrow.path}
              transform={placedAt(line, viewport)}
              strokeWidth={line.look.width + 6 / zoom}
            />
          ))}
        </svg>
      )}
      {first === undefined || shown.length > 0 ? null : (
        <span
          className="ao-chosen-by"
          data-line
          style={{
            left: (first.label.x - viewport.region.left) * zoom,
            top: (first.label.y - viewport.region.top) * zoom - 6,
          }}
        >
          {tag}
        </span>
      )}
    </>
  )
}
/** The chosen connectors as they are drawn, whether they hold on to frames or lie loose on the board. */
function linesOf(
  router: Router,
  chosen: readonly string[],
  frames: Input['frames'],
  edges: Input['edges'],
  omitted: Input['omitted'],
): readonly Route[] {
  const ids = new Set(chosen),
    lines = edges.filter((edge) => ids.has(edge.id) && !framesOf(edge).some((id) => omitted.has(id)))
  if (lines.length === 0) return []
  const shown = [...frames.values()].filter((frame) => !omitted.has(frame.id)),
    open = edges.filter((edge) => !framesOf(edge).some((id) => omitted.has(id)))
  return router.route(open, shown).flatMap(({ edge, path }) => (isRefusal(path) || !lines.includes(edge) ? [] : [path]))
}
/** What happens out of sight is shown at the edge on that side. */
function Floating({ reaction, viewport }: { readonly reaction: Reaction; readonly viewport: Viewport }): ReactNode {
  const { region, camera } = viewport
  const within = (pixels: number, most: number) => Math.max(24, Math.min(most - 24, pixels))
  const [drift] = useState(() => (reaction.id % 7) * 6 - 18)
  return (
    <span
      className="ao-reaction"
      style={{
        left: within((reaction.at.x - region.left) * camera.zoom, camera.width) + drift,
        top: within((reaction.at.y - region.top) * camera.zoom, camera.height),
      }}
    >
      {reaction.emoji}
    </span>
  )
}

function Lasers({
  together,
  width,
  height,
}: {
  readonly together: Together
  readonly width: number
  readonly height: number
}): ReactNode {
  const [draw] = useState(() => (canvas: HTMLCanvasElement | null) => {
    const context = canvas?.getContext('2d')
    if (canvas === null || context == null) return undefined
    const life = new Lifetime()
    const frame = () => {
      const { camera } = together
      if (camera !== undefined) paint(context, camera)
      life.frame(frame)
    }
    const paint = (to: CanvasRenderingContext2D, camera: Camera) => {
      const inPixels = ({ x, y }: Spot): Omit<PixelPoint, 'space'> => ({
        x: (x - camera.x) * camera.zoom + camera.width / 2,
        y: (y - camera.y) * camera.zoom + camera.height / 2,
      })
      to.clearRect(0, 0, canvas.width, canvas.height)
      for (const { colour, points } of together.trails(Date.now())) {
        points.forEach((point, index) => {
          const from = inPixels(points[index - 1] ?? point),
            end = inPixels(point)
          to.globalAlpha = 1 - point.age
          to.beginPath()
          to.moveTo(from.x, from.y)
          to.lineTo(end.x, end.y)
          // With a white rim, so that dark colours show on the dark canvas too.
          to.lineWidth = 3 + 5 * (1 - point.age)
          to.strokeStyle = '#fff'
          to.stroke()
          to.lineWidth = 1 + 5 * (1 - point.age)
          to.strokeStyle = colour
          to.stroke()
        })
      }
    }
    frame()
    return life.close
  })
  return <canvas ref={draw} className="ao-lasers" width={width} height={height} />
}
