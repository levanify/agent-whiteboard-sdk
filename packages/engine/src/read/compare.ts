import { readBoard } from '../file/snapshot.ts'
import { isRefusal } from '../kernel/define/refusal.ts'

function changes<Key, Value>(before: ReadonlyMap<Key, Value>, after: ReadonlyMap<Key, Value>) {
  const changed: Key[] = [],
    added: Key[] = [],
    removed: Key[] = []
  for (const [id, value] of before) {
    if (!after.has(id)) removed.push(id)
    else if (JSON.stringify(value) !== JSON.stringify(after.get(id))) changed.push(id)
  }
  for (const id of after.keys()) if (!before.has(id)) added.push(id)
  return { changed, added, removed }
}

export function compare(before: Uint8Array, after: Uint8Array) {
  const from = readBoard(before),
    to = readBoard(after)
  if (isRefusal(from)) return from
  if (isRefusal(to)) return to
  return { frames: changes(from.frames, to.frames), edges: changes(from.edges, to.edges) }
}
