import { expect, test } from 'vitest'
import { type BoardEdit, boards, contentMarks, isRefusal, type Refusal, scene } from '../../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample() {
  let id = 0
  const session = boards.create('Plan', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_p', label: 'Plan', x: 0, y: 0, width: 480, height: 128, clip: true },
      { edit: 'addTask', id: 'b_p', task: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03' },
      {
        edit: 'addTask',
        id: 'b_p',
        task: 'r_2',
        label: 'Test',
        start: '2026-07-04',
        end: '2026-07-05',
        after: ['r_1'],
      },
    ]),
  )
  const frame = () => {
    const [found] = scene(session.reader)
    if (found?.calendar === undefined) throw new Error('No schedule')
    return found
  }
  const dates = () => frame().calendar?.tasks.map(({ id, start, end }) => [id, start.slice(5), end.slice(5)].join(' '))
  return { session, frame, dates, edit: (edit: BoardEdit) => session.edit([edit]) }
}

test('one task gets longer and those that wait for it move along, with one undo', () => {
  const { edit, dates, session } = sample()
  const before = session.save()
  value(edit({ edit: 'setTask', id: 'b_p', task: 'r_1', end: '2026-07-06' }))
  expect(dates()).toEqual(['r_1 07-01 07-06', 'r_2 07-07 07-08'])
  value(session.undo())
  expect(session.save()).toEqual(before)
})

test('says why a task cannot start before the one it waits for', () => {
  const { edit } = sample()
  expect(edit({ edit: 'setTask', id: 'b_p', task: 'r_2', start: '2026-07-02' })).toMatchObject({
    message: '“Test” waits for “Build”, so it can start on 2026-07-04 at the earliest',
  })
})

test('tasks are added, linked, unlinked and deleted one at a time, and the frame keeps room for them', () => {
  const { edit, frame, dates, session } = sample()
  const before = session.save(),
    { height } = frame()
  value(edit({ edit: 'addTask', id: 'b_p', task: 'r_3', label: 'Ship', start: '2026-07-01', end: '2026-07-01' }))
  expect(frame().height).toBe(height + 28)
  value(edit({ edit: 'linkTasks', id: 'b_p', from: 'r_2', to: 'r_3', lag: 1 }))
  expect(dates()).toContain('r_3 07-07 07-07')
  expect(edit({ edit: 'linkTasks', id: 'b_p', from: 'r_3', to: 'r_1' })).toMatchObject({ refused: 'invalid' })
  value(edit({ edit: 'unlinkTasks', id: 'b_p', from: 'r_1', to: 'r_2' }))
  value(edit({ edit: 'deleteTask', id: 'b_p', task: 'r_2' }))
  expect(frame().calendar).toMatchObject({ tasks: [{ id: 'r_1' }, { id: 'r_3' }], links: [] })
  for (let step = 0; step < 4; step++) value(session.undo())
  expect(session.save()).toEqual(before)
})

test('shows an arrow for each link, and a line for today only when it is in the schedule', () => {
  const { frame } = sample()
  const arrows = contentMarks(frame(), '2026-07-02')?.filter(
    (mark) => mark.tag === 'path' && mark.at['fill'] !== 'none',
  )
  expect(arrows).toHaveLength(1)
  const says = (today: string) => contentMarks(frame(), today)?.map((mark) => mark.text)
  expect(says('2026-07-02')).toContain('Today')
  expect(says('2026-08-02')).not.toContain('Today')
})
