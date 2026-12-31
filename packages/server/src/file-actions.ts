import { byDefault, isBase64, isRefusal, isUpTo, layoutInput, planLayout, refuse } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { action, board, changeId, Drawn, earlier, region, revision, title } from './action.ts'
import { formats, pages } from './exports.ts'
import { importInto, importKinds, openBoardFile } from './imports.ts'
import { newId } from './rules/tokens.ts'
import { takeFile } from './take-file.ts'

const frameIds = Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(500))
const chosen = Schema.optional(
  Schema.Array(Schema.String)
    .check(Schema.isMinLength(1), Schema.isMaxLength(5_000))
    .annotate({ description: 'Only these frames, with all that is in them. Add the IDs of loose lines' }),
)

/** Pictures and files that come from a board or go onto one. */
export const fileActions = [
  action(
    {
      name: 'export_svg',
      says: 'The board, some of its frames or one region of it, as SVG text. Of a cropped picture it has only the part that shows. "leftOut" says what is not in it or looks different.',
      reads: true,
      isTool: false,
      method: 'GET',
      path: '/boards/:board/svg',
    },
    { board, region: Schema.optional(region), ids: chosen },
    async (parts, actor, { board, region, ids }) => {
      const file = await takeFile(parts, actor, board, { format: 'svg', region, ids })
      return isRefusal(file) ? file : { svg: new TextDecoder().decode(file.bytes), leftOut: file.leftOut }
    },
  ),
  action(
    {
      name: 'look_at_board',
      kit: {},
      says: 'See the board as people see it: a PNG picture of all of it, of one region or of some frames with what is around them. Look before you change much, and again after. size is the most pixels on the longer side, 2400 at most. The text beside it has the region and the scale: a point in the picture is at region.x + x / scale, region.y + y / scale on the board.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/picture',
      gives: 'image/png',
    },
    {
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
    async ({ boards, looks }, actor, { board, region, ids, size, version }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      if (region !== undefined && ids !== undefined) return refuse('invalid', 'Give ids or a region, not both')
      const taken = boards.atItsTurn(actor, board, version)
      const picture = await looks.picture(actor.person.id, { board: taken.board, region, ids, size })
      return isRefusal(picture) ? picture : new Drawn(picture, { revision: taken.revision })
    },
  ),
  action(
    {
      name: 'check_board',
      kit: {},
      says: 'Find what is wrong with how a board looks: frames that overlap, stick out of their parent or lie far from the rest, labels that do not fit or are hard to read, connectors that run through frames or lie on each other, formulas without a result, and as a hint pictures and charts without a description and sections without a title, which only their maker can put right. A finding can have a fix: edits for edit_board. Send those of all findings in one batch.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/check',
    },
    {
      board,
      region: Schema.optional(region),
      ids: Schema.optional(frameIds.annotate({ description: 'Only findings about these frames' })),
    },
    async ({ boards, looks }, actor, { board, region, ids }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const taken = boards.atItsTurn(actor, board)
      const found = await looks.check(actor.person.id, { board: taken.board, region, ids })
      return isRefusal(found) ? found : { revision: taken.revision, ...found }
    },
  ),
  action(
    {
      name: 'plan_layout',
      kit: {},
      says: 'Where a layoutFrames edit would put frames, without changing the board: their new places on the board, the swimlanes that would get larger, the names that would come above groups and the connectors that would change. It takes what the edit takes. When you like it, send that edit with edit_board.',
      reads: true,
      method: 'POST',
      path: '/boards/:board/layout-plan',
    },
    { board, ...layoutInput.fields },
    async ({ boards }, actor, { board, ...asked }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const members = await boards.members(board),
        { reader, revision } = await boards.read(board),
        plan = planLayout(reader, asked, members)
      return isRefusal(plan) ? plan : { revision, ...plan }
    },
  ),
  action(
    {
      name: 'export_file',
      says: 'A file of the board for people: a PDF, a PowerPoint file (pptx) with shapes that can be edited, an SVG, a JPEG picture, one table as CSV with the results of its formulas, all texts as CSV (texts: a line for each, with its kind, section, tags and author), or a board file for open_board_file. SVG, CSV and board files come as "text", the others as base64 in "data". All of them can be long. "leftOut" says what is not in the file or looks different: tell the person. A board file also has the hidden parts of cropped pictures.',
      reads: true,
      method: 'POST',
      path: '/boards/:board/file',
    },
    {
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
    async (parts, actor, { board, ...asked }) => {
      const file = await takeFile(parts, actor, board, asked)
      if (isRefusal(file)) return file
      const { name, type, bytes, leftOut } = file
      const isText = /^text\/|json$|svg/.test(type),
        content = Buffer.from(bytes)
      return {
        name,
        type,
        ...(isText ? { text: content.toString('utf8').replace(/^\ufeff/, '') } : { data: content.toString('base64') }),
        leftOut,
      }
    },
  ),
  action(
    {
      name: 'read_picture',
      kit: {},
      says: 'The original file of a picture on the board, in base64 as "data", with its size in dots, its description and the part that shows if it is cropped. It can have up to 2 MB, so ask for it only when you need the file itself. To see a picture use look_at_board with its ID, which is much shorter.',
      reads: true,
      method: 'GET',
      path: '/boards/:board/frames/:frame/picture',
    },
    { board, frame: Schema.String.annotate({ description: 'The ID of the frame that has the picture' }) },
    async ({ boards }, actor, { board, frame }) => {
      const role = await boards.access(actor, board)
      if (isRefusal(role)) return role
      const { reader, revision } = await boards.read(board),
        found = [...reader.frames.values()].find(({ id }) => id === frame)
      if (found === undefined) return refuse('deleted', `This board has no frame ${frame}`)
      if (found.artwork?.kind !== 'picture')
        return refuse('invalid', 'This frame has no picture. read_board shows which ones have')
      const { kind: _kind, corner: _corner, border: _border, ...picture } = found.artwork
      return { revision, ...picture }
    },
  ),
  action(
    {
      name: 'open_board_file',
      says: 'Make a new board from a board file. Only this person can open it until they share it.',
      reads: false,
      method: 'POST',
      path: '/board-files',
    },
    {
      file: Schema.String.check(Schema.isMinCodePoints(1)).annotate({
        description: 'The "text" that export_file gave',
      }),
      title: Schema.optional(
        title.annotate({ description: 'Its name. Without one, the new board has the name in the file' }),
      ),
    },
    async ({ boards, origin }, actor, { file, title }) => {
      const made = await openBoardFile(boards, actor, file, { title })
      return isRefusal(made) ? made : { board: made, revision: 0, address: `${origin}/#${made}` }
    },
  ),
  action(
    {
      name: 'import_file',
      says: 'Put an Excalidraw drawing, a table, or a Word, Excel or PowerPoint file on a board, as one change that people can undo. Slides become sections with shapes, text, pictures and lines that can be edited, a sheet becomes a table, and a document becomes texts, tables and pictures. "leftOut" says what could not be carried over: tell the person. Not for a PDF: draw its pages as pictures and use upload_picture.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/imports',
    },
    {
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
    (parts, actor, { board, ...asked }) => importInto(parts, actor, board, asked),
  ),
  action(
    {
      name: 'upload_picture',
      kit: {},
      says: 'Keep a PNG, JPEG, GIF or BMP picture of at most 2 MB for 15 minutes. Use the upload ID in an insertPicture or replacePicture edit.',
      reads: false,
      method: 'POST',
      path: '/uploads',
    },
    { data: Schema.String.check(isBase64, isUpTo(2_900_000)).annotate({ description: 'The picture as base64' }) },
    ({ uploads }, actor, { data }) => uploads.add(actor.person.id, new Uint8Array(Buffer.from(data, 'base64'))),
  ),
  action(
    {
      name: 'remove_hidden_part',
      says: 'Take the part that a crop hides off the board, as one change that can be undone. The picture looks the same, only a moving one stands still. The hidden part stays in the history of the board, and in copies, templates and board files made before. Tell the person.',
      reads: false,
      method: 'POST',
      path: '/boards/:board/hidden-parts/remove',
    },
    {
      board,
      revision: revision.annotate({ description: 'From read_board, create_board or your last change' }),
      frame: Schema.String.annotate({ description: 'The cropped picture, b_...' }),
      changeId,
    },
    async ({ boards, looks, uploads }, actor, { board, revision, frame, changeId }) => {
      const may = await boards.access(actor, board, 'editor')
      if (isRefusal(may)) return may
      const sent = {
        changeId: changeId ?? newId(''),
        says: 'Remove the hidden part of a picture',
        asked: { hiddenPartOf: frame },
      }
      // Once it is gone there is nothing to cut, so ask first whether this request did that.
      const before = await boards.sentBefore(actor, board, sent)
      if (before !== undefined) return isRefusal(before) ? before : { revision: before.revision, change: before.id }
      const cut = await looks.cut(actor.person.id, { board: boards.atItsTurn(actor, board).board, frame })
      if (isRefusal(cut)) return cut
      const kept = await uploads.add(actor.person.id, cut.bytes)
      if (isRefusal(kept)) return kept
      const change = await boards.edit(actor, board, {
        ...sent,
        edits: [{ edit: 'replacePicture', id: frame, upload: kept.upload, alt: cut.alt }],
        baseRevision: revision,
      })
      return isRefusal(change) ? change : { revision: change.revision, change: change.id }
    },
  ),
] as const
