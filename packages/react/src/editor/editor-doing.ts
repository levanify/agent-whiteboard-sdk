import type { Connector } from '@agent-whiteboard/engine'
import { askForFiles } from '../controls/choose-files.tsx'
import { phrase } from '../language/phrase.ts'
import type { Aim } from './aiming.ts'
import { pictureKinds } from './any-picture.ts'
import type { Doing } from './board-actions.ts'
import type { Chosen, Picked, Point } from './chosen.ts'
import { placeAt } from './comment-place.ts'
import type { useActing } from './editor-acts.ts'
import type { Model } from './editor-model.ts'
import type { Message } from './editor-update.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { newWords } from './line-words.ts'
import type { pasting } from './pasting.ts'
import { copyStyle, pasteStyle, styleClipboard } from './style-clipboard.ts'
import { type chosenCells, firstCell } from './table-range.ts'

const turnFullScreen = (): void => {
  const board = document.activeElement?.closest('.ao-board') ?? document.querySelector('.ao-board')
  // The browser can say no, and then everything stays as it is.
  void (document.fullscreenElement === null ? board?.requestFullscreen() : document.exitFullscreen())?.catch(
    () => undefined,
  )
}
interface Input extends Pick<Controls, 'send'> {
  readonly acts: ReturnType<typeof useActing>
  readonly board: ReturnType<typeof pasting>
  readonly dispatch: (message: Message) => void
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly chosen: Chosen
  readonly chosenNow: Picked
  readonly changeable: Picked
  readonly openFrames: readonly WorldFrame[]
  readonly remove: () => void
  /** The only thing that is chosen, and its frame if this person may change it. */
  readonly one: string | undefined
  readonly active: WorldFrame | undefined
  readonly isFree: boolean
  readonly inCells: ReturnType<typeof chosenCells>
  readonly menu: Model['menu']
  readonly adds: boolean
  readonly center: Point
  /** Where a point of the page is on the board, and where the mouse is there. */
  readonly worldAt: (event: { readonly clientX: number; readonly clientY: number }) => Point
  readonly pasteAt: () => Point
  readonly heldStyle: ReturnType<typeof styleClipboard.held>
  readonly aim: Aim
  /** Keeps the crop that is under way, or is not there without one. */
  readonly keepCrop: (() => void) | undefined
  readonly linkTo: ((id: string) => string) | undefined
  readonly step: Doing['step']
  readonly fit: () => void
  readonly zoomToChosen: () => void
  readonly togglePanel: () => void
}
/**
 * What the actions of the board do. As a hook, so that the React compiler keeps it from press to press: what a plain
 * function gets after another hook of the canvas ran would be made again each time.
 */
export function useDoing(on: Input): Doing {
  'use memo'
  const { acts, board, dispatch, send, frames, edges, chosen, openFrames, one, active, menu, center, heldStyle } = on,
    { linkTo, inCells } = on
  const placeOfMenu = ({ x, y }: NonNullable<Model['menu']>) => on.worldAt({ clientX: x, clientY: y })
  return {
    choose: acts.choose,
    setTool: (tool) => dispatch({ _tag: 'ToolTaken', tool }),
    chooseMore: () => dispatch({ _tag: 'AddsTurned', adds: !on.adds }),
    keepTool: (keeps) => dispatch({ _tag: 'ToolsKept', keeps }),
    add: (kind) => acts.add(kind, center),
    clipboard: (what) => {
      if (inCells !== undefined && active !== undefined && on.isFree)
        void board.cellsFromMenu(what, inCells, (range) =>
          dispatch({ _tag: 'CellsPicked', cells: { table: active.id, range } }),
        )
      else if (what === 'paste') void board.pasteFromMenu(menu === undefined ? on.pasteAt() : placeOfMenu(menu))
      else
        void board.copyFromMenu(what === 'cut' ? on.changeable : on.chosenNow).then((isCopied) => {
          if (isCopied && what === 'cut') on.remove()
        })
    },
    copyStyle: chosen.size === 1 && active !== undefined ? () => styleClipboard.keep(copyStyle(active)) : undefined,
    pasteStyle:
      heldStyle === undefined || openFrames.length === 0
        ? undefined
        : () => {
            const ids = openFrames.map((frame) => frame.id)
            send(pasteStyle(heldStyle, ids), 'Paste style')
          },
    duplicate: () => board.duplicate(on.chosenNow, { x: 20, y: 20 }),
    remove: on.remove,
    write: () => {
      if (active === undefined && one !== undefined)
        dispatch({ _tag: 'LineWritten', line: { edge: one, which: undefined } })
      if (active === undefined || !on.isFree) return
      const table = active.matrix?.plot === undefined ? active.matrix : undefined,
        first = table && firstCell(table)
      if (table === undefined) acts.startWriting(active.id)
      else if (first !== undefined) dispatch({ _tag: 'CellsPicked', cells: { table: active.id, range: first } })
    },
    crop: () => {
      if (on.keepCrop !== undefined) on.keepCrop()
      else if (active !== undefined) acts.startCrop(active.id)
    },
    addLabel: () => {
      const line = edges.find(({ id }) => id === one)
      if (line !== undefined) dispatch({ _tag: 'LineWritten', line: newWords(line) })
    },
    turnLine: () => {
      if (one !== undefined) send([{ edit: 'turnConnectors', ids: [one] }], 'Turn a line round')
    },
    connect: () => dispatch({ _tag: 'FindingTurned', what: 'frames' }),
    goToLine: ([first, ...others]) => {
      if (others.length > 0) dispatch({ _tag: 'FindingTurned', what: 'lines' })
      else if (first !== undefined) acts.goTo(first)
    },
    comment: () => {
      const at = menu === undefined || active !== undefined ? undefined : placeOfMenu(menu)
      dispatch({
        _tag: 'CommentAsked',
        at: at && { ...at, on: one, at: placeAt(at, one, edges, frames) },
        byMenu: menu !== undefined,
      })
    },
    step: on.step,
    scale: (by) => dispatch({ _tag: 'Scaled', by }),
    resetZoom: () => dispatch({ _tag: 'ZoomSet', zoom: 1 }),
    fit: on.fit,
    zoomToChosen: on.zoomToChosen,
    fullScreen: document.fullscreenEnabled ? turnFullScreen : undefined,
    setGrid: (grid) => dispatch({ _tag: 'GridTurned', on: grid }),
    showShortcuts: () => dispatch({ _tag: 'ShortcutsTurned', shows: true }),
    showPalette: () => dispatch({ _tag: 'FindingTurned', what: 'actions' }),
    togglePanel: on.togglePanel,
    openForm: (form) => dispatch({ _tag: 'FormTurned', form }),
    addPicture: () =>
      askForFiles({
        accept: pictureKinds,
        many: true,
        onFiles: (files) => void board.addFiles(files, center, frames, on.aim),
      }),
    grow: acts.grow,
    goTo: acts.goTo,
    copyLink:
      linkTo === undefined
        ? undefined
        : (id) =>
            void navigator.clipboard
              .writeText(linkTo(id))
              .catch(() =>
                dispatch({ _tag: 'Refused', says: phrase('The browser did not let this page use the clipboard') }),
              ),
    find: () => dispatch({ _tag: 'FindAsked' }),
    openTemplates: () => dispatch({ _tag: 'OverTurned', over: 'templates' }),
    showThemes: () => dispatch({ _tag: 'ThemesAsked', was: chosen }),
    showOutline: () => dispatch({ _tag: 'OutlineAsked' }),
    turnMap: () => dispatch({ _tag: 'MapTurned' }),
    present: () => dispatch({ _tag: 'PresentingBegan', was: chosen }),
  }
}
