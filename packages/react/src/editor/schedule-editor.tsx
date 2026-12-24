import type { CalendarInput } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { CellField } from './table-editor.tsx'

interface Input extends Controls {
  readonly frame: WorldFrame
  readonly plan: CalendarInput
  readonly revision: number
}
export function ScheduleEditor({ frame, plan, revision, send }: Input): ReactNode {
  const { id } = frame,
    { tasks, links } = plan
  const save = (next: Partial<CalendarInput>, says: string) =>
    send([{ edit: 'setCalendar', id, calendar: { ...plan, ...next } }], says, revision)
  const nameOf = (task: string) => tasks.find((one) => one.id === task)?.label ?? task
  return (
    <section className="ao-panel-part" aria-label="Schedule">
      <h3 className="ao-panel-title">Schedule</h3>
      {tasks.map((task, at) => {
        const change = (next: Partial<typeof task>) =>
          save({ tasks: tasks.with(at, { ...task, ...next }) }, 'Change task')
        // Moving a day also moves the tasks that wait for this one.
        const move = (start: string, end: string) =>
          send(
            [{ edit: 'setCalendar', id, calendar: { kind: 'resize', id: task.id, start, end } }],
            'Move task',
            revision,
          )
        return (
          <div key={task.id} className="ao-board-task-row">
            <CellField
              key={task.label}
              says={`Task ${at + 1}`}
              value={task.label}
              save={(label) => change({ label })}
            />
            <CellField
              key={`s${task.start}`}
              type="date"
              says={`Start of ${task.label}`}
              value={task.start}
              save={(start) => move(start, task.end < start ? start : task.end)}
            />
            <CellField
              key={`e${task.end}`}
              type="date"
              says={`End of ${task.label}`}
              value={task.end}
              save={(end) => move(task.start > end ? end : task.start, end)}
            />
            <IconPress
              icon="bin"
              says={`Delete ${task.label}`}
              off={tasks.length === 1}
              onPress={() =>
                save(
                  {
                    tasks: tasks.toSpliced(at, 1),
                    links: links.filter((link) => link.from !== task.id && link.to !== task.id),
                  },
                  'Delete task',
                )
              }
            />
          </div>
        )
      })}
      {links.map((link) => (
        <p key={`${link.from}/${link.to}`} className="ao-quiet">
          {nameOf(link.to)} waits for {nameOf(link.from)}
        </p>
      ))}
      <Press
        icon="plus"
        says="Task"
        look="plain"
        onPress={() => {
          const last = tasks.reduce((latest, task) => (task.end > latest ? task.end : latest), tasks[0]?.end ?? '')
          const day = (after: number) => new Date(Date.parse(last) + after * 86_400_000).toISOString().slice(0, 10)
          const lane = Math.max(...tasks.map((task) => task.lane)) + 1
          const task = {
            id: `r_${crypto.randomUUID().slice(0, 8)}`,
            label: 'New task',
            start: day(1),
            end: day(2),
            lane,
          }
          save({ tasks: [...tasks, task] }, 'Add task')
        }}
      />
    </section>
  )
}
