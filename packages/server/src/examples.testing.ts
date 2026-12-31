import { createCanvas } from '@napi-rs/canvas'
import { expect } from 'vitest'
import type { ActionName } from './actions/index.ts'
import type { Said } from './crew.ts'

const paint = createCanvas(40, 20)
paint.getContext('2d').fillRect(0, 0, 20, 20)
export const photo = (await paint.encode('png')).toString('base64')

/**
 * Every action, done over MCP and over HTTP. A new one does not compile until it has an example here. The example
 * has to do what it says, may be sent twice, and is told to Agent Access. Who may do it is in access.test.ts.
 */
export interface World {
  readonly board: string
  /** The change that put the frames there. The board is at revision 1. */
  readonly change: string
  readonly folder: string
  readonly template: string
  /** The ID of a private note. No two boards have the same. */
  readonly note: string
  /** What `first` gave. */
  readonly made: Said
}
export type Call = (name: ActionName, input: object) => Promise<Said>
export interface Example {
  /** What has to be there already. */
  readonly first?: (call: Call, world: World) => Promise<unknown>
  readonly input: (world: World) => object
  /** A part of the answer. */
  readonly gives: (world: World) => object
  /** What somebody finds out afterwards who asks this. Every action that changes something has it. */
  readonly leaves?: (world: World, given: Said) => readonly [name: ActionName, input: object, found: object]
  /** When it is sent once more: the same answer and nothing new, a refusal, or why another answer is right. */
  readonly again: 'same' | 'refused' | { readonly because: string }
}
export const any = expect.anything(),
  containing = (part: object) => expect.objectContaining(part),
  list = (some: unknown[]) => expect.arrayContaining(some)
const newOne = { because: 'It makes another one, which its person can delete' }
export const add = (id: string, label: string, x = 0) => ({
  edit: 'addFrame',
  id,
  x,
  y: 0,
  width: 200,
  height: 100,
  label,
})
const readBack = ({ board }: { board: string }, found: object) => ['read_board', { board }, found] as const
const startVote: Example['first'] = async (call, { board }) =>
  (await call('start_vote', { board, frames: ['b_1'], each: 2 })).vote
const startNotes: Example['first'] = (call, { board }) => call('start_private_notes', { board })
const writeNote: Example['first'] = async (call, { board, note }) => {
  await call('start_private_notes', { board })
  await call('write_private_note', { board, id: note, x: 0, y: 300, words: 'Mine' })
}
const file = JSON.stringify({
  ...{ format: 'agent-whiteboard', version: 1 },
  board: {
    ...{ version: 1, title: 'From a file' },
    frames: [{ ...add('b_7', 'Kept'), edit: undefined, parent: null, clip: true, locked: false }],
  },
})

export const examples: Readonly<Record<ActionName, Example>> = {
  list_boards: {
    input: () => ({ text: 'prepared' }),
    gives: ({ board, folder }) => ({
      boards: list([containing({ id: board, title: 'Prepared' })]),
      folders: list([containing({ id: folder })]),
    }),
    again: 'same',
  },
  create_board: {
    input: () => ({ title: 'New' }),
    gives: () => ({ board: any, revision: 0, address: expect.stringContaining('http://localhost:4400/#a_') }),
    leaves: (_, { board }) => readBack({ board }, { title: 'New', yourRole: 'owner', frames: [] }),
    again: newOne,
  },
  read_object: {
    input: ({ board }) => ({ board, object: 'b_1' }),
    gives: ({ board }) => ({ board, revision: 1, item: { id: 'b_1', label: 'Start' } }),
    again: 'same',
  },
  read_board: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ title: 'Prepared', yourRole: 'owner', mayEdit: true, revision: 1, frames: [{ id: 'b_1' }] }),
    again: 'same',
  },
  list_comments: {
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, comments: [{ text: 'Too early?', open: true }] }),
    again: 'same',
  },
  list_edits: {
    input: () => ({ names: ['moveFrame'] }),
    gives: () => ({ edits: [{ edit: 'moveFrame', input: { required: list(['id', 'x', 'y']) } }] }),
    again: 'same',
  },
  edit_board: {
    input: ({ board }) => ({
      ...{ board, revision: 1, says: 'Add and move', changeId: 'once' },
      edits: [add('b_3', 'Third', 900), { edit: 'moveFrame', id: 'b_1', x: 40, y: 20 }],
    }),
    gives: () => ({ revision: 2, change: any, made: ['b_3'] }),
    leaves: (world) =>
      readBack(world, { revision: 2, frames: list([containing({ id: 'b_1', x: 40 }), containing({ id: 'b_3' })]) }),
    again: 'same',
  },
  undo_change: {
    input: ({ board, change }) => ({ board, change, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: (world) => readBack(world, { revision: 2, frames: [] }),
    again: 'same',
  },
  board_history: {
    input: ({ board }) => ({ board }),
    gives: ({ change }) => ({ changes: [{ id: change, revision: 1, says: 'Prepare', via: 'agent' }] }),
    again: 'same',
  },
  rename_board: {
    input: ({ board }) => ({ board, title: 'Renamed' }),
    gives: ({ board }) => ({ board, title: 'Renamed' }),
    leaves: (world) => readBack(world, { title: 'Renamed', revision: 1 }),
    again: 'same',
  },
  duplicate_board: {
    input: ({ board }) => ({ board, title: 'Second' }),
    gives: () => ({ board: any, revision: 0 }),
    leaves: (_, { board }) =>
      readBack({ board }, { title: 'Second', frames: list([containing({ label: 'Start' })]), comments: [] }),
    again: newOne,
  },
  list_versions: {
    first: (call, { board }) => call('name_version', { board, name: 'Before' }),
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, versions: [{ revision: 1, name: 'Before' }] }),
    again: 'same',
  },
  name_version: {
    input: ({ board }) => ({ board, name: 'Agreed', version: 1 }),
    gives: () => ({ version: 1, name: 'Agreed' }),
    leaves: ({ board }) => ['list_versions', { board }, { versions: [{ revision: 1, name: 'Agreed' }] }],
    again: 'same',
  },
  compare_versions: {
    input: ({ board }) => ({ board, from: 0 }),
    gives: () => ({ from: 0, to: 1, changes: list([containing({ id: 'b_1', kind: 'added' })]) }),
    again: 'same',
  },
  restore_version: {
    input: ({ board }) => ({ board, version: 0, revision: 1, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: (world) => readBack(world, { revision: 2, frames: [] }),
    again: 'same',
  },
  read_meeting: {
    first: (call, { board }) => call('set_timer', { board, do: 'start', seconds: 60 }),
    input: ({ board }) => ({ board }),
    gives: () => ({ timer: { running: true, length: 60_000 }, vote: null }),
    again: { because: 'The time runs' },
  },
  set_timer: {
    input: ({ board }) => ({ board, do: 'start', seconds: 60 }),
    gives: () => ({ timer: { running: true, length: 60_000 } }),
    leaves: ({ board }) => ['read_meeting', { board }, { timer: { running: true, length: 60_000 } }],
    again: { because: 'The timer starts anew' },
  },
  start_vote: {
    input: ({ board }) => ({ board, frames: ['b_1'], each: 2 }),
    gives: () => ({ vote: { state: 'open', each: 2, frames: ['b_1'] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: { state: 'open' } }],
    again: 'refused',
  },
  close_vote: {
    first: startVote,
    input: ({ board, made }) => ({ board, vote: made.id }),
    gives: () => ({ vote: { state: 'closed', totals: [{ frame: 'b_1', label: 'Start' }] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: { state: 'closed' } }],
    again: 'same',
  },
  start_private_notes: {
    input: ({ board }) => ({ board }),
    gives: () => ({ privateNotes: { notes: [] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { privateNotes: { notes: [] } }],
    again: 'same',
  },
  write_private_note: {
    first: startNotes,
    input: ({ board, note }) => ({ board, id: note, x: 0, y: 300, words: 'Mine' }),
    gives: ({ note }) => ({ id: note }),
    leaves: ({ board, note }) => ['read_meeting', { board }, { privateNotes: { notes: [{ id: note, x: 0, y: 300 }] } }],
    again: 'same',
  },
  delete_private_note: {
    first: writeNote,
    input: ({ board, note }) => ({ board, note }),
    gives: () => ({ privateNotes: { notes: [] } }),
    leaves: ({ board }) => ['read_meeting', { board }, { privateNotes: { notes: [] } }],
    again: 'same',
  },
  reveal_private_notes: {
    first: writeNote,
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 2 }),
    leaves: ({ board, note }) => ['read_board', { board, ids: [note] }, { frames: [{ id: note, label: 'Mine' }] }],
    again: 'refused',
  },
  export_svg: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ leftOut: [], svg: expect.stringMatching(/viewBox="0 0 248 148"/) }),
    again: 'same',
  },
  look_at_board: {
    input: ({ board }) => ({ board, ids: ['b_1'], size: 200 }),
    gives: () => ({ revision: 1, region: { width: any }, scale: any }),
    again: 'same',
  },
  check_board: {
    input: ({ board }) => ({ board }),
    gives: () => ({ revision: 1, findings: list([containing({ fault: 'overlap', ids: ['b_2', 'b_1'] })]) }),
    again: 'same',
  },
  plan_layout: {
    input: ({ board }) => ({ board, ids: ['b_1', 'b_2'], layout: 'grid' }),
    gives: () => ({ revision: 1, frames: list([containing({ id: 'b_2', x: any })]) }),
    again: 'same',
  },
  export_file: {
    input: ({ board }) => ({ board, format: 'board' }),
    gives: () => ({ name: any, text: expect.stringContaining('Start'), leftOut: any }),
    again: 'same',
  },
  read_picture: {
    input: ({ board }) => ({ board, frame: 'b_p' }),
    gives: () => ({ revision: 1, type: 'image/png', data: photo, across: 40, alt: 'Two halves' }),
    again: 'same',
  },
  open_board_file: {
    input: () => ({ file }),
    gives: () => ({ board: any, revision: 0 }),
    leaves: (_, { board }) => readBack({ board }, { title: 'From a file', frames: [{ label: 'Kept' }] }),
    again: newOne,
  },
  import_file: {
    input: ({ board }) => ({ board, kind: 'table', source: 'Name,Age\nAnn,41', label: 'People', changeId: 'once' }),
    gives: () => ({ revision: 2 }),
    leaves: ({ board }) => ['read_board', { board, text: 'Ann' }, { frames: [{ label: 'People' }] }],
    again: 'same',
  },
  upload_picture: {
    input: () => ({ data: photo }),
    gives: () => ({ upload: expect.stringMatching(/^p_/) }),
    leaves: ({ board }, { upload }) => [
      'edit_board',
      {
        board,
        revision: 1,
        says: 'x',
        edits: [{ edit: 'insertPicture', upload, x: 0, y: 900, width: 50, label: 'P' }],
      },
      { revision: 2 },
    ],
    again: { because: 'It is kept once more for a few minutes' },
  },
  remove_hidden_part: {
    input: ({ board }) => ({ board, revision: 1, frame: 'b_p', changeId: 'once' }),
    gives: () => ({ revision: 2, change: any }),
    leaves: ({ board }) => ['read_picture', { board, frame: 'b_p' }, { across: 20, alt: 'Two halves' }],
    again: 'same',
  },
  list_templates: {
    input: () => ({}),
    gives: ({ template }) => ({
      ready: list([containing({ template: 'kanban' })]),
      kept: list([containing({ template, title: 'Kept' })]),
    }),
    again: 'same',
  },
  insert_template: {
    input: ({ board, template }) => ({ board, revision: 1, template, changeId: 'once' }),
    gives: () => ({ revision: 2, change: any, made: [any] }),
    leaves: ({ board }, { made }) => ['read_board', { board, ids: made }, { frames: [{ label: 'Start' }] }],
    again: 'same',
  },
  save_template: {
    input: ({ board }) => ({ board, frames: ['b_2'], title: 'Mine' }),
    gives: () => ({ template: any }),
    leaves: (_, { template }) => ['list_templates', {}, { kept: list([containing({ template, title: 'Mine' })]) }],
    again: newOne,
  },
  delete_template: {
    input: ({ template }) => ({ template }),
    gives: () => ({}),
    leaves: ({ template }) => ['delete_template', { template }, { refused: 'not_there' }],
    again: 'refused',
  },
  list_people: {
    input: ({ board }) => ({ board }),
    gives: () => ({ people: [{ role: 'owner', isHere: false }] }),
    again: 'same',
  },
  show_reaction: {
    input: ({ board }) => ({ board, emoji: '👍', at: { x: 0, y: 0 } }),
    gives: () => ({ people: [] }),
    again: { because: 'It is shown once more, and nothing is kept' },
  },
  show_place: {
    input: ({ board }) => ({ board, ids: ['b_1'] }),
    gives: () => ({ people: [] }),
    again: { because: 'It is shown once more, and nothing is kept' },
  },
  clear_vote: {
    first: startVote,
    input: ({ board, made }) => ({ board, vote: made.id }),
    gives: () => ({}),
    leaves: ({ board }) => ['read_meeting', { board }, { vote: null }],
    again: 'refused',
  },
  file_board: {
    input: ({ board, folder }) => ({ board, starred: true, folder }),
    gives: ({ board, folder }) => ({ board, starred: true, folder }),
    leaves: ({ board, folder }) => ['list_boards', { folder }, { boards: [{ id: board, starred: true }] }],
    again: 'same',
  },
  change_folder: {
    input: ({ folder }) => ({ do: 'rename', folder, name: 'Other' }),
    gives: ({ folder }) => ({ folder, name: 'Other' }),
    leaves: ({ folder }) => ['list_boards', {}, { folders: list([containing({ id: folder, name: 'Other' })]) }],
    again: 'same',
  },
  trash_board: {
    input: ({ board }) => ({ board }),
    gives: ({ board }) => ({ board, isInTrash: true }),
    leaves: ({ board }) => ['read_board', { board }, { refused: 'not_there' }],
    again: 'refused',
  },
  list_trash: {
    first: (call, { board }) => call('trash_board', { board }),
    input: () => ({}),
    gives: ({ board }) => ({ boards: list([containing({ id: board })]) }),
    again: 'same',
  },
  bring_back_board: {
    first: (call, { board }) => call('trash_board', { board }),
    input: ({ board }) => ({ board }),
    gives: ({ board }) => ({ board, address: `http://localhost:4400/#${board}` }),
    leaves: (world) => readBack(world, { revision: 1 }),
    again: 'refused',
  },
}
