import type { Updates } from '../controls/model.ts'
import type { OwnNote } from '../private-writing.ts'
import type { Command, Model } from './editor-model.ts'
import type { WorldFrame } from './frame-properties.tsx'
import type { LineWords } from './line-words.ts'
import type { Cropping } from './picture-steps.ts'
import type { Placing } from './placing.ts'
import { lookToWrite } from './writing-room.ts'

/** What is written or cropped on the board itself. */
export interface WritingMessages {
  /** `frame` is needed only with a finger, where the board moves so that there is room for the keyboard. */
  readonly WritingBegan: { readonly id: string; readonly frame: WorldFrame | undefined; readonly isPhone: boolean }
  readonly DraftBegan: { readonly draft: Placing }
  /** Whatever was written there: its field is closed. */
  readonly WritingEnded: { readonly id?: string | undefined }
  /** On the label of a line, or on none any more. */
  readonly LineWritten: { readonly line: LineWords | undefined }
  /** `letters` is the size of its words. */
  readonly SecretWritten: {
    readonly note: OwnNote | undefined
    readonly side: number
    readonly letters: number
    readonly isPhone: boolean
  }
  readonly Pasted: { readonly id: string | undefined }
  readonly Cropped: { readonly crop: Cropping }
  readonly CropEnded: object
}
export const writingUpdates: Updates<Model, Command, WritingMessages> = {
  WritingBegan: (model, { id, frame, isPhone }) => {
    if (!model.touches || frame === undefined) return [{ ...model, writing: id }, []]
    // The title of a section is written at its top.
    const box = frame.style?.preset === 'section' ? { ...frame, height: 0 } : frame,
      sight = lookToWrite(box, frame.style?.size ?? 14, model.size, model.sight.zoom)
    return [{ ...model, writing: id, sight, panel: model.panel && !isPhone }, []]
  },
  DraftBegan: (model, { draft }) => [{ ...model, draft }, []],
  WritingEnded: (model, { id }) => [
    { ...model, writing: undefined, draft: id !== undefined && model.draft?.id === id ? undefined : model.draft },
    [],
  ],
  LineWritten: (model, { line }) => [{ ...model, line }, []],
  SecretWritten: (model, { note, side, letters, isPhone }) => {
    if (note === undefined || !model.touches) return [{ ...model, secret: note }, []]
    const sight = lookToWrite({ ...note, width: side, height: side }, letters, model.size, model.sight.zoom)
    return [{ ...model, secret: note, sight, panel: model.panel && !isPhone }, []]
  },
  Pasted: (model, { id }) => [{ ...model, pasted: id }, []],
  Cropped: (model, { crop }) => [{ ...model, crop }, []],
  CropEnded: (model) => [{ ...model, crop: undefined }, [{ _tag: 'FocusCanvas' }]],
}
