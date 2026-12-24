import { frameGroup } from '@agent-whiteboard/engine'
import type { TemplateShelf } from '@agent-whiteboard/react'
import { z } from 'zod'
import { ask, made, nothing } from './server.ts'

const kept = z.object({ templates: z.array(made.extend({ title: z.string() })) })
/** The templates this person keeps on the server, and how to keep more from a board. */
export const shelfFor = (board: string): TemplateShelf => ({
  list: async () => (await ask('GET', '/api/templates', kept)).templates,
  content: (id) => ask('GET', `/api/templates/${id}`, frameGroup),
  save: (frames, title) => ask('POST', '/api/templates', made, { board, frames, title }),
  remove: (id) => ask('DELETE', `/api/templates/${id}`, nothing),
})
