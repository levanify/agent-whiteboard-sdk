import type { Action } from './action.ts'
import { boardActions } from './board-actions.ts'
import { fileActions } from './file-actions.ts'
import { meetingActions } from './meeting-actions.ts'
import { shelfActions } from './shelf-actions.ts'
import { templateActions } from './template-actions.ts'
import { togetherActions } from './together-actions.ts'
import { versionActions } from './version-actions.ts'

const all = [
  ...boardActions,
  ...versionActions,
  ...meetingActions,
  ...fileActions,
  ...templateActions,
  ...togetherActions,
  ...shelfActions,
] as const
export type ActionName = (typeof all)[number]['name']
/** All that an agent or a program can do. The MCP tools, the HTTP API and its description are made from these. */
export const actions: readonly (Action & { readonly name: ActionName })[] = all
