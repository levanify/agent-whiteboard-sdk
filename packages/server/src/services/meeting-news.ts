import { Context, Layer } from 'effect'

/** News about the timer, the vote and the private notes of a board: for everybody who has it open, or for one person. */
type Listener = (board: string, only?: string) => void
export class MeetingNews extends Context.Service<
  MeetingNews,
  { readonly listen: (listener: Listener) => void; readonly tell: Listener }
>()('whiteboard/MeetingNews') {
  static readonly layer = Layer.sync(MeetingNews, () => {
    const listeners = new Set<Listener>()
    return MeetingNews.of({
      listen: (listener) => void listeners.add(listener),
      tell: (board, only) => {
        for (const listener of listeners) listener(board, only)
      },
    })
  })
}
