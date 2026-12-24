import { board as boardType, describeBoard, isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Parts } from './http.ts'
import type { Actor } from './people.ts'
import { svgOf } from './picture.ts'
import { newId } from './tokens.ts'

type Result = object | Refusal
/** One thing an agent can do. The MCP tools, the HTTP API and its description are all made from these. */
export interface Action {
  readonly name: string
  readonly says: string
  readonly reads: boolean
  readonly method: 'GET' | 'POST'
  /** Under /v1. A part such as :board is taken from the input. */
  readonly path: string
  readonly input: z.ZodObject
  readonly run: (parts: Parts, actor: Actor, input: unknown) => Result | Promise<Result>
}
function action<Shape extends z.ZodRawShape>(
  about: Omit<Action, 'input' | 'run'>,
  shape: Shape,
  run: (parts: Parts, actor: Actor, input: z.output<z.ZodObject<Shape, z.core.$strict>>) => Result | Promise<Result>,
): Action {
  const input = z.strictObject(shape)
  return {
    ...about,
    input,
    run: (parts, actor, given) =>
      about.reads || actor.mayEdit
        ? run(parts, actor, input.parse(given))
        : refuse('not_allowed', 'This key is for reading only'),
  }
}

const board = z.string().describe('The ID of a board, a_...')
const revision = z.int().nonnegative()
const region = z
  .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
  .describe('A part of the board, in board units')
const title = z.string().trim().min(1).max(200)
const changeId = z
  .string()
  .min(8)
  .max(100)
  .optional()
  .describe('Your own ID for this change. Sent twice with the same one, it happens once')
const framesAtOnce = 200

export const actions: readonly Action[] = [
  action(
    {
      name: 'list_boards',
      says: 'The boards this person can open, newest change first.',
      reads: true,
      method: 'GET',
      path: '/boards',
    },
    {},
    ({ boards, origin }, actor) => ({
      boards: boards.list(actor).map((one) => ({ ...one, address: `${origin}/#${one.id}` })),
    }),
  ),
  action(
    {
      name: 'create_board',
      says: 'Make an empty board. Only this person can open it until they share it.',
      reads: false,
      method: 'POST',
      path: '/boards',
    },
    { title },
    ({ boards, origin }, actor, { title }) => {
      const made = boards.create(actor, title)
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'read_board',
      says: 'Frames, connectors and comments with their IDs and places. Read a large board in parts: by region, by ID or by a text to look for. Pass revision on to edit_board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board',
    },
    {
      board,
      region: region.optional(),
      ids: z.array(z.string()).max(500).optional(),
      text: z.string().min(1).max(200).optional(),
      after: z.int().nonnegative().default(0).describe('How many frames to skip: "next" of the reply before'),
    },
    ({ boards }, actor, { board, after, region, ids, text }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = boards.read(board)
      const found = describeBoard(reader, {
        ...(region === undefined ? {} : { region }),
        ...(ids === undefined ? {} : { ids }),
        ...(text === undefined ? {} : { text }),
      })
      const frames = found.frames.slice(after, after + framesAtOnce),
        shown = new Set<string>(frames.map((frame) => frame.id)),
        isWhole = frames.length === found.frames.length
      return {
        title: boards.title(board),
        yourRole: role,
        revision,
        frames,
        connectors: isWhole
          ? found.connectors
          : found.connectors.filter(({ from, to }) => shown.has(from.id) || shown.has(to.id)),
        comments: isWhole ? found.comments : found.comments.filter(({ at }) => shown.has(at.split('/')[0] ?? '')),
        ...(after + framesAtOnce < found.frames.length
          ? { next: after + framesAtOnce, frameCount: found.frames.length }
          : {}),
      }
    },
  ),
  action(
    {
      name: 'list_edits',
      says: 'What edit_board can do, each with an example. Name some to get their exact input as JSON Schema.',
      reads: true,
      method: 'GET',
      path: '/edits',
    },
    { names: z.array(z.string()).max(40).optional() },
    (_parts, _actor, { names }) => ({
      edits: boardType.edits
        .filter((edit) => names === undefined || names.includes(edit.name))
        .map((edit) => ({
          edit: edit.name,
          says: edit.says,
          example: { edit: edit.name, ...(edit.example as object) },
          ...(names === undefined
            ? {}
            : { input: z.toJSONSchema(edit.input, { io: 'input', unrepresentable: 'any' }) }),
        })),
    }),
  ),
  action(
    {
      name: 'edit_board',
      says: 'Make a batch of edits, completely or not at all. The reply has the new revision and the IDs that were made.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/edits',
    },
    {
      board,
      revision: revision.describe('From read_board, create_board or your last edit_board'),
      edits: z
        .array(z.looseObject({ edit: z.string().max(60) }))
        .min(1)
        .max(1_000),
      says: z.string().trim().min(1).max(300).describe('What you did, in a few words. People see it in the history'),
      changeId,
    },
    ({ boards }, actor, { board, revision, edits, says, changeId }) => {
      const may = boards.access(actor, board, 'commenter')
      if (isRefusal(may)) return may
      const { reader } = boards.read(board),
        ids = () => [...reader.frames.keys(), ...reader.edges.keys()],
        had = new Set<string>(ids())
      const change = boards.edit(actor, board, { changeId: changeId ?? newId(''), says, edits, baseRevision: revision })
      if (isRefusal(change)) return change
      return { revision: change.revision, change: change.id, made: ids().filter((id) => !had.has(id)) }
    },
  ),
  action(
    {
      name: 'undo_change',
      says: 'Take back one change of this person or their agents. It is refused if others have built on it.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/undo',
    },
    { board, change: z.string().describe('The ID of a change, h_...'), changeId },
    ({ boards }, actor, { board, change, changeId }) => {
      const undone = boards.undo(actor, board, { undoes: change, connection: 'agent', changeId: changeId ?? newId('') })
      return isRefusal(undone) ? undone : { revision: undone.revision, change: undone.id }
    },
  ),
  action(
    {
      name: 'board_history',
      says: 'Who changed what, newest first.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/history',
    },
    { board, before: revision.optional().describe('Only changes before this revision') },
    ({ boards }, actor, { board, before }) => {
      const role = boards.access(actor, board)
      return isRefusal(role) ? role : { changes: boards.history(board, before) }
    },
  ),
  action(
    {
      name: 'export_svg',
      says: 'The board, or one region of it, as an SVG picture.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/svg',
    },
    { board, region: region.optional() },
    async ({ boards }, actor, { board, region }) => {
      const role = boards.access(actor, board)
      if (isRefusal(role)) return role
      const picture = await svgOf(boards.read(board).reader, region)
      return isRefusal(picture) ? picture : { svg: new TextDecoder().decode(picture.bytes) }
    },
  ),
  action(
    {
      name: 'upload_picture',
      says: 'Keep a PNG, JPEG, GIF or BMP picture of at most 2 MB for 15 minutes. Use the upload ID in an insertPicture edit.',
      reads: false,
      method: 'POST',
      path: '/uploads',
    },
    { data: z.base64().max(2_900_000).describe('The picture as base64') },
    ({ uploads }, actor, { data }) => uploads.add(actor.person.id, new Uint8Array(Buffer.from(data, 'base64'))),
  ),
]
