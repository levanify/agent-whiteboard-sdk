import type { Updates } from '../controls/model.ts'
import { phrase } from '../language/phrase.ts'
import type { Ready } from './aiming.ts'
import type { Change, Command, Model } from './editor-model.ts'
import type { Brush } from './pens.ts'
import { isKind } from './steps.ts'
import type { Tool } from './tools.ts'

/** What is in the hand. */
export interface ToolMessages {
  readonly ToolTaken: { readonly tool: Tool }
  /** The tool did what it is for. */
  readonly ToolUsed: object
  readonly ToolPutAway: object
  readonly ToolsKept: { readonly keeps: boolean }
  /** Another pen or the eraser, or none of them. */
  readonly BrushTaken: { readonly brush: Brush | undefined }
  /** A pen touched the board while no tool was out. */
  readonly PenTouched: { readonly contact: PointerEvent }
  /** The first stroke has begun. */
  readonly InkBegan: object
  /** Something is ready to go where a person points. */
  readonly Aimed: { readonly ready: Ready }
  readonly SpaceHeld: { readonly holds: boolean }
  readonly GridTurned: { readonly on: boolean }
  readonly Pressed: { readonly touches: boolean }
}
const onCanvas: Command = { _tag: 'Focus', on: '.ao-board-canvas' }
function take(model: Model, tool: Tool): Change {
  if (isKind(tool)) return [{ ...model, tool, form: undefined }, [onCanvas]]
  // Whoever takes the arrow by hand wants to choose with the pen as well.
  const pens = { ...model.pens, atOnce: tool === 'draw' || tool === 'erase' }
  // The focus goes to the board, so that Enter, Escape and the letters do not go to the button that was pressed.
  return tool === 'line' || tool === 'arrow'
    ? [{ ...model, tool, pens, form: undefined }, [onCanvas]]
    : [{ ...model, tool, pens }, []]
}
export const toolUpdates: Updates<Model, Command, ToolMessages> = {
  ToolTaken: (model, { tool }) => take(model, tool),
  ToolUsed: (model) => [model.keepsTool ? model : { ...model, tool: 'select' }, []],
  ToolPutAway: (model) => [{ ...model, tool: 'select' }, []],
  ToolsKept: (model, { keeps }) => [
    { ...model, keepsTool: keeps },
    [
      {
        _tag: 'Say',
        words: keeps ? phrase('Tools stay until you put them away') : phrase('Tools go away after they were used once'),
        topic: 'tool',
      },
    ],
  ],
  BrushTaken: (model, { brush }) =>
    brush === undefined
      ? take(model, 'select')
      : [{ ...model, tool: brush.erases ? 'erase' : 'draw', pens: { ...brush, atOnce: true } }, []],
  PenTouched: (model, { contact }) => [{ ...model, contact, tool: 'draw' }, []],
  InkBegan: (model) => [{ ...model, contact: undefined }, []],
  // Enter puts it in the middle, as it does with every other tool.
  Aimed: (model, { ready }) => [{ ...model, ready, tool: 'ready' }, [onCanvas]],
  SpaceHeld: (model, { holds }) => [model.holdsSpace === holds ? model : { ...model, holdsSpace: holds }, []],
  GridTurned: (model, { on }) => [{ ...model, grid: on }, []],
  Pressed: (model, { touches }) => [model.touches === touches ? model : { ...model, touches }, []],
}
