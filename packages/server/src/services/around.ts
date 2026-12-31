import { Layer } from 'effect'
import { MeetingNews } from './meeting-news.ts'
import { Meetings } from './meetings.ts'
import { Previews } from './previews.ts'
import { PrivateNotes } from './private-notes.ts'
import { SeenComments } from './seen-comments.ts'
import { Shelf } from './shelf.ts'
import { SavedTemplates } from './templates.ts'
import { Versions } from './versions.ts'

/** What people keep about boards, and what they do together on one. */
export const aroundLayer = Layer.mergeAll(
  Meetings.layer,
  PrivateNotes.layer,
  Previews.layer,
  SavedTemplates.layer,
  SeenComments.layer,
  Shelf.layer,
  Versions.layer,
).pipe(Layer.provideMerge(MeetingNews.layer))
