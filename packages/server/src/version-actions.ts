import { isRefusal, isUpTo, trimmed } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { action, board, changeId, framesAtOnce, revision } from './action.ts'
import { newId } from './rules/tokens.ts'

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
    async ({ boards, versions }, actor, { board }) => {
      const role = await boards.access(actor, board)
      return isRefusal(role)
        ? role
        : { revision: (await boards.read(board)).revision, versions: await versions.list(board) }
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
      name: trimmed.check(isUpTo(120)),
      version: Schema.optional(
        revision.annotate({ description: 'The revision to name. Leave it out for the board as it is' }),
      ),
    },
    async ({ boards, versions }, actor, { board, name, version }) => {
      const may = await boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const at = version ?? (await boards.read(board)).revision
      return (await versions.name(actor, board, at, name)) ?? { version: at, name }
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
    {
      board,
      from: revision,
      to: Schema.optional(revision.annotate({ description: 'Leave it out to compare with the board as it is' })),
    },
    async ({ boards, versions }, actor, { board, from, to }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const until = to ?? (await boards.read(board)).revision,
        found = await versions.differences(board, from, until)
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
      version: revision.annotate({ description: 'The revision to go back to' }),
      revision: revision.annotate({
        description: 'The newest revision you have seen. The restore is refused if there is a newer one',
      }),
      changeId,
    },
    async ({ boards }, actor, { board, version, revision, changeId }) => {
      const change = await boards.restore(actor, board, {
        revision: version,
        latest: revision,
        changeId: changeId ?? newId(''),
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id }
    },
  ),
] as const
