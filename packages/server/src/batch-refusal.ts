import { type BoardReader, board as boardType, type RawEdit, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { z } from 'zod'

const listed = (name: string) => boardType.edits.find((edit) => edit.name === name)
/** In these places an edit names something that is on the board already. */
const namesOne = ['id', 'parent', 'kanban', 'table', 'column', 'before', 'relativeTo', 'from', 'to'],
  namesMany = ['ids', 'slides', 'lanes']
/** An edit that works without an ID makes something, and the ID is the new one. */
const isOwn = (name: string, place: string) =>
  place === 'id' &&
  listed(name)
    ?.input.safeParse({})
    .error?.issues.every(({ path }) => path[0] !== 'id') === true
function named({ edit, ...input }: RawEdit): readonly string[] {
  const fields: Readonly<Record<string, unknown>> = input
  const one = namesOne.flatMap((place) => {
    const value = fields[place],
      id = typeof value === 'object' && value !== null && 'id' in value ? value.id : value
    return typeof id === 'string' && !isOwn(edit, place) ? [id] : []
  })
  const many = namesMany.flatMap((place) => (Array.isArray(fields[place]) ? (fields[place] as unknown[]) : []))
  return [...one, ...many.filter((id) => typeof id === 'string')]
}
/** What an edit could not find: IDs that are neither on the board nor made earlier in the batch. */
function lost(edits: readonly RawEdit[], index: number, { frames, edges }: BoardReader, message: string): string {
  const failed = edits[index]
  if (failed === undefined) return ''
  const has = new Set<string>([...frames.keys(), ...edges.keys()]),
    earlier = JSON.stringify(edits.slice(0, index)),
    asked = named(failed),
    // Columns, rows, tasks and branches have IDs too, but not on the board itself.
    gone = asked.filter(
      (id) =>
        !message.includes(id) &&
        !has.has(id) &&
        !/^[crnm]_/.test(id) &&
        !earlier.includes(`"id":${JSON.stringify(id)}`),
    )
  const table = asked.map((id) => [...frames.values()].find((frame) => frame.id === id)).find((frame) => frame?.matrix)
  if (table?.matrix !== undefined && message.startsWith('This table')) {
    const columns = table.matrix.columns.map(({ id, label }) => `${id} (${label})`),
      rows = table.matrix.rows.map(({ id }) => id),
      some = (all: readonly string[]) => all.slice(0, 20).join(', ') + (all.length > 20 ? ' and more' : '')
    return `. The columns of ${table.id} are ${some(columns)} and its rows ${some(rows)}`
  }
  if (gone.length > 0) return `. This board has no ${[...new Set(gone)].slice(0, 5).join(', ').slice(0, 300)}`
  return ''
}
type Shape = Readonly<Record<string, unknown>>
/** How to write an edit, for an agent that wrote it in another way. */
function rightWay(name: string, input: object): string {
  const edit = listed(name),
    issues = edit?.input.safeParse(input).error?.issues
  if (edit === undefined || issues === undefined) return ''
  let def = edit.input._zod.def as { innerType?: z.ZodType; shape?: Shape }
  while (def.innerType !== undefined) def = def.innerType._zod.def as typeof def
  if (issues.some(({ code, path }) => code === 'unrecognized_keys' && path.length === 0))
    return `. It takes ${Object.keys(def.shape ?? {}).join(', ')}`
  const example = JSON.stringify({ edit: name, ...(edit.example as object) })
  return issues.some(({ code }) => code === 'invalid_type' || code === 'invalid_union') && example.length <= 400
    ? `. For example ${example}`
    : ''
}
function unknownName(name: string): Refusal {
  const names = boardType.edits.map((edit) => edit.name),
    alike = names.filter((one) => one.startsWith(name) || name.startsWith(one)),
    // Another word for the same: addNotes for insertNotes.
    about = /[A-Z].*/.exec(name)?.[0],
    near = alike.length > 0 || about === undefined ? alike : names.filter((one) => one.endsWith(about))
  return refuse(
    'invalid',
    `There is no edit ${name}. ${near.length === 0 ? '' : `Did you mean ${near.slice(0, 3).join(' or ')}? `}list_edits shows them all`,
  )
}
/** The same refusal with the edit it is about, because an agent sends up to a thousand of them at once. */
export function inBatch(
  { refused, message }: Refusal,
  index: number,
  edits: readonly RawEdit[],
  reader: BoardReader,
): Refusal {
  const { edit: name = '', ...input } = edits[index] ?? {},
    said = listed(name) === undefined ? unknownName(name).message : message,
    more =
      refused === 'deleted'
        ? lost(edits, index, reader, message)
        : refused === 'changed_since'
          ? '. Use read_board and send the batch again with the new revision'
          : refused === 'too_large'
            ? ''
            : rightWay(name, input),
    place = edits.length === 1 ? '' : `Edit ${index + 1} of ${edits.length}, ${name}: `
  return refuse(refused, `${place}${said}${more}`)
}
