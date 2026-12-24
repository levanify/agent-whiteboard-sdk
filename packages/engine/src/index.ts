import { arrangeFrames } from './edits/frames/arrange-frames.ts'
import { schedule } from './read/calendar.ts'
import { setCalendar } from './edits/frames/set-calendar.ts'
export type { CalendarInput } from './model/calendar.ts'
import { mindMap } from './layout/mind-map.ts'
import { addBranch } from './edits/frames/add-branch.ts'
import { moveBranch } from './edits/frames/move-branch.ts'
import { discussions } from './read/discussions.ts'
import { deleteComment } from './drawing/edits/margin/delete-comment.ts'
import { editComment } from './drawing/edits/margin/edit-comment.ts'
import { putMarginBack } from './drawing/edits/margin/put-margin-back.ts'
import { replyToComment } from './drawing/edits/margin/reply-to-comment.ts'
import { resolveComment } from './drawing/edits/margin/resolve-comment.ts'
import { addComment } from './edits/margin/add-comment.ts'
import { offline, resume, type BoardAccess } from './file/offline.ts'
import { media } from './layout/media.ts'
import { setInkPoint } from './edits/frames/set-ink-point.ts'
import { drawStroke } from './edits/frames/draw-stroke.ts'
import { resizePicture } from './edits/frames/resize-picture.ts'
import { insertPicture } from './edits/frames/insert-picture.ts'
import { compare } from './read/compare.ts'
import { range } from './layout/matrix.ts'
import { plotBoardTable } from './edits/frames/plot-board-table.ts'
import { resizeBoardRow } from './edits/frames/resize-board-row.ts'
import { setBoardCell } from './edits/frames/set-board-cell.ts'
import { setBoardTable } from './edits/frames/set-board-table.ts'
import { insertDiagram } from './edits/frames/insert-diagram.ts'
import { importDiagram } from './edits/frames/import-diagram.ts'
import { importFlow } from './edits/frames/import-flow.ts'
import { restoreFlow } from './edits/undo/restore-flow.ts'
import { resizeLane } from './edits/frames/resize-lane.ts'
import { styleFrame } from './edits/frames/style-frame.ts'
export type { EditCommand }
export { contentMarks, scaleFor, type Mark } from './layout/content.ts'
export { vector } from './layout/vector.ts'
import { hideFrame } from './edits/frames/hide-frame.ts'
export { present } from './layout/presentation.ts'
export { vote, timer } from './model/facilitation.ts'
import { copyBoard, templateLibrary } from './file/templates.ts'
import { stackFrame } from './edits/frames/stack-frame.ts'
export { viewport, viewportAt, type Viewport, type WorldPoint, type PixelPoint, type Region } from './model/viewport.ts'
export { spatialIndex, type SpatialIndex, type Bounds } from './model/spatial-index.ts'
import { defineType } from './kernel/define/type.ts'
import { isRefusal, refuse } from './kernel/define/refusal.ts'
import { LocalSession, type EditCommand, type SessionHost } from './kernel/changes/local-session.ts'
import { Board, type BoardReader } from './model/frame.ts'
import { readBoard, saveBoard } from './file/snapshot.ts'
import { connectFrames } from './edits/connectors/connect-frames.ts'
import { reconnectFrames } from './edits/connectors/reconnect-frames.ts'
import { restoreConnector } from './edits/undo/restore-connector.ts'
import { addFrame } from './edits/frames/add-frame.ts'
import { deleteFrame } from './edits/frames/delete-frame.ts'
import { resizeFrame } from './edits/frames/resize-frame.ts'
import { disconnectFrames } from './edits/connectors/disconnect-frames.ts'
export { deletionOf } from './read/deletion.ts'
import { lockFrame } from './edits/frames/lock-frame.ts'
import { moveFrame } from './edits/frames/move-frame.ts'
import { renameFrame } from './edits/frames/rename-frame.ts'
import { reparentFrame } from './edits/frames/reparent-frame.ts'
import { restoreFrame } from './edits/undo/restore-frame.ts'

export { copyBoard }
export type { Board } from './model/frame.ts'
export { ancestry, frameInWorld, scene, type BoardReader, type Frame } from './model/frame.ts'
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
export { faceBounds } from './model/face.ts'
export { plain } from './layout/label.ts'
export { interact } from './layout/interaction.ts'
export type { Connector } from './model/connector.ts'
export { mapNodes, mapDiagram } from './layout/mind-map.ts'
export { routes, routeEach, connectorAt } from './layout/routes.ts'

export { type connectFrames } from './edits/connectors/connect-frames.ts'
export { type reconnectFrames } from './edits/connectors/reconnect-frames.ts'
export { type addBranch } from './edits/frames/add-branch.ts'
export { type addFrame } from './edits/frames/add-frame.ts'
export { type arrangeFrames } from './edits/frames/arrange-frames.ts'
export { type drawStroke } from './edits/frames/draw-stroke.ts'
export { type hideFrame } from './edits/frames/hide-frame.ts'
export { type importDiagram } from './edits/frames/import-diagram.ts'
export { type importFlow } from './edits/frames/import-flow.ts'
export { type insertDiagram } from './edits/frames/insert-diagram.ts'
export { type insertPicture } from './edits/frames/insert-picture.ts'
export { type lockFrame } from './edits/frames/lock-frame.ts'
export { type moveBranch } from './edits/frames/move-branch.ts'
export { type moveFrame } from './edits/frames/move-frame.ts'
export { type renameFrame } from './edits/frames/rename-frame.ts'
export { type reparentFrame } from './edits/frames/reparent-frame.ts'
export { type resizeLane } from './edits/frames/resize-lane.ts'
export { type resizePicture } from './edits/frames/resize-picture.ts'
export { type setCalendar } from './edits/frames/set-calendar.ts'
export { type setInkPoint } from './edits/frames/set-ink-point.ts'
export { type stackFrame } from './edits/frames/stack-frame.ts'
export { type styleFrame } from './edits/frames/style-frame.ts'
export { segments } from './layout/media.ts'
export { labelLayout } from './layout/label.ts'
export { counts, semanticLabels } from './layout/routes.ts'
export { branchTree } from './model/branches.ts'
export { diagram } from './model/diagram.ts'
export { byteLimit, type Artwork, type Sample } from './model/media.ts'
export { cardinality } from './model/semantic.ts'
export { isRefusal, type Refusal } from './kernel/define/refusal.ts'
export { atLeast } from './kernel/define/role.ts'
export { type FileHost, type FileView } from './kernel/messages/file-host.ts'
export { type FontBook } from './drawing/fonts/font-book.ts'
export { shapePath } from './drawing/layout/shape-path.ts'
export { pictureSize } from './drawing/pictures/picture-size.ts'
export { LiveEvent, SentChange, SentUndo, Change, type PersonHere } from './kernel/messages/live.ts'
export { LocalCopy, type Lost, type Waiting } from './kernel/changes/local-copy.ts'
export { OpenArtifact, type Attempt, type Guard } from './kernel/changes/open-artifact.ts'
export type { Recorded, StoredEdit } from './kernel/changes/change.ts'
export type { Context, RawEdit } from './kernel/define/edit.ts'
export { refuse }
export { roles, type Role } from './kernel/define/role.ts'
export { describeBoard, type BoardPart } from './read/describe.ts'
export { fontsAsNeeded, loadFonts } from './drawing/fonts/font-book.ts'
export { fontFiles } from './drawing/fonts/font-files.data.ts'
