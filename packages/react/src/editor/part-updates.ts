import type { Updates } from '../controls/model.ts'
import { keptTip, type Tip } from './chart-editor.tsx'
import { choosing } from './choice-updates.ts'
import { type Box, type Chosen, nothing } from './chosen.ts'
import type { MenuPlace } from './context-menu.tsx'
import { type Command, type Finding, type Model, type Remark, refusing } from './editor-model.ts'
import type { Over } from './over-canvas.tsx'
import type { Tab } from './properties.tsx'
import { lookAt } from './sight.ts'
import type { Form } from './steps.ts'

/** What is open around the board and over it. */
export interface PartMessages {
  /** On a phone `box` is what is chosen, which would be under the panel. */
  readonly PanelTurned: { readonly box: Box | undefined }
  readonly PanelClosed: object
  readonly TabShown: { readonly tab: Tab }
  /** The key for the outline opens it, and closes it again. */
  readonly OutlineAsked: object
  readonly ThemesAsked: { readonly was: Chosen }
  /** Somebody wants to comment, with the menu at the place `at`. The menu is closed by then. */
  readonly CommentAsked: { readonly at: Remark | undefined; readonly byMenu: boolean }
  /** Somebody opened a discussion that is on the board. */
  readonly CommentsShown: object
  /** The comment is on the board, so the next one goes elsewhere. */
  readonly CommentWritten: object
  readonly BranchPicked: { readonly branch: string | undefined }
  readonly Refused: { readonly says: string | undefined }
  readonly MenuTurned: { readonly at: MenuPlace | undefined }
  readonly FindingTurned: { readonly what: Finding | undefined }
  readonly FormTurned: { readonly form: Form | undefined }
  readonly OverTurned: { readonly over: Over }
  readonly FindAsked: object
  readonly ShortcutsTurned: { readonly shows: boolean }
  readonly MapTurned: object
  readonly TipMoved: { readonly tip: Tip | undefined }
  readonly PresentingBegan: { readonly was: Chosen }
  readonly PresentingEnded: object
  /** Escape leaves the first of what goes on: a crop, a presentation, finding, a tool or the choice. */
  readonly Escaped: {
    readonly isCropping: boolean
    readonly isOnCanvas: boolean
    readonly was: Chosen
  }
}
export const partUpdates: Updates<Model, Command, PartMessages> = {
  PanelTurned: (model, { box }) => {
    const { size, sight } = model,
      panel = !model.panel
    if (!panel || box === undefined) return [{ ...model, panel }, []]
    // The sheet of a phone takes the lower half of the board.
    return [{ ...model, panel, sight: lookAt(box, { ...size, height: size.height * 0.44 }, sight.zoom) }, []]
  },
  PanelClosed: (model) => [{ ...model, panel: false }, []],
  TabShown: (model, { tab }) => [{ ...model, tab }, []],
  OutlineAsked: (model) =>
    model.panel && (model.tab === 'outline' || model.tab === 'slides')
      ? [{ ...model, panel: false }, []]
      : [{ ...model, panel: true, tab: 'outline' }, [{ _tag: 'Focus', on: '.ao-tree' }]],
  ThemesAsked: (model, { was }) => {
    const [next, commands] = choosing(model, nothing, was)
    return [{ ...next, panel: true, tab: 'properties' }, [...commands, { _tag: 'Focus', on: '.ao-themes button' }]]
  },
  CommentAsked: (model, { at, byMenu }) => [
    { ...model, panel: true, tab: 'comments', remark: byMenu ? (at ?? model.remark) : undefined },
    [{ _tag: 'Focus', on: '.ao-panel .ao-writing textarea' }],
  ],
  CommentsShown: (model) => [{ ...model, panel: true, tab: 'comments' }, []],
  CommentWritten: (model) => [{ ...model, remark: undefined }, []],
  BranchPicked: (model, { branch }) => [{ ...model, branch }, []],
  Refused: (model, { says }) => [refusing(model, says), []],
  MenuTurned: (model, { at }) => [{ ...model, menu: at }, []],
  FindingTurned: (model, { what }) => [{ ...model, finding: what }, []],
  FormTurned: (model, { form }) => [{ ...model, form }, []],
  OverTurned: (model, { over }) => [{ ...model, over }, []],
  FindAsked: (model) => [{ ...model, tool: 'select', over: 'find' }, [{ _tag: 'FocusFind' }]],
  ShortcutsTurned: (model, { shows }) => [{ ...model, showsShortcuts: shows }, []],
  MapTurned: (model) => [{ ...model, showsMap: !model.showsMap }, [{ _tag: 'KeepMap', shows: !model.showsMap }]],
  TipMoved: (model, { tip }) => {
    const next = keptTip(model.tip, tip)
    return [next === model.tip ? model : { ...model, tip: next }, []]
  },
  PresentingBegan: (model, { was }) => {
    const [next, commands] = choosing(model, nothing, was)
    return [{ ...next, tool: 'select', over: undefined, presenting: true }, [...commands, { _tag: 'StopFollowing' }]]
  },
  PresentingEnded: (model) => [{ ...model, presenting: false }, []],
  Escaped: (model, { isCropping, isOnCanvas, was }) => {
    if (isCropping) return [{ ...model, crop: undefined }, [{ _tag: 'FocusCanvas' }]]
    if (model.presenting) return [{ ...model, presenting: false }, []]
    if (model.over === 'find') return [{ ...model, over: undefined }, []]
    if (model.tool !== 'select') return [{ ...model, tool: 'select' }, []]
    const [next, commands] = choosing(model, nothing, was)
    return [next, isOnCanvas ? [...commands, { _tag: 'FocusCanvas' }] : commands]
  },
}
