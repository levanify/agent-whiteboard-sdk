import { deleteComment } from './drawing/edits/margin/delete-comment.ts'
import { editComment } from './drawing/edits/margin/edit-comment.ts'
import { putMarginBack } from './drawing/edits/margin/put-margin-back.ts'
import { replyToComment } from './drawing/edits/margin/reply-to-comment.ts'
import { resolveComment } from './drawing/edits/margin/resolve-comment.ts'
import { bendConnector } from './edits/connectors/bend-connector.ts'
import { connectFrames } from './edits/connectors/connect-frames.ts'
import { disconnectFrames } from './edits/connectors/disconnect-frames.ts'
import { labelConnector } from './edits/connectors/label-connector.ts'
import { moveConnectors } from './edits/connectors/move-connectors.ts'
import { reconnectFrames } from './edits/connectors/reconnect-frames.ts'
import { styleConnectors } from './edits/connectors/style-connectors.ts'
import { turnConnectors } from './edits/connectors/turn-connectors.ts'
import { addBranch } from './edits/frames/add-branch.ts'
import { addFormula } from './edits/frames/add-formula.ts'
import { addFrame } from './edits/frames/add-frame.ts'
import { arrangeFrames } from './edits/frames/arrange-frames.ts'
import { convertFrames } from './edits/frames/convert-frames.ts'
import { deleteBranch } from './edits/frames/delete-branch.ts'
import { deleteFrame } from './edits/frames/delete-frame.ts'
import { deleteFrames } from './edits/frames/delete-frames.ts'
import { describeFrame } from './edits/frames/describe-frame.ts'
import { dissolveFrame } from './edits/frames/dissolve-frame.ts'
import { drawStroke } from './edits/frames/draw-stroke.ts'
import { duplicateFrames } from './edits/frames/duplicate-frames.ts'
import { fitFrame } from './edits/frames/fit-frame.ts'
import { flipFrames } from './edits/frames/flip-frames.ts'
import { groupFrame } from './edits/frames/group-frame.ts'
import { growFrame } from './edits/frames/grow-frame.ts'
import { hideFrame } from './edits/frames/hide-frame.ts'
import { importDiagram } from './edits/frames/import-diagram.ts'
import { importFlow } from './edits/frames/import-flow.ts'
import { insertDiagram } from './edits/frames/insert-diagram.ts'
import { insertFrames } from './edits/frames/insert-frames.ts'
import { insertLink } from './edits/frames/insert-link.ts'
import { insertNotes } from './edits/frames/insert-notes.ts'
import { insertPicture } from './edits/frames/insert-picture.ts'
import { layoutFrames } from './edits/frames/layout-frames.ts'
import { linkFrame } from './edits/frames/link-frame.ts'
import { lockFrame } from './edits/frames/lock-frame.ts'
import { moveBranch } from './edits/frames/move-branch.ts'
import { moveFrame } from './edits/frames/move-frame.ts'
import { plotBoardTable } from './edits/frames/plot-board-table.ts'
import { reactToFrame, restoreReaction } from './edits/frames/react-to-frame.ts'
import { renameBranch } from './edits/frames/rename-branch.ts'
import { renameFrame } from './edits/frames/rename-frame.ts'
import { reparentFrame } from './edits/frames/reparent-frame.ts'
import { replacePicture } from './edits/frames/replace-picture.ts'
import { resizeBoardRow } from './edits/frames/resize-board-row.ts'
import { resizeFrame } from './edits/frames/resize-frame.ts'
import { resizeLane } from './edits/frames/resize-lane.ts'
import { resizePicture } from './edits/frames/resize-picture.ts'
import { restyleFrames } from './edits/frames/restyle-frames.ts'
import { setBoardCell } from './edits/frames/set-board-cell.ts'
import { setBoardTable } from './edits/frames/set-board-table.ts'
import { setCalendar } from './edits/frames/set-calendar.ts'
import { setFormula } from './edits/frames/set-formula.ts'
import { setFrameData } from './edits/frames/set-frame-data.ts'
import { setInkPoint } from './edits/frames/set-ink-point.ts'
import { setLink } from './edits/frames/set-link.ts'
import { setMindMap } from './edits/frames/set-mind-map.ts'
import { setPicture } from './edits/frames/set-picture.ts'
import { stackFrame } from './edits/frames/stack-frame.ts'
import { styleBranch } from './edits/frames/style-branch.ts'
import { styleFrame } from './edits/frames/style-frame.ts'
import { tagFrames } from './edits/frames/tag-frames.ts'
import { wrapFrames } from './edits/frames/wrap-frames.ts'
import { writeFrame } from './edits/frames/write-frame.ts'
import { addCard } from './edits/kanban/add-card.ts'
import { addKanban } from './edits/kanban/add-kanban.ts'
import { addKanbanColumn } from './edits/kanban/add-kanban-column.ts'
import { addSwimlanes } from './edits/kanban/add-swimlanes.ts'
import { moveCard } from './edits/kanban/move-card.ts'
import { moveKanbanColumn } from './edits/kanban/move-kanban-column.ts'
import { setCard } from './edits/kanban/set-card.ts'
import { sizeLane } from './edits/kanban/size-lane.ts'
import { tidyKanban } from './edits/kanban/tidy-kanban.ts'
import { addComment } from './edits/margin/add-comment.ts'
import { reactToComment, restoreCommentReaction } from './edits/margin/react-to-comment.ts'
import { addTask } from './edits/schedules/add-task.ts'
import { deleteTask } from './edits/schedules/delete-task.ts'
import { linkTasks } from './edits/schedules/link-tasks.ts'
import { setTask } from './edits/schedules/set-task.ts'
import { unlinkTasks } from './edits/schedules/unlink-tasks.ts'
import { arrangeSlides } from './edits/slides/arrange-slides.ts'
import { setSlide } from './edits/slides/set-slide.ts'
import { addChart } from './edits/tables/add-chart.ts'
import { deleteBoardColumn } from './edits/tables/delete-board-column.ts'
import { deleteBoardRow } from './edits/tables/delete-board-row.ts'
import { fillBoardCells } from './edits/tables/fill-board-cells.ts'
import { filterBoardTable } from './edits/tables/filter-board-table.ts'
import { insertBoardColumn } from './edits/tables/insert-board-column.ts'
import { insertBoardRow } from './edits/tables/insert-board-row.ts'
import { mergeBoardCells } from './edits/tables/merge-board-cells.ts'
import { moveBoardColumn } from './edits/tables/move-board-column.ts'
import { moveBoardRow } from './edits/tables/move-board-row.ts'
import { setBoardColumn } from './edits/tables/set-board-column.ts'
import { setChart } from './edits/tables/set-chart.ts'
import { showBoardHeading } from './edits/tables/show-board-heading.ts'
import { sortBoardRows } from './edits/tables/sort-board-rows.ts'
import { styleBoardCells } from './edits/tables/style-board-cells.ts'
import { unmergeBoardCells } from './edits/tables/unmerge-board-cells.ts'
import { setBackground } from './edits/theme/set-background.ts'
import { setTheme } from './edits/theme/set-theme.ts'
import { restoreBoard } from './edits/undo/restore-board.ts'
import { restoreConnector } from './edits/undo/restore-connector.ts'
import { restoreConnectors } from './edits/undo/restore-connectors.ts'
import { restoreFlow } from './edits/undo/restore-flow.ts'
import { restoreFrame } from './edits/undo/restore-frame.ts'
import { restoreGroup } from './edits/undo/restore-group.ts'
import { restoreLayout } from './edits/undo/restore-layout.ts'
import { restoreSlides } from './edits/undo/restore-slides.ts'
import { replaceText, restoreText } from './edits/words/replace-text.ts'
import { copyBoard } from './file/copy-board.ts'
import { type BoardAccess, offline, resume } from './file/offline.ts'
import { readBoard, saveBoard } from './file/snapshot.ts'
import { type EditCommand, LocalSession, type SessionHost } from './kernel/changes/local-session.ts'
import { isRefusal, refuse } from './kernel/define/refusal.ts'
import { defineType } from './kernel/define/type.ts'
import { range } from './layout/matrix.ts'
import { media } from './layout/media.ts'
import { mindMap } from './layout/mind-map.ts'
import { Board, type BoardReader } from './model/frame.ts'
import { growingAround, grown, notFitting } from './model/section.ts'
import { schedule } from './read/calendar.ts'
import { discussions } from './read/discussions.ts'

const edits = Object.freeze([
  arrangeFrames,
  layoutFrames,
  setCalendar,
  addBranch,
  moveBranch,
  renameBranch,
  setMindMap,
  styleBranch,
  deleteBranch,
  addComment,
  replyToComment,
  editComment,
  resolveComment,
  deleteComment,
  addFrame,
  insertFrames,
  duplicateFrames,
  deleteFrame,
  deleteFrames,
  resizeFrame,
  setInkPoint,
  drawStroke,
  resizePicture,
  insertPicture,
  setPicture,
  replacePicture,
  insertLink,
  setLink,
  plotBoardTable,
  resizeBoardRow,
  setBoardCell,
  setBoardTable,
  insertDiagram,
  importDiagram,
  importFlow,
  resizeLane,
  styleFrame,
  restyleFrames,
  convertFrames,
  linkFrame,
  describeFrame,
  setFrameData,
  hideFrame,
  arrangeSlides,
  setSlide,
  replaceText,
  groupFrame,
  stackFrame,
  connectFrames,
  disconnectFrames,
  reconnectFrames,
  styleConnectors,
  bendConnector,
  labelConnector,
  turnConnectors,
  moveConnectors,
  lockFrame,
  moveFrame,
  renameFrame,
  writeFrame,
  tagFrames,
  reactToFrame,
  reactToComment,
  insertNotes,
  addFormula,
  setFormula,
  flipFrames,
  setTheme,
  setBackground,
  reparentFrame,
  addCard,
  addKanban,
  addKanbanColumn,
  moveCard,
  moveKanbanColumn,
  setCard,
  tidyKanban,
  addSwimlanes,
  sizeLane,
  addTask,
  deleteTask,
  linkTasks,
  setTask,
  unlinkTasks,
  addChart,
  deleteBoardColumn,
  deleteBoardRow,
  fillBoardCells,
  insertBoardColumn,
  insertBoardRow,
  moveBoardColumn,
  moveBoardRow,
  setBoardColumn,
  setChart,
  showBoardHeading,
  filterBoardTable,
  styleBoardCells,
  mergeBoardCells,
  unmergeBoardCells,
  sortBoardRows,
  wrapFrames,
  fitFrame,
  growFrame,
  dissolveFrame,
])
export type BoardEdit = EditCommand<(typeof edits)[number]>
export const board = defineType<BoardReader, Board>()({
  name: 'board',
  edits,
  inverses: [
    putMarginBack,
    restoreFrame,
    restoreGroup,
    restoreConnector,
    restoreConnectors,
    restoreFlow,
    restoreLayout,
    restoreReaction,
    restoreCommentReaction,
    restoreSlides,
    restoreText,
    restoreBoard,
  ],
  empty: (title) => saveBoard(new Board(title, [])),
  open: (bytes) => {
    const result = readBoard(bytes)
    if (isRefusal(result)) throw new Error(result.message)
    return result
  },
  save: saveBoard,
  checkpoint: (state) => state.rememberOrder(),
  overlaps: (_state, a, b) => typeof a === 'string' && (a === b || a.startsWith(b + '/') || b.startsWith(a + '/')),
  settle: () => undefined,
  follow: function* (state, touched) {
    const ids = touched.flatMap((touch) => ('writes' in touch ? (touch.writes.split('/')[0] ?? []) : []))
    for (const id of growingAround(state, ids)) {
      const item = state.frames.get(id)
      if (item !== undefined && notFitting(state, item) === undefined && grown(state, item) !== undefined)
        yield { edit: 'fitFrame', id, only: 'larger' }
    }
  },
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
  duplicate,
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
