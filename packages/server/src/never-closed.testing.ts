/** A program that uses a whiteboard, has a board drawn, and forgets to close it. Its arguments: a database, and what to do. */
import { crew } from './crew.ts'
import { createWhiteboard } from './index.ts'

const origin = 'http://localhost:4400',
  staff = crew(origin),
  ann = staff.join('ann'),
  { app } = await createWhiteboard({ origin, people: staff.people, database: process.argv[2] ?? '' })
const headers = { Authorization: `Bearer ${staff.people.allow(ann.id)}`, 'Content-Type': 'application/json' },
  made = await app.request('/v1/boards', { method: 'POST', headers, body: '{"title":"Plan"}' }),
  { board } = await made.json(),
  drawn = await app.request(`/v1/boards/${board}/picture`, { headers })
await drawn.arrayBuffer()
process.stdout.write(`${drawn.status} ${drawn.headers.get('content-type')}`)
