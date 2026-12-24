import type { CalendarInput } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { CellField } from './cell-field.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { oneMore } from './work-actions.ts'

/** A whole number that somebody typed, from 0. */
const whole = (typed: string): number => Math.max(0, Math.round(Number(typed)) || 0)

interface Input extends Controls {
  readonly frame: WorldFrame
  readonly plan: CalendarInput
}
export function ScheduleEditor({ frame, plan, send }: Input): ReactNode {
  const { id } = frame,
    { tasks, links } = plan
  const one = (edit: Command, says: string) => send([edit], says)
  const nameOf = (task: string) => tasks.find((one) => one.id === task)?.label ?? task
  return (
    <section className="ao-panel-part" aria-label={phrase('Schedule')}>
      <h3 className="ao-panel-title">{phrase('Schedule')}</h3>
      {tasks.map(({ id: task, label, start, end, lane }, at) => (
        <div key={task} className="ao-board-task-row">
          <CellField
            key={label}
            says={phrase('Task {at}', { at: at + 1 })}
            value={label}
            save={(label) => one({ edit: 'setTask', id, task, label }, 'Rename task')}
          />
          <span className="ao-board-task-lane">
            {phrase('Row')}
            <CellField
              key={lane}
              type="number"
              says={phrase('Row of {label}', { label })}
              value={String(lane + 1)}
              save={(typed) =>
                one({ edit: 'setTask', id, task, lane: Math.max(0, whole(typed) - 1) }, 'Move task to another row')
              }
            />
          </span>
          <CellField
            key={`s${start}`}
            type="date"
            says={phrase('Start of {label}', { label })}
            value={start}
            save={(start) => one({ edit: 'setTask', id, task, start, end: end < start ? start : end }, 'Move task')}
          />
          <CellField
            key={`e${end}`}
            type="date"
            says={phrase('End of {label}', { label })}
            value={end}
            save={(end) => one({ edit: 'setTask', id, task, start: start > end ? end : start, end }, 'Move task')}
          />
          <IconPress
            icon="bin"
            says={phrase('Delete {label}', { label })}
            off={tasks.length === 1}
            onPress={() => one({ edit: 'deleteTask', id, task }, 'Delete task')}
          />
        </div>
      ))}
      {links.map(({ from, to, lag }) => (
        <p key={`${from}/${to}`} className="ao-board-wait">
          <span>{phrase('{to} waits for {from}, free days between', { to: nameOf(to), from: nameOf(from) })}</span>
          <CellField
            key={lag}
            type="number"
            says={phrase('Free days between {from} and {to}', { from: nameOf(from), to: nameOf(to) })}
            value={String(lag)}
            save={(typed) =>
              one({ edit: 'linkTasks', id, from, to, lag: whole(typed) }, 'Change how long a task waits')
            }
          />
          <IconPress
            icon="close"
            says={phrase('{to} no longer waits for {from}', { to: nameOf(to), from: nameOf(from) })}
            onPress={() => one({ edit: 'unlinkTasks', id, from, to }, 'Unlink tasks')}
          />
        </p>
      ))}
      {tasks.length < 2 ? null : (
        <label className="ao-field">
          {phrase('Let a task wait')}
          <select
            className="ao-input"
            value=""
            onChange={(event) => {
              const [from, to] = event.currentTarget.value.split('/')
              if (from !== undefined && to !== undefined) one({ edit: 'linkTasks', id, from, to }, 'Link tasks')
            }}
          >
            <option value="">{phrase('Choose two tasks')}</option>
            {tasks.flatMap((from) =>
              tasks
                .filter((to) => to !== from && !links.some((link) => link.from === from.id && link.to === to.id))
                .map((to) => (
                  <option key={`${from.id}/${to.id}`} value={`${from.id}/${to.id}`}>
                    {phrase('{to} waits for {from}', { to: to.label, from: from.label })}
                  </option>
                )),
            )}
          </select>
        </label>
      )}
      <Press
        icon="plus"
        says={phrase('Task')}
        look="plain"
        onPress={() => {
          const more = oneMore(frame, [])
          if (more !== undefined) send(more.edits, more.says)
        }}
      />
    </section>
  )
}
