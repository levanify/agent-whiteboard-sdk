import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { board as boardType } from '@agent-whiteboard/engine'
import { afterAll, expect, test } from 'vitest'
import { z } from 'zod'
import { actions } from './actions.ts'
import { createWhiteboard } from './index.ts'

/** Why something has no equal on the other side. */
interface Except {
  readonly except: string
}
const except = (reason: string): Except => ({ except: reason })
type Table = Readonly<Record<string, string | readonly string[] | Except>>

const editor = 'packages/react/src/editor',
  page = 'app/src/page'
const account = except('An agent has a key, and its person has the account'),
  keys = except('A key never makes, shows or removes keys'),
  sharing = except('Who gets in is for people to decide. Words on a board could talk an agent into it')

/** What a page asks of the server, and the action that does the same for an agent. */
const routes: Table = {
  'GET /healthz': except('For who runs the server'),
  'GET /v1/openapi.json': except('It describes the actions'),
  'GET /fonts/:file': except('Fonts to draw with in a browser'),
  'GET /api/me': account,
  'POST /api/sign-up': account,
  'POST /api/sign-in': account,
  'POST /api/sign-out': account,
  'GET /api/keys': keys,
  'POST /api/keys': keys,
  'DELETE /api/keys/:id': keys,
  'POST /api/invites/accept': sharing,
  'GET /api/boards/:id/invites': sharing,
  'DELETE /api/boards/:id/invites': sharing,
  'POST /api/boards/:id/members': sharing,
  'DELETE /api/boards/:id/members/:person': sharing,
  'GET /api/boards/:id/members': 'list_people',
  'GET /api/templates': 'list_templates',
  'GET /api/templates/:id': 'insert_template',
  'POST /api/templates': 'save_template',
  'DELETE /api/templates/:id': 'delete_template',
  'GET /api/boards': ['list_boards', 'list_trash'],
  'GET /api/search': 'list_boards',
  'POST /api/boards': 'create_board',
  'POST /api/board-files': 'open_board_file',
  'GET /api/boards/:id': 'read_board',
  'PATCH /api/boards/:id': 'rename_board',
  'DELETE /api/boards/:id': 'trash_board',
  'POST /api/boards/:id/bring-back': 'bring_back_board',
  'DELETE /api/trash/:id': except('Nobody can bring it back, so only people delete a board for good'),
  'POST /api/boards/:id/duplicate': 'duplicate_board',
  'GET /api/boards/:id/preview.svg': 'look_at_board',
  'PUT /api/boards/:id/filed': 'file_board',
  'POST /api/folders': 'change_folder',
  'PATCH /api/folders/:id': 'change_folder',
  'DELETE /api/folders/:id': 'change_folder',
  'POST /api/boards/:id/changes': 'edit_board',
  'POST /api/boards/:id/undo': 'undo_change',
  'GET /api/boards/:id/history': 'board_history',
  'GET /api/boards/:id/versions': 'list_versions',
  'GET /api/boards/:id/versions/:revision': ['read_board', 'look_at_board', 'compare_versions'],
  'PUT /api/boards/:id/versions/:revision': 'name_version',
  'GET /api/boards/:id/seen-comments': except('What a person has read is theirs. An agent keeps its own place'),
  'PUT /api/boards/:id/seen-comments': except('What a person has read is theirs. An agent keeps its own place'),
  'POST /api/boards/:id/restore': 'restore_version',
  'POST /api/boards/:id/file': ['export_file', 'export_svg'],
  'GET /api/boards/:id/live': except('An agent has no page to keep up to date. It reads the board again'),
  'POST /api/boards/:id/here': except('It says where a window is. An agent is shown where it works by itself'),
  'POST /api/boards/:id/react': 'show_reaction',
  'POST /api/boards/:id/gather': 'show_place',
  'POST /api/boards/:id/timer': 'set_timer',
  'POST /api/boards/:id/vote': 'start_vote',
  'POST /api/boards/:id/vote/:vote/close': 'close_vote',
  'DELETE /api/boards/:id/vote/:vote': 'clear_vote',
  'POST /api/boards/:id/ballot': except('A ballot is the opinion of a person'),
  'POST /api/boards/:id/round': 'start_private_notes',
  'POST /api/boards/:id/round/:round/reveal': 'reveal_private_notes',
  'POST /api/boards/:id/private-note': 'write_private_note',
  'DELETE /api/boards/:id/private-note/:note': 'delete_private_note',
}
/** Actions that no route of the page stands for, with the file in which a person does the same. */
const placeOf: Table = {
  list_edits: except('People have buttons instead'),
  check_board: except('People see what is wrong. An agent asks, because it does not see the board all the time'),
  import_file: `${page}/import-dialog.tsx`,
  upload_picture: `${editor}/picture-steps.ts`,
  remove_hidden_part: `${editor}/media-controls.tsx`,
  read_meeting: `${editor}/vote.tsx`,
  plan_layout: except('People lay out, look, and undo'),
  list_comments: `${editor}/comments.tsx`,
  read_picture: except('People see the picture, and a browser can save it'),
}

/** Edits that the interface does not make. */
const editsWithout: Readonly<Record<string, string>> = {
  deleteFrames: 'The editor works out all that goes with a frame and shows it in one step',
  duplicateFrames: 'People copy with insertFrames, which also brings things from another board',
  setFrameData: 'It holds what programs need to know, such as an ID in another system',
}
const each = (edit: string, fields: readonly string[], reason: string) =>
  Object.fromEntries(fields.map((field) => [`${edit}.${field}`, reason]))
/** What an edit can take that no part of the interface gives it. */
const fieldsWithout: Readonly<Record<string, string>> = {
  ...each('importFlow', ['source'], 'People use importDiagram, which knows more kinds of diagrams'),
  ...each('labelConnector', ['labelFill'], 'People use styleConnectors'),
  ...each('wrapFrames', ['title', 'room'], 'People name a section on the board, and drag its sides'),
  ...each('fitFrame', ['room', 'only'], 'People drag the sides of a section'),
  ...each('layoutFrames', ['columns', 'gap'], 'People choose a way to lay out, and drag the space between frames'),
  ...each('layoutFrames', ['hold'], 'People lock what has to stay where it is'),
  ...each('setBoardTable', ['merges', 'heading'], 'People use mergeBoardCells and showBoardHeading'),
  ...each('styleFrame', ['degrees', 'flipX', 'flipY'], 'People use restyleFrames and flipFrames'),
  ...each('addCard', ['tags'], 'People use tagFrames'),
  ...each('setCard', ['tags'], 'People use tagFrames'),
  ...each(
    'connectFrames',
    ['labelAt', 'moreLabels', 'dash', 'fromHead', 'labelSize', 'labelColour', 'labelFill', 'opacity', 'flow'],
    'People draw a line first, and then use labelConnector and styleConnectors',
  ),
  ...each(
    'addChart',
    [
      ...['labels', 'values', 'xTitle', 'yTitle', 'rightTitle', 'legend', 'format', 'prefix', 'suffix'],
      ...['colours', 'slices', 'stack', 'lines', 'numbers'],
    ],
    'People add a chart first, and then use setChart',
  ),
}

const root = join(import.meta.dirname, '../../..'),
  read = (file: string) => readFileSync(join(root, file), 'utf8')
const sources = new Map(
  ['packages/react/src', 'app/src'].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
      .map((file) => [join(folder, file), read(join(folder, file))] as const),
  ),
)
const { app, close } = createWhiteboard({ database: ':memory:', origin: 'http://localhost:4400' })
afterAll(close)
const names = actions.map(({ name }) => name),
  named = (table: Table) =>
    Object.values(table).flatMap((one) => (typeof one === 'object' && 'except' in one ? [] : one))

test('for everything a page asks of the server there is an action, or a reason why only people do it', () => {
  const ofAgents = new Set(actions.map(({ method, path }) => `${method} /v1${path}`))
  const missing = app.routes
    .map(({ method, path }) => `${method} ${path}`)
    .filter((route) => !route.startsWith('ALL ') && !ofAgents.has(route) && routes[route] === undefined)
  expect(
    missing.map((route) => `${route}: name the action that does this in "routes", or say why only people do it`),
  ).toEqual([])
  expect(named(routes).filter((name) => !names.includes(name))).toEqual([])
})
test('for every action there is a place where people do the same, or a reason why not', () => {
  const asked = named(routes)
  expect(
    names
      .filter((name) => !asked.includes(name) && placeOf[name] === undefined)
      .map((name) => `${name}: name it beside its route in "routes", or name the file where people do it in "placeOf"`),
  ).toEqual([])
  expect(Object.keys(placeOf).filter((name) => !names.includes(name) || asked.includes(name))).toEqual([])
  expect(named(placeOf).filter((file) => !sources.has(file))).toEqual([])
})
test('people can make every edit with all that it takes, or there is a reason why not', () => {
  const missing: string[] = [],
    needless: string[] = []
  for (const { name, input } of boardType.edits) {
    const makers = [...sources.values()].filter((text) => text.includes(`'${name}'`)),
      why = editsWithout[name]
    if (makers.length === 0 && why === undefined)
      missing.push(`${name}: no file of the interface makes this edit. Build it, or say why not in "editsWithout"`)
    if (makers.length > 0 && why !== undefined) needless.push(name)
    if (makers.length === 0) continue
    for (const field of Object.keys(z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }).properties ?? {})) {
      const key = `${name}.${field}`,
        isGiven = makers.some((text) => new RegExp(`\\b${field}\\b`).test(text))
      if (!isGiven && fieldsWithout[key] === undefined)
        missing.push(`${key}: no file that makes this edit gives it. Build it, or say why not in "fieldsWithout"`)
      if (isGiven && fieldsWithout[key] !== undefined) needless.push(key)
    }
  }
  expect(missing).toEqual([])
  expect(needless).toEqual([])
})
test('the page about agents names every action, its path and every edit', () => {
  const says = read('docs/agents.md')
  const all = [
    ...actions.flatMap(({ name, method, path, isTool }) => [...(isTool === false ? [] : [name]), `${method} ${path}`]),
    ...boardType.edits.map(({ name }) => name),
  ]
  expect(all.filter((one) => !says.includes(`\`${one}\``)).map((one) => `Add ${one} to docs/agents.md`)).toEqual([])
})
