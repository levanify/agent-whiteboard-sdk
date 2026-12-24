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
import { deleteBranch } from './edits/frames/delete-branch.ts'
import { describeFrame } from './edits/frames/describe-frame.ts'
import { drawStroke } from './edits/frames/draw-stroke.ts'
import { importDiagram } from './edits/frames/import-diagram.ts'
import { importFlow } from './edits/frames/import-flow.ts'
import { insertDiagram } from './edits/frames/insert-diagram.ts'
import { insertLink } from './edits/frames/insert-link.ts'
import { insertPicture } from './edits/frames/insert-picture.ts'
import { layoutFrames } from './edits/frames/layout-frames.ts'
import { moveBranch } from './edits/frames/move-branch.ts'
import { plotBoardTable } from './edits/frames/plot-board-table.ts'
import { renameBranch } from './edits/frames/rename-branch.ts'
import { replacePicture } from './edits/frames/replace-picture.ts'
import { resizeBoardRow } from './edits/frames/resize-board-row.ts'
import { resizeLane } from './edits/frames/resize-lane.ts'
import { resizePicture } from './edits/frames/resize-picture.ts'
import { setBoardCell } from './edits/frames/set-board-cell.ts'
import { setBoardTable } from './edits/frames/set-board-table.ts'
import { setFrameData } from './edits/frames/set-frame-data.ts'
import { setInkPoint } from './edits/frames/set-ink-point.ts'
import { setLink } from './edits/frames/set-link.ts'
import { setMindMap } from './edits/frames/set-mind-map.ts'
import { setPicture } from './edits/frames/set-picture.ts'
import { styleBranch } from './edits/frames/style-branch.ts'
import { styleFrame } from './edits/frames/style-frame.ts'
import { addComment } from './edits/margin/add-comment.ts'
import { reactToComment, restoreCommentReaction } from './edits/margin/react-to-comment.ts'
import { boardSwap, restoreBoard } from './edits/undo/restore-board.ts'
import { restoreFlow } from './edits/undo/restore-flow.ts'
import { restoreLayout } from './edits/undo/restore-layout.ts'
import { type BoardAccess, offline, resume } from './file/offline.ts'
import { range } from './layout/matrix.ts'
import { media } from './layout/media.ts'
import { mindMap } from './layout/mind-map.ts'
import { discussions } from './read/discussions.ts'

export { slicesOf } from './layout/chart.ts'
export { chartIn, contentMarks, type Mark } from './layout/content.ts'
export { scaleFor } from './layout/scale.ts'
export { vector } from './layout/vector.ts'
export type { EditCommand, StyleSet }

import { dissolveFrame } from './edits/frames/dissolve-frame.ts'
import { fitFrame } from './edits/frames/fit-frame.ts'
import { groupFrame } from './edits/frames/group-frame.ts'
import { growFrame } from './edits/frames/grow-frame.ts'
import { hideFrame } from './edits/frames/hide-frame.ts'
import { wrapFrames } from './edits/frames/wrap-frames.ts'
import { growingAround, grown, notFitting } from './model/section.ts'

export {
  around,
  type Box,
  drawnExtent,
  extentOf,
  inReadingOrder,
  partsOf,
  type Step,
  slidesOf,
  stepBack,
  stepOn,
} from './layout/presentation.ts'
export { notFitting, proportionNames, type SectionProportions, sectionProportions } from './model/section.ts'

import { stackFrame } from './edits/frames/stack-frame.ts'
import { copyBoard } from './file/copy-board.ts'

export { type Bounds, placeIndex, type SpatialIndex, spatialIndex } from './model/spatial-index.ts'
export { type PixelPoint, type Region, type Viewport, viewport, viewportAt, type WorldPoint } from './model/viewport.ts'

import { bendConnector } from './edits/connectors/bend-connector.ts'
import { connectFrames } from './edits/connectors/connect-frames.ts'
import { disconnectFrames } from './edits/connectors/disconnect-frames.ts'
import { labelConnector } from './edits/connectors/label-connector.ts'
import { moveConnectors } from './edits/connectors/move-connectors.ts'
import { reconnectFrames } from './edits/connectors/reconnect-frames.ts'
import { styleConnectors } from './edits/connectors/style-connectors.ts'
import { turnConnectors } from './edits/connectors/turn-connectors.ts'
import { addFrame } from './edits/frames/add-frame.ts'
import { deleteFrame } from './edits/frames/delete-frame.ts'
import { deleteFrames } from './edits/frames/delete-frames.ts'
import { resizeFrame } from './edits/frames/resize-frame.ts'
import { addCard } from './edits/kanban/add-card.ts'
import { addKanban } from './edits/kanban/add-kanban.ts'
import { addKanbanColumn } from './edits/kanban/add-kanban-column.ts'
import { addSwimlanes } from './edits/kanban/add-swimlanes.ts'
import { moveCard } from './edits/kanban/move-card.ts'
import { moveKanbanColumn } from './edits/kanban/move-kanban-column.ts'
import { setCard } from './edits/kanban/set-card.ts'
import { sizeLane } from './edits/kanban/size-lane.ts'
import { tidyKanban } from './edits/kanban/tidy-kanban.ts'
import { addTask } from './edits/schedules/add-task.ts'
import { deleteTask } from './edits/schedules/delete-task.ts'
import { linkTasks } from './edits/schedules/link-tasks.ts'
import { setTask } from './edits/schedules/set-task.ts'
import { unlinkTasks } from './edits/schedules/unlink-tasks.ts'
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
import { restoreConnector } from './edits/undo/restore-connector.ts'
import { restoreConnectors } from './edits/undo/restore-connectors.ts'
import { readBoard, saveBoard } from './file/snapshot.ts'
import { type EditCommand, LocalSession, type SessionHost } from './kernel/changes/local-session.ts'
import { isRefusal, refuse } from './kernel/define/refusal.ts'
import { defineType } from './kernel/define/type.ts'
import { Board, type BoardReader } from './model/frame.ts'

export { tableCsv } from './export/csv.ts'
export { textsCsv } from './export/texts.ts'
export { scheduleLayout } from './layout/schedule.ts'
export { type CommentSpot, commentedOn, commentSpot } from './model/comment-spot.ts'
export { filterHeight as tableFilterHeight, filterSays, hiddenRows, seenTable, tableSize } from './model/filter.ts'
export { type Formula, typed as cellAsTyped } from './model/formula/formulas.ts'
export { functionNames } from './model/formula/functions.ts'
export { cellName, columnLetters, shiftCells } from './model/formula/references.ts'
export { type Shown, shownTable, type Value as CellValue, workIn } from './model/formula/results.ts'
export { triedFormula } from './model/formula/tried.ts'
export { type Kanban, kanbanGrid, kanbanOf } from './model/kanban.ts'
export { lanesSized } from './model/lane-size.ts'
export {
  headingHeight as tableHeadingHeight,
  headingOf,
  isScattered,
  isSingle,
  mostColumns,
  mostRows,
  type Plot,
  plotKind,
  seriesOf,
  stacks,
} from './model/matrix.ts'
export { type Block, blockAt, isCovered, mergedBlocks, withWholeCells } from './model/merges.ts'
export { deletionOf } from './read/deletion.ts'
export { discussionsOn } from './read/discussions.ts'

import { addFormula } from './edits/frames/add-formula.ts'
import { duplicateFrames } from './edits/frames/duplicate-frames.ts'
import { flipFrames } from './edits/frames/flip-frames.ts'
import { insertFrames } from './edits/frames/insert-frames.ts'

export { type FrameGroup, frameGroup, freshIds, groupOf } from './edits/frames/insert-frames.ts'
export { layoutInput, planLayout } from './edits/frames/layout-frames.ts'

import { linkFrame } from './edits/frames/link-frame.ts'
import { lockFrame } from './edits/frames/lock-frame.ts'
import { moveFrame } from './edits/frames/move-frame.ts'
import { renameFrame } from './edits/frames/rename-frame.ts'
import { reparentFrame } from './edits/frames/reparent-frame.ts'
import { restyleFrames, type StyleSet } from './edits/frames/restyle-frames.ts'
import { restoreFrame } from './edits/undo/restore-frame.ts'

export type { Board } from './model/frame.ts'
export {
  ancestry,
  type BoardReader,
  type Frame,
  type FramePreview,
  frameInWorld,
  groupId,
  scene,
} from './model/frame.ts'
export { boardSwap, copyBoard }

import { convertFrames } from './edits/frames/convert-frames.ts'

export { isConvertible } from './edits/frames/convert-frames.ts'

import { insertNotes } from './edits/frames/insert-notes.ts'
import { reactToFrame, restoreReaction } from './edits/frames/react-to-frame.ts'
import { setFormula } from './edits/frames/set-formula.ts'
import { tagFrames } from './edits/frames/tag-frames.ts'
import { writeFrame } from './edits/frames/write-frame.ts'
import { setBackground } from './edits/theme/set-background.ts'
import { setTheme } from './edits/theme/set-theme.ts'
import { restoreGroup } from './edits/undo/restore-group.ts'

export { mostNotes, noteGrid, noteLetters } from './edits/frames/insert-notes.ts'
export { revealNotes, type WrittenNote } from './edits/frames/reveal-notes.ts'

import { arrangeSlides } from './edits/slides/arrange-slides.ts'
import { setSlide } from './edits/slides/set-slide.ts'
import { restoreSlides } from './edits/undo/restore-slides.ts'
import { replaceText, restoreText } from './edits/words/replace-text.ts'

export { type Found, find } from './read/find.ts'
export { groupExtent, groupPicture } from './templates/group-picture.ts'
export { mondayOf, type Template, templates } from './templates/templates.ts'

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
export { checkBoard } from './check/check-board.ts'
export type { Fault, Finding } from './check/finding.ts'
export { formulaHint, withoutResult } from './check/formulas.ts'
export { type Mention, mentionsIn } from './drawing/changing/mentions.ts'
export { type FontBook, fontsAsNeeded, loadFonts } from './drawing/fonts/font-book.ts'
export { fontFiles, rareFontFiles } from './drawing/fonts/font-files.data.ts'
export { lackingSays } from './drawing/fonts/lost-letters.ts'
export { isTurned } from './drawing/pictures/is-turned.ts'
export { pictureSize } from './drawing/pictures/picture-size.ts'
export { type Area, onlyFrames, type Sheet, sheetsOf, topFrames, type Wanted } from './export/part.ts'
export { type Exported, pdf } from './export/pdf.ts'
export { pptx } from './export/pptx.ts'
export { shownFile } from './export/shown-pictures.ts'
export { usedLetters } from './export/used-letters.ts'
export { type BoardFile, boardFileEnd, boardFileLimit, readBoardFile, saveBoardFile } from './file/board-file.ts'
export { readExcalidraw } from './import/excalidraw.ts'
export { besideAll, type Imported, inserting } from './import/insert.ts'
export { mermaidFault, mermaidKinds, mermaidLeftOut } from './import/mermaid/read.ts'
export {
  type MakePicture,
  nextSlide,
  type OfficeContents,
  type OfficeWish,
  officeContents,
  readOffice,
} from './import/office.ts'
export { type PageShown, pagesOf } from './import/pages.ts'
export { holdsCells, readTable } from './import/table.ts'
export type { Recorded, StoredEdit } from './kernel/changes/change.ts'
export { LocalCopy, type Lost, type Waiting } from './kernel/changes/local-copy.ts'
export { type Attempt, type Guard, OpenArtifact } from './kernel/changes/open-artifact.ts'
export type { Context, RawEdit } from './kernel/define/edit.ts'
export { isRefusal, type Refusal } from './kernel/define/refusal.ts'
export { atLeast, type Role, roles } from './kernel/define/role.ts'
export type { FileHost, FileView } from './kernel/messages/file-host.ts'
export { Change, LiveEvent, SentChange, SentUndo } from './kernel/messages/live.ts'
export {
  Ballot,
  type Meeting,
  meetingNeeds,
  mostPrivateNotes,
  type PrivateNote,
  PrivateRound,
  SentPrivateNote,
  type Timer,
  TimerStep,
  tally,
  timerLingers,
  type Vote,
  VoteAsked,
  wrongBallot,
} from './kernel/messages/meeting.ts'
export {
  type Camera,
  coloursOf,
  type Here,
  joined,
  type Member,
  type Moved,
  mostChosen,
  mostLaserPoints,
  movedOn,
  type PersonHere,
  reactions,
  SentGather,
  SentHere,
  SentReaction,
  type Spot,
  viewOf,
} from './kernel/messages/presence.ts'
export { type ConnectorMark, connectorMarks } from './layout/connector-marks.ts'
export { type Pill, reactionPills } from './layout/extras.ts'
export {
  areFormulasLoaded,
  formulaMarks,
  formulaProblem,
  formulaSize,
  formulasOf,
  loadFormulas,
} from './layout/formula.ts'
export { boxOf } from './layout/free-place.ts'
export { frameExtras, labelMarks, labelPlace, plain } from './layout/label.ts'
export { type LineLabel, labelRoom, labelsOf } from './layout/line-labels.ts'
export { artworkPaint, highlighterOpacity, linkHead, linkWords, mirror, segments } from './layout/media.ts'
export { branchBox, mapDiagram, mapNodes } from './layout/mind-map.ts'
export { outlined } from './layout/outlined.ts'
export { cssFont, paletteOf } from './layout/palette.ts'
export { preview } from './layout/preview.ts'
export {
  connectorAt,
  counts,
  lookOf,
  loosened,
  placeOn,
  pointAlong,
  type Route,
  Router,
  reachOf,
  routeEach,
  routes,
  semanticLabels,
} from './layout/routes.ts'
export { shapeMarks } from './layout/shape-marks.ts'
export { boxAsTurned } from './layout/turned-box.ts'
export { altOf } from './model/about.ts'
export { type Background, isDeep, type Pattern, patternColour, patternStep, patterns } from './model/background.ts'
export { branchTree, foldedInto, mapLayouts, mapLines, opened, withBranch } from './model/branches.ts'
export {
  type Connector,
  connected,
  dashes,
  type End,
  flows,
  framesOf,
  heads,
  lines,
  placeForLabel,
  type Revision,
  relocated,
  revised,
  wordsOnLine,
} from './model/connector.ts'
export { diagram } from './model/diagram.ts'
export { faceBounds } from './model/face.ts'
export { bareFormula, formulaLook, longestFormula } from './model/formula.ts'
export { embedOrigins, type LiveEmbed, linkSize, liveEmbed, webAddress, webLink } from './model/link.ts'
export { type Artwork, byteLimit, type Picture, type Sample, scaledInk, shownPart } from './model/media.ts'
export { contentName } from './model/restyle.ts'
export { carriedRuns, joinedRuns, type WrittenRun, wordsOf } from './model/run.ts'
export { cardinality } from './model/semantic.ts'
export { movedPath, type Preset, type ShapeKind, shapeGroups, shapeIn, shapeKinds, titleHeight } from './model/shape.ts'
export {
  aligns,
  borderOf,
  firstStyle,
  fontNames,
  lists,
  type Style,
  verticalAligns,
} from './model/style.ts'
export { type Theme, type ThemeName, themeNames, themeProblem, themes } from './model/theme.ts'
export { usualLook } from './model/theme-look.ts'
export { type BoardPart, describeBoard } from './read/describe.ts'
export { commentedPlace, type Difference, differences } from './read/differences.ts'
export { eraser } from './read/erase.ts'
export { type Recognised, recognise } from './read/recognise.ts'
export { type TagOnBoard, tagColours, tagsOf } from './read/tags.ts'
export { wordsOn } from './read/words.ts'
export type { Element, Node } from './xml/element.ts'
export { refuse }
