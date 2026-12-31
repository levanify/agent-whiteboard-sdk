import { type MessageOf, updating } from '../controls/model.ts'
import { type ChoiceMessages, choiceUpdates } from './choice-updates.ts'
import type { Change, Command, Model } from './editor-model.ts'
import { type PartMessages, partUpdates } from './part-updates.ts'
import { type SightMessages, sightUpdates } from './sight-updates.ts'
import { type ToolMessages, toolUpdates } from './tool-updates.ts'
import { type WritingMessages, writingUpdates } from './writing-updates.ts'

interface Messages extends SightMessages, ChoiceMessages, ToolMessages, WritingMessages, PartMessages {}
/** What happened in the editor of one board. */
export type Message = MessageOf<Messages>
/** What the editor is after that, and what is left to do. It touches nothing itself. */
export const update: (model: Model, message: Message) => Change = updating<Model, Command, Messages>({
  ...sightUpdates,
  ...choiceUpdates,
  ...toolUpdates,
  ...writingUpdates,
  ...partUpdates,
})
