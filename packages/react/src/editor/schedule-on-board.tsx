import { isRefusal, scheduleLayout, type Viewport } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'

type Plan = NonNullable<WorldFrame['calendar']>
interface Pull {
  readonly task: string
  readonly what: 'move' | 'start' | 'end' | 'link'
  readonly from: { readonly x: number; readonly y: number }
  readonly by: { readonly x: number; readonly y: number }
}
const moved = (day: string, by: number): string =>
  new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10)

/** Drags the bars of a schedule where they stand: the middle moves a task, an end lengthens it, the dot links it. */
export function ScheduleOnBoard({
  frame,
  plan,
  viewport,
  send,
}: Omit<Controls, 'can'> & {
  readonly frame: WorldFrame
  readonly plan: Plan
  readonly viewport: Viewport
}): ReactNode {
  const [pull, setPull] = useState<Pull>(),
    [naming, setNaming] = useState<string>()
  const { zoom } = viewport.camera,
    corner = viewport.project({ space: 'world', x: frame.x, y: frame.y })
  if (isRefusal(corner)) return null
  const { id } = frame,
    { bars, day } = scheduleLayout(frame.width, plan)
  const barAt = ({ x, y }: { readonly x: number; readonly y: number }) =>
    bars.find((bar) => x >= bar.x - 8 && x <= bar.x + bar.width + 8 && y >= bar.y && y <= bar.y + bar.height)
  const days = pull === undefined ? 0 : Math.round(pull.by.x / zoom / day)
  /** The dates that a task gets when it is let go here. */
  const datesOf = ({ start, end }: Plan['tasks'][number], what: Pull['what']) => {
    const [first, last] = [
      what === 'move' || what === 'start' ? moved(start, days) : start,
      what === 'move' || what === 'end' ? moved(end, days) : end,
    ]
    return { start: what === 'start' && first > end ? end : first, end: what === 'end' && last < start ? start : last }
  }
  const pulled = plan.tasks.find((task) => task.id === pull?.task),
    pulledBar = bars.find((bar) => bar.id === pull?.task)
  const handle = (task: string, what: Pull['what']) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      setPull({ task, what, from: { x: event.clientX, y: event.clientY }, by: { x: 0, y: 0 } })
    },
    onPointerMove: (event: PointerEvent) => {
      if (pull?.task !== task || pull.what !== what) return
      event.stopPropagation()
      setPull({ ...pull, by: { x: event.clientX - pull.from.x, y: event.clientY - pull.from.y } })
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (pull?.task !== task || pull.what !== what || pulled === undefined) return
      event.stopPropagation()
      setPull(undefined)
      if (what === 'link') {
        const layer = event.currentTarget.closest('.ao-tasks')
        if (layer === null) return
        const { x, y } = pointIn(layer, event),
          to = barAt({ x: x / zoom, y: y / zoom })?.id
        if (to !== undefined && to !== task) send([{ edit: 'linkTasks', id, from: task, to }], 'Link tasks')
      } else if (days !== 0) {
        const dates = datesOf(pulled, what)
        if (dates.start !== pulled.start || dates.end !== pulled.end)
          send(
            [{ edit: 'setTask', id, task, ...dates }],
            what === 'move' ? 'Move task' : 'Change how long a task takes',
          )
      }
    },
    onPointerCancel: () => setPull(undefined),
    onLostPointerCapture: () => setPull(undefined),
  })
  const next =
    pull !== undefined && pull.what !== 'link' && pulled !== undefined ? datesOf(pulled, pull.what) : undefined
  return (
    <div
      className="ao-tasks"
      style={{ left: corner.x, top: corner.y, width: frame.width * zoom, height: frame.height * zoom }}
    >
      {bars.map((bar) => {
        const task = plan.tasks.find((one) => one.id === bar.id),
          place = { left: bar.x * zoom, top: bar.y * zoom, width: bar.width * zoom, height: bar.height * zoom }
        if (task === undefined) return null
        if (naming === bar.id)
          return (
            <input
              key={bar.id}
              autoFocus
              className="ao-task-name"
              aria-label={phrase('Name of the task')}
              maxLength={2000}
              defaultValue={task.label}
              style={{ ...place, width: Math.max(140, place.width), fontSize: 12 * zoom }}
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                // With the focus on the board again, the next key reaches it.
                if (event.key === 'Enter' || event.key === 'Escape')
                  event.currentTarget.closest<HTMLElement>('.ao-board-canvas')?.focus({ preventScroll: true })
              }}
              onBlur={(event) => {
                const label = event.currentTarget.value
                setNaming(undefined)
                if (label.trim() !== '' && label !== task.label)
                  send([{ edit: 'setTask', id, task: bar.id, label }], 'Rename task')
              }}
            />
          )
        return (
          <div
            key={bar.id}
            className="ao-task"
            data-pulled={pull?.task === bar.id ? 'yes' : undefined}
            title={phrase('{label}: {start} to {end}', { label: task.label, start: task.start, end: task.end })}
            style={place}
            onDoubleClick={(event) => {
              event.stopPropagation()
              setNaming(bar.id)
            }}
          >
            <span className="ao-task-middle" {...handle(bar.id, 'move')} />
            <span className="ao-task-end" data-side="start" {...handle(bar.id, 'start')} />
            <span className="ao-task-end" data-side="end" {...handle(bar.id, 'end')} />
            <span
              className="ao-task-dot"
              title={phrase('Drag to a task that has to wait')}
              {...handle(bar.id, 'link')}
            />
          </div>
        )
      })}
      {next === undefined || pulledBar === undefined || pulled === undefined ? null : (
        <div
          className="ao-task-next"
          style={{
            left: (pulledBar.x + ((Date.parse(next.start) - Date.parse(pulled.start)) / 86_400_000) * day) * zoom,
            top: pulledBar.y * zoom,
            width: ((Date.parse(next.end) - Date.parse(next.start)) / 86_400_000 + 1) * day * zoom,
            height: pulledBar.height * zoom,
          }}
        >
          <span>
            {next.start} – {next.end}
          </span>
        </div>
      )}
      {pull?.what !== 'link' || pulledBar === undefined ? null : (
        <svg className="ao-board-pull" aria-hidden="true">
          <line
            x1={(pulledBar.x + pulledBar.width) * zoom}
            y1={(pulledBar.y + pulledBar.height / 2) * zoom}
            x2={(pulledBar.x + pulledBar.width) * zoom + pull.by.x + 10}
            y2={(pulledBar.y + pulledBar.height / 2) * zoom + pull.by.y}
          />
        </svg>
      )}
    </div>
  )
}
