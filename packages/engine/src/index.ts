import { arrangeFrames } from './edits/frames/arrange-frames.ts'
import { setCalendar } from './edits/frames/set-calendar.ts'
import { schedule } from './read/calendar.ts'

export type { CalendarInput } from './model/calendar.ts'

import { deleteComment } from './drawing/edits/margin/delete-comment.ts'
import { editComment } from './drawing/edits/margin/edit-comment.ts'
import { putMarginBack } from './drawing/edits/margin/put-margin-back.ts'
import { replyToComment } from './drawing/edits/margin/reply-to-comment.ts'
import { resolveComment } from './drawing/edits/margin/resolve-comment.ts'
import { addBranch } from './edits/frames/add-branch.ts'
import { drawStroke } from './edits/frames/draw-stroke.ts'
import { importDiagram } from './edits/frames/import-diagram.ts'
import { importFlow } from './edits/frames/import-flow.ts'
import { insertDiagram } from './edits/frames/insert-diagram.ts'
import { insertPicture } from './edits/frames/insert-picture.ts'
import { moveBranch } from './edits/frames/move-branch.ts'
import { plotBoardTable } from './edits/frames/plot-board-table.ts'
import { resizeBoardRow } from './edits/frames/resize-board-row.ts'
import { resizeLane } from './edits/frames/resize-lane.ts'
import { resizePicture } from './edits/frames/resize-picture.ts'
import { setBoardCell } from './edits/frames/set-board-cell.ts'
import { setBoardTable } from './edits/frames/set-board-table.ts'
import { setInkPoint } from './edits/frames/set-ink-point.ts'
import { styleFrame } from './edits/frames/style-frame.ts'
import { addComment } from './edits/margin/add-comment.ts'
import { restoreFlow } from './edits/undo/restore-flow.ts'
import { type BoardAccess, offline, resume } from './file/offline.ts'
import { range } from './layout/matrix.ts'
import { media } from './layout/media.ts'
import { mindMap } from './layout/mind-map.ts'
import { compare } from './read/compare.ts'
import { discussions } from './read/discussions.ts'

export { contentMarks, type Mark, scaleFor } from './layout/content.ts'
export { vector } from './layout/vector.ts'
export type { EditCommand }

import { hideFrame } from './edits/frames/hide-frame.ts'

export { present } from './layout/presentation.ts'
export { timer, vote } from './model/facilitation.ts'

import { stackFrame } from './edits/frames/stack-frame.ts'
import { copyBoard, templateLibrary } from './file/templates.ts'

export { type Bounds, type SpatialIndex, spatialIndex } from './model/spatial-index.ts'
export { type PixelPoint, type Region, type Viewport, viewport, viewportAt, type WorldPoint } from './model/viewport.ts'

import { connectFrames } from './edits/connectors/connect-frames.ts'
import { disconnectFrames } from './edits/connectors/disconnect-frames.ts'
import { reconnectFrames } from './edits/connectors/reconnect-frames.ts'
import { addFrame } from './edits/frames/add-frame.ts'
import { deleteFrame } from './edits/frames/delete-frame.ts'
import { resizeFrame } from './edits/frames/resize-frame.ts'
import { restoreConnector } from './edits/undo/restore-connector.ts'
import { readBoard, saveBoard } from './file/snapshot.ts'
import { type EditCommand, LocalSession, type SessionHost } from './kernel/changes/local-session.ts'
import { isRefusal, refuse } from './kernel/define/refusal.ts'
import { defineType } from './kernel/define/type.ts'
import { Board, type BoardReader } from './model/frame.ts'

export { deletionOf } from './read/deletion.ts'

import { lockFrame } from './edits/frames/lock-frame.ts'
import { moveFrame } from './edits/frames/move-frame.ts'
import { renameFrame } from './edits/frames/rename-frame.ts'
import { reparentFrame } from './edits/frames/reparent-frame.ts'
import { restoreFrame } from './edits/undo/restore-frame.ts'

export type { Board } from './model/frame.ts'
export { ancestry, type BoardReader, type Frame, frameInWorld, scene } from './model/frame.ts'
export { copyBoard }

const edits = Object.freeze([
  arrangeFrames,
  setCalendar,
  addBranch,
  moveBranch,
  addComment,
  replyToComment,
  editComment,
  resolveComment,
  deleteComment,
  addFrame,
  deleteFrame,
  resizeFrame,
  setInkPoint,
  drawStroke,
  resizePicture,
  insertPicture,
  plotBoardTable,
  resizeBoardRow,
  setBoardCell,
  setBoardTable,
  insertDiagram,
  importDiagram,
  importFlow,
  resizeLane,
  styleFrame,
  hideFrame,
  stackFrame,
  connectFrames,
  disconnectFrames,
  reconnectFrames,
  lockFrame,
  moveFrame,
  renameFrame,
  reparentFrame,
])
export type BoardEdit = EditCommand<(typeof edits)[number]>
export const board = defineType<BoardReader, Board>()({
  name: 'board',
  edits,
  inverses: [putMarginBack, restoreFrame, restoreConnector, restoreFlow],
  empty: (title) => saveBoard(new Board(title, [])),
  open: (bytes) => {
    const result = readBoard(bytes)
    if (isRefusal(result)) throw new Error(result.message)
    return result
  },
  save: saveBoard,
  overlaps: (_state, a, b) => typeof a === 'string' && (a === b || a.startsWith(b + '/') || b.startsWith(a + '/')),
  settle: () => undefined,
  putResults: () => undefined,
})

function duplicate(bytes: Uint8Array, title: string, host: SessionHost) {
  const ids = host.context().ids
  const copy = copyBoard(bytes, title, () => ids.next())
  return isRefusal(copy) ? copy : new LocalSession<BoardReader, Board, BoardEdit>(board, copy, host)
}

export const boards = Object.freeze({
  discussions,
  mindMap,
  schedule,
  offline: (bytes: Uint8Array, revision: number, host: SessionHost, grant: BoardAccess) =>
    offline<BoardEdit>(board, bytes, revision, host, grant),
  resume: (bytes: Uint8Array, host: SessionHost, grant: BoardAccess) => resume<BoardEdit>(board, bytes, host, grant),
  media,
  range,
  compare,
  duplicate,
  library: () => templateLibrary(duplicate),
  create: (title: string, host: SessionHost) =>
    new LocalSession<BoardReader, Board, BoardEdit>(board, board.empty(title), host),
  open: (bytes: Uint8Array, host: SessionHost) => {
    const parsed = readBoard(bytes)
    if (isRefusal(parsed)) return parsed
    const access =
      parsed.template === undefined
        ? host
        : {
            context: () => host.context(),
            guard: { allow: () => refuse('locked', 'Make an editable copy of this template first') },
          }
    return new LocalSession<BoardReader, Board, BoardEdit>(board, bytes, access)
  },
})
export { type FontBook, fontsAsNeeded, loadFonts } from './drawing/fonts/font-book.ts'
export { fontFiles } from './drawing/fonts/font-files.data.ts'
export { shapePath } from './drawing/layout/shape-path.ts'
export { pictureSize } from './drawing/pictures/picture-size.ts'
export type { Recorded, StoredEdit } from './kernel/changes/change.ts'
export { LocalCopy, type Lost, type Waiting } from './kernel/changes/local-copy.ts'
export { type Attempt, type Guard, OpenArtifact } from './kernel/changes/open-artifact.ts'
export type { Context, RawEdit } from './kernel/define/edit.ts'
export { isRefusal, type Refusal } from './kernel/define/refusal.ts'
export { atLeast, type Role, roles } from './kernel/define/role.ts'
export type { FileHost, FileView } from './kernel/messages/file-host.ts'
export { Change, LiveEvent, type PersonHere, SentChange, SentUndo } from './kernel/messages/live.ts'
export { interact } from './layout/interaction.ts'
export { labelLayout, plain } from './layout/label.ts'
export { headingHeight as tableHeadingHeight } from './layout/matrix.ts'
export { segments } from './layout/media.ts'
export { mapDiagram, mapNodes } from './layout/mind-map.ts'
export { connectorAt, counts, routeEach, routes, semanticLabels } from './layout/routes.ts'
export { branchTree } from './model/branches.ts'
export type { Connector } from './model/connector.ts'
export { diagram } from './model/diagram.ts'
export { faceBounds } from './model/face.ts'
export { type Artwork, byteLimit, type Sample } from './model/media.ts'
export { cardinality } from './model/semantic.ts'
export { type BoardPart, describeBoard } from './read/describe.ts'
export { refuse }
