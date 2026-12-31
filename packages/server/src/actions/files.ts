/** Pictures and files that come from a board or go onto one. */
import { reply } from '@agent-kit/product/effect'
import { byDefault, isBase64, isUpTo, layoutInput, planLayout } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { orRefuse, refused } from '../data/refusals.ts'
import { importKinds } from '../rules/imports.ts'
import { formats, pages } from '../rules/looks.ts'
import { atItsTurn } from '../services/at-its-turn.ts'
import { BoardFiles } from '../services/board-files.ts'
import { Boards } from '../services/boards.ts'
import { Changes } from '../services/changes.ts'
import { NewId } from '../services/ids.ts'
import { Looks } from '../services/looks.ts'
import { UploadShelf } from '../services/uploads.ts'
import { act } from './action.ts'
import { board, changeId, earlier, region, revision, title } from './inputs.ts'
import { area, change as asChange, changed, count, made, newBoard, optional, saved, texts, things } from './shapes.ts'

const frameIds = Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(500))
const chosen = Schema.optional(
  Schema.Array(Schema.String)
    .check(Schema.isMinLength(1), Schema.isMaxLength(5_000))
    .annotate({ description: 'Only these frames, with all that is in them. Add the IDs of loose lines' }),
)
const size = Schema.Struct({ width: Schema.Finite, height: Schema.Finite })
const broughtIn = Schema.Struct({ ...saved, leftOut: texts })
/** JSON in the few characters that a header may have. */
const inHeader = (about: object): string =>
  JSON.stringify(about).replace(/[^ -~]/g, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, '0')}`)

export const fileActions = [
  act({
    name: 'export_svg',
    description:
      'The board, some of its frames or one region of it, as SVG text. Of a cropped picture it has only the part that shows. "leftOut" says what is not in it or looks different.',
    scope: 'read',
    tool: false,
    method: 'GET',
    path: '/boards/:board/svg',
    input: { board, region: Schema.optional(region), ids: chosen },
    answer: Schema.Struct({ svg: Schema.String, leftOut: texts }),
    run: Effect.fnUntraced(function* ({ board, region, ids }, actor) {
      const { bytes, leftOut } = yield* (yield* BoardFiles).take(actor, board, { format: 'svg', region, ids })
      return { svg: new TextDecoder().decode(bytes), leftOut }
    }),
  }),
  act({
    name: 'look_at_board',
    kit: {},
    description:
      'See the board as people see it: a PNG picture of all of it, of one region or of some frames with what is around them. Look before you change much, and again after. size is the most pixels on the longer side, 2400 at most. The text beside it has the region and the scale: a point in the picture is at region.x + x / scale, region.y + y / scale on the board.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/picture',
    input: {
      board,
      region: Schema.optional(region),
      ids: Schema.optional(frameIds.annotate({ description: 'Show these frames. Give ids or region, not both' })),
      size: byDefault(
        Schema.Int.check(Schema.isGreaterThanOrEqualTo(100), Schema.isLessThanOrEqualTo(2400)),
        1400,
      ).annotate({
        description: 'The most pixels on the longer side. For small text ask for a smaller region instead',
      }),
      version: earlier,
    },
    answer: Schema.Struct({
      ...{ region: area, ...size.fields, scale: Schema.Finite, warning: optional(Schema.String) },
      revision: count,
    }),
    run: Effect.fnUntraced(function* ({ board, region, ids, size, version }, actor) {
      yield* (yield* Boards).access(actor, board)
      if (region !== undefined && ids !== undefined) return yield* refused('invalid', 'Give ids or a region, not both')
      const taken = yield* atItsTurn(actor, board, version),
        looks = yield* Looks
      const picture = yield* looks.picture(actor.person.id, { board: taken.board, region, ids, size }),
        about = { ...picture.about, revision: taken.revision() },
        png = new Uint8Array(picture.png)
      return reply(about, {
        // MCP has it as text, and HTTP as it is.
        get content() {
          return [
            { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' },
            { type: 'text', text: JSON.stringify(about) },
          ] as const
        },
        file: { type: 'image/png', bytes: png, headers: { 'Board-Picture': inHeader(about) } },
      })
    }),
  }),
  act({
    name: 'check_board',
    kit: {},
    description:
      'Find what is wrong with how a board looks: frames that overlap, stick out of their parent or lie far from the rest, labels that do not fit or are hard to read, connectors that run through frames or lie on each other, formulas without a result, and as a hint pictures and charts without a description and sections without a title, which only their maker can put right. A finding can have a fix: edits for edit_board. Send those of all findings in one batch.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/check',
    input: {
      board,
      region: Schema.optional(region),
      ids: Schema.optional(frameIds.annotate({ description: 'Only findings about these frames' })),
    },
    answer: Schema.Struct({
      revision: count,
      findings: Schema.Array(
        Schema.Struct({
          /** A word for each thing that can be wrong. More can follow. */
          fault: Schema.String,
          ids: texts,
          says: Schema.String,
          isHint: optional(Schema.Literal(true)),
          fix: optional(things),
        }),
      ),
      count,
    }),
    run: Effect.fnUntraced(function* ({ board, region, ids }, actor) {
      yield* (yield* Boards).access(actor, board)
      const taken = yield* atItsTurn(actor, board),
        found = yield* (yield* Looks).check(actor.person.id, { board: taken.board, region, ids })
      return { revision: taken.revision(), ...found }
    }),
  }),
  act({
    name: 'plan_layout',
    kit: {},
    description:
      'Where a layoutFrames edit would put frames, without changing the board: their new places on the board, the swimlanes that would get larger, the names that would come above groups and the connectors that would change. It takes what the edit takes. When you like it, send that edit with edit_board.',
    scope: 'read',
    method: 'POST',
    path: '/boards/:board/layout-plan',
    input: { board, ...layoutInput.fields },
    answer: Schema.Struct({
      revision: count,
      frames: Schema.Array(Schema.Struct({ id: Schema.String, ...area.fields })),
      /** Only what would be another. */
      lanes: Schema.Array(
        Schema.Struct({ id: Schema.String, width: optional(Schema.Finite), height: optional(Schema.Finite) }),
      ),
      connectors: texts,
      names: things,
    }),
    run: Effect.fnUntraced(function* ({ board, ...asked }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const members = yield* boards.members(board),
        { reader, revision } = yield* boards.read(board),
        { names, ...plan } = yield* orRefuse(planLayout(reader, asked, members))
      return { revision, ...plan, names: names.map((one) => ({ ...one })) }
    }),
  }),
  act({
    name: 'export_file',
    description:
      'A file of the board for people: a PDF, a PowerPoint file (pptx) with shapes that can be edited, an SVG, a JPEG picture, one table as CSV with the results of its formulas, all texts as CSV (texts: a line for each, with its kind, section, tags and author), or a board file for open_board_file. SVG, CSV and board files come as "text", the others as base64 in "data". All of them can be long. "leftOut" says what is not in the file or looks different: tell the person. A board file also has the hidden parts of cropped pictures.',
    scope: 'read',
    method: 'POST',
    path: '/boards/:board/file',
    input: {
      board,
      format: Schema.Literals(formats),
      ids: chosen,
      region: Schema.optional(region),
      pages: byDefault(Schema.Literals(pages), 'one').annotate({
        description: 'One page or slide for all, or one for each frame that is not in another. For pdf and pptx',
      }),
      clear: Schema.optional(
        Schema.Boolean.annotate({ description: 'True leaves the background of the board out of an svg' }),
      ),
    },
    answer: Schema.Struct({
      ...{ name: Schema.String, type: Schema.String },
      ...{ text: optional(Schema.String), data: optional(Schema.String), leftOut: texts },
    }),
    run: Effect.fnUntraced(function* ({ board, ...asked }, actor) {
      const { name, type, bytes, leftOut } = yield* (yield* BoardFiles).take(actor, board, asked),
        isText = /^text\/|json$|svg/.test(type),
        content = Buffer.from(bytes)
      return {
        name,
        type,
        ...(isText ? { text: content.toString('utf8').replace(/^\ufeff/, '') } : { data: content.toString('base64') }),
        leftOut,
      }
    }),
  }),
  act({
    name: 'read_picture',
    kit: {},
    description:
      'The original file of a picture on the board, in base64 as "data", with its size in dots, its description and the part that shows if it is cropped. It can have up to 2 MB, so ask for it only when you need the file itself. To see a picture use look_at_board with its ID, which is much shorter.',
    scope: 'read',
    method: 'GET',
    path: '/boards/:board/frames/:frame/picture',
    input: { board, frame: Schema.String.annotate({ description: 'The ID of the frame that has the picture' }) },
    answer: Schema.Struct({
      revision: count,
      ...{ type: Schema.String, across: count, down: count, data: Schema.String },
      ...{ crop: optional(area), alt: optional(Schema.String) },
    }),
    run: Effect.fnUntraced(function* ({ board, frame }, actor) {
      const boards = yield* Boards
      yield* boards.access(actor, board)
      const { reader, revision } = yield* boards.read(board),
        found = [...reader.frames.values()].find(({ id }) => id === frame)
      if (found === undefined) return yield* refused('deleted', `This board has no frame ${frame}`)
      if (found.artwork?.kind !== 'picture')
        return yield* refused('invalid', 'This frame has no picture. read_board shows which ones have')
      const { kind: _kind, corner: _corner, border: _border, ...picture } = found.artwork
      return { revision, ...picture }
    }),
  }),
  act({
    name: 'open_board_file',
    description: 'Make a new board from a board file. Only this person can open it until they share it.',
    scope: 'write',
    method: 'POST',
    path: '/board-files',
    input: {
      file: Schema.String.check(Schema.isMinCodePoints(1)).annotate({
        description: 'The "text" that export_file gave',
      }),
      title: Schema.optional(
        title.annotate({ description: 'Its name. Without one, the new board has the name in the file' }),
      ),
    },
    answer: newBoard,
    run: Effect.fnUntraced(function* ({ file, title }, actor) {
      return yield* made(yield* (yield* BoardFiles).open(actor, file, { title }))
    }),
  }),
  act({
    name: 'import_file',
    description:
      'Put an Excalidraw drawing, a table, or a Word, Excel or PowerPoint file on a board, as one change that people can undo. Slides become sections with shapes, text, pictures and lines that can be edited, a sheet becomes a table, and a document becomes texts, tables and pictures. "leftOut" says what could not be carried over: tell the person. Not for a PDF: draw its pages as pictures and use upload_picture.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/imports',
    input: {
      board,
      kind: Schema.Literals(importKinds).annotate({
        description:
          'table is CSV, or cells with tabs between them. Its first line has the headings. office is a .docx, .xlsx or .pptx file of at most 8 MB',
      }),
      source: Schema.String.check(Schema.isMinCodePoints(1)).annotate({
        description: 'The text of the file. For office: the file as base64',
      }),
      slides: Schema.optional(
        Schema.Array(Schema.Int.check(Schema.isGreaterThan(0)))
          .check(Schema.isMinLength(1), Schema.isMaxLength(200))
          .annotate({ description: 'Of a presentation: which slides, from 1. Without it: all that are not hidden' }),
      ),
      sheet: Schema.optional(
        Schema.String.check(isUpTo(200)).annotate({
          description: 'Of a workbook: the name of the sheet. Without it: the first',
        }),
      ),
      range: Schema.optional(
        Schema.String.check(isUpTo(40)).annotate({
          description: 'Of a sheet: cells such as A1:D20. Without it: all that have something in them',
        }),
      ),
      label: Schema.optional(Schema.String.check(isUpTo(200)).annotate({ description: 'What to call a table' })),
      formulas: Schema.optional(
        Schema.Boolean.annotate({
          description: 'Of a table: true keeps cells such as =A2*2 as formulas. Without it they come in as text',
        }),
      ),
      x: Schema.optional(
        Schema.Finite.annotate({
          description: 'Where its left edge goes. Without x and y it goes to the right of everything',
        }),
      ),
      y: Schema.optional(Schema.Finite),
      changeId,
    },
    answer: broughtIn,
    run: Effect.fnUntraced(function* ({ board, ...asked }, actor) {
      const given = yield* (yield* BoardFiles).into(actor, board, asked)
      return yield* Effect.orDie(Schema.decodeUnknownEffect(broughtIn)(given))
    }),
  }),
  act({
    name: 'upload_picture',
    kit: {},
    description:
      'Keep a PNG, JPEG, GIF or BMP picture of at most 2 MB for 15 minutes. Use the upload ID in an insertPicture or replacePicture edit.',
    scope: 'write',
    method: 'POST',
    path: '/uploads',
    input: {
      data: Schema.String.check(isBase64, isUpTo(2_900_000)).annotate({ description: 'The picture as base64' }),
    },
    answer: Schema.Struct({ upload: Schema.String }),
    run: Effect.fnUntraced(function* ({ data }, actor) {
      return yield* (yield* UploadShelf).add(actor.person.id, new Uint8Array(Buffer.from(data, 'base64')))
    }),
  }),
  act({
    name: 'remove_hidden_part',
    description:
      'Take the part that a crop hides off the board, as one change that can be undone. The picture looks the same, only a moving one stands still. The hidden part stays in the history of the board, and in copies, templates and board files made before. Tell the person.',
    scope: 'write',
    method: 'POST',
    path: '/boards/:board/hidden-parts/remove',
    input: {
      board,
      revision: revision.annotate({ description: 'From read_board, create_board or your last change' }),
      frame: Schema.String.annotate({ description: 'The cropped picture, b_...' }),
      changeId,
    },
    answer: Schema.Struct(changed),
    run: Effect.fnUntraced(function* ({ board, revision, frame, changeId }, actor) {
      const changes = yield* Changes,
        newId = yield* NewId
      yield* (yield* Boards).access(actor, board, 'editor')
      const sent = {
        changeId: changeId ?? newId(''),
        says: 'Remove the hidden part of a picture',
        asked: { hiddenPartOf: frame },
      }
      // Once it is gone there is nothing to cut, so ask first whether this request did that.
      const before = yield* changes.sentBefore(actor, board, sent)
      if (before !== undefined) return asChange(before)
      const taken = yield* atItsTurn(actor, board),
        cut = yield* (yield* Looks).cut(actor.person.id, { board: taken.board, frame }),
        { upload } = yield* (yield* UploadShelf).add(actor.person.id, cut.bytes)
      const change = yield* changes.edit(actor, board, {
        ...sent,
        edits: [{ edit: 'replacePicture', id: frame, upload, alt: cut.alt }],
        baseRevision: revision,
      })
      return asChange(change)
    }),
  }),
] as const
