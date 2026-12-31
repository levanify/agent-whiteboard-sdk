import { type Here, joined, type LiveEvent } from '@agent-whiteboard/engine'

/** Puts an event in line for a reader who may be slow. Newer places replace older ones, and the end leaves nothing. */
export function queued(
  queue: readonly LiveEvent[],
  event: Exclude<LiveEvent, { kind: 'changed' }>,
): readonly LiveEvent[] {
  switch (event.kind) {
    case 'closed':
      return [event]
    case 'board':
    case 'people':
    case 'members':
    case 'meeting':
    case 'gathered':
      return [...queue.filter(({ kind }) => kind !== event.kind), event]
    case 'reacted':
      return queue.length > 200 ? queue : [...queue, event]
    case 'moved': {
      const places = new Map<string, Here>()
      for (const { connection, here } of queue
        .flatMap((one) => (one.kind === 'moved' ? one.moved : []))
        .concat(event.moved)) {
        const before = places.get(connection)
        places.set(connection, before === undefined ? here : joined(before, here))
      }
      const moved = Array.from(places, ([connection, here]) => ({ connection, here }))
      return [...queue.filter(({ kind }) => kind !== 'moved'), { kind: 'moved', moved }]
    }
    default:
      return [...queue, event]
  }
}
