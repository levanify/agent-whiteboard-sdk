import { isRefusal } from '@agent-whiteboard/engine'
import { z } from 'zod'
import { action, board, changeId, framesAtOnce, revision } from './action.ts'
import { newId } from './tokens.ts'

/** The earlier versions of a board. */
export const versionActions = [
  action(
    {
      name: 'list_versions',
      kit: {},
      says: 'The named versions of a board, newest first, and the revision it is at now. Every other revision in board_history can be looked at and restored too.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/versions',
    },
    { board },
    ({ boards, versions }, actor, { board }) => {
      const role = boards.access(actor, board)
      return isRefusal(role) ? role : { revision: boards.read(board).revision, versions: versions.list(board) }
    },
  ),
  action(
    {
      name: 'name_version',
      says: 'Name a moment of the board so that people find it again, such as before a large change. An empty name takes the name away.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/versions',
    },
    {
      board,
      name: z.string().trim().max(120),
      version: revision.optional().describe('The revision to name. Leave it out for the board as it is'),
    },
    ({ boards, versions }, actor, { board, name, version }) => {
      const may = boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const at = version ?? boards.read(board).revision
      return versions.name(actor, board, at, name) ?? { version: at, name }
    },
  ),
  action(
    {
      name: 'compare_versions',
      kit: {},
      says: 'What changed between two revisions of a board, in plain words.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/differences',
    },
    { board, from: revision, to: revision.optional().describe('Leave it out to compare with the board as it is') },
    ({ boards, versions }, actor, { board, from, to }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const until = to ?? boards.read(board).revision,
        found = versions.differences(board, from, until)
      if (isRefusal(found)) return found
      const shown = found.slice(0, framesAtOnce)
      return {
        from,
        to: until,
        count: found.length,
        changes: shown.map(({ id, kind, says }) => ({ id, kind, says })),
      }
    },
  ),
  action(
    {
      name: 'restore_version',
      says: 'Put the frames and connectors back as they were at an earlier revision. It is one new change that undo_change takes back, and the history stays. It also takes away what others did since: compare_versions shows what.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/restore',
    },
    {
      board,
      version: revision.describe('The revision to go back to'),
      revision: revision.describe('The newest revision you have seen. The restore is refused if there is a newer one'),
      changeId,
    },
    ({ boards }, actor, { board, version, revision, changeId }) => {
      const change = boards.restore(actor, board, {
        revision: version,
        latest: revision,
        changeId: changeId ?? newId(''),
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id }
    },
  ),
] as const
