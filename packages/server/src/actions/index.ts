/** All that an agent or a program can do. The MCP tools, the HTTP API and its description are made from these. */
import { boardActions } from './boards.ts'
import { fileActions } from './files.ts'
import { meetingActions } from './meetings.ts'
import { shelfActions } from './shelf.ts'
import { templateActions } from './templates.ts'
import { togetherActions } from './together.ts'
import { versionActions } from './versions.ts'

export const actions = [
  ...boardActions,
  ...versionActions,
  ...meetingActions,
  ...fileActions,
  ...templateActions,
  ...togetherActions,
  ...shelfActions,
] as const
export type ActionName = (typeof actions)[number]['name']
