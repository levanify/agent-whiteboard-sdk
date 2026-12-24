import type { Branch } from '../model/branches.ts'
import { filterSays } from '../model/filter.ts'
import { typed } from '../model/formula/formulas.ts'
import type { Frame } from '../model/frame.ts'
import { isSame, quoted } from './look-words.ts'

type Part<Name extends keyof Frame> = Frame[Name] | undefined
const list = (words: readonly string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

/** A frame without a label is called something like "a table" already. */
export const the = (kind: string, name: string): string => (name.startsWith('a ') ? name : `the ${kind} ${name}`)

const cardParts = { description: 'description', status: 'status', person: 'person', due: 'date' } as const
export function cardSays(before: Part<'card'>, after: Part<'card'>, name: string): readonly string[] {
  if (after === undefined) return [`Made ${name} an ordinary frame`]
  if (before === undefined) return [`Made ${name} a card`]
  return (['description', 'status', 'person', 'due'] as const)
    .filter((part) => before[part] !== after[part])
    .map((part) => {
      const now = after[part]
      if (now === undefined) return `Took the ${cardParts[part]} from ${name}`
      if (part === 'person') return `Gave ${name} to ${now}`
      return part === 'due' ? `Made ${name} due on ${now}` : `Set the ${cardParts[part]} of ${name} to ${quoted(now)}`
    })
}

export function tagSays(before: Part<'tags'>, after: Part<'tags'>, name: string): readonly string[] {
  const names = (tags: Part<'tags'>, others: Part<'tags'>) =>
    (tags ?? []).filter((tag) => !others?.some((one) => one.name === tag.name)).map((tag) => quoted(tag.name))
  const added = names(after, before),
    gone = names(before, after)
  if (added.length + gone.length === 0) return [`Changed the colour of a tag on ${name}`]
  return [
    ...(added.length === 0 ? [] : [`Tagged ${name} with ${list(added)}`]),
    ...(gone.length === 0 ? [] : [`Took the ${gone.length === 1 ? 'tag' : 'tags'} ${list(gone)} from ${name}`]),
  ]
}

export function reactionSays(before: Part<'reactions'>, after: Part<'reactions'>, name: string): readonly string[] {
  const those = (all: Part<'reactions'>, others: Part<'reactions'>) =>
    (all ?? []).filter((one) => !others?.some(({ by, emoji }) => by === one.by && emoji === one.emoji))
  const added = those(after, before).map(({ byName, emoji }) => `Added the ${emoji} of ${byName} to ${name}`),
    gone = those(before, after).map(({ byName, emoji }) => `Took the ${emoji} of ${byName} from ${name}`)
  return [...added, ...gone]
}

export function tableSays(before: Part<'matrix'>, after: Part<'matrix'>, name: string): string {
  if (before === undefined || after === undefined)
    return after === undefined ? `Took the table out of ${name}` : `Made ${name} a table`
  const [rows, columns] = [after.rows.length - before.rows.length, after.columns.length - before.columns.length]
  const counted = (by: number, one: string): readonly string[] =>
    by === 0 ? [] : [`${by > 0 ? 'added' : 'removed'} ${Math.abs(by) === 1 ? `a ${one}` : `${Math.abs(by)} ${one}s`}`]
  const sizes = [...counted(rows, 'row'), ...counted(columns, 'column')]
  if (sizes.length > 0) return `Changed ${the('table', name)}: ${list(sizes)}`
  for (const [one, was, is] of [
    ['row', before.rows, after.rows],
    ['column', before.columns, after.columns],
  ] as const) {
    const ids = (all: readonly { readonly id: string }[]) => all.map(({ id }) => id)
    if (!isSame(ids(was), ids(is))) return `Changed the order of the ${one}s in ${the('table', name)}`
  }
  const cells = before.rows.flatMap((row, down) =>
    row.cells.flatMap((cell, across) => {
      const now = after.rows[down]?.cells[across] ?? null
      return isSame(cell, now) ? [] : [{ was: String(typed(cell, before) ?? ''), is: String(typed(now, after) ?? '') }]
    }),
  )
  const [only] = cells
  if (cells.length === 1 && only !== undefined)
    return only.is === ''
      ? `Cleared ${quoted(only.was)} in ${the('table', name)}`
      : only.was === ''
        ? `Wrote ${quoted(only.is)} in ${the('table', name)}`
        : `Changed ${quoted(only.was)} to ${quoted(only.is)} in ${the('table', name)}`
  if (cells.length > 1) return `Changed ${cells.length} cells of ${the('table', name)}`
  if (!isSame(before.merges, after.merges)) return `Changed which cells of ${the('table', name)} are merged`
  if (!isSame(before.filter, after.filter))
    return after.filter === undefined
      ? `Showed all rows of ${the('table', name)}`
      : `Filtered ${the('table', name)}: ${filterSays(after)}`
  if (isSame(before.plot, after.plot)) return `Changed the look of ${the('table', name)}`
  if (before.plot === undefined) return `Showed ${the('table', name)} as a chart`
  return after.plot === undefined ? `Showed ${the('chart', name)} as a table` : `Changed ${the('chart', name)}`
}

interface Named {
  readonly id: string
  readonly label: string
}
/** Also which branches were folded or look otherwise. */
export function mapSays(
  before: readonly Branch[] | undefined,
  after: readonly Branch[] | undefined,
  whole: string,
): string {
  const was = new Map(before?.map((one) => [one.id, one])),
    kept = (after ?? []).flatMap((now) => {
      const old = was.get(now.id)
      return old === undefined ? [] : [{ old, now }]
    })
  const says = (word: string, isSo: (pair: (typeof kept)[number]) => boolean) => {
    const names = kept.filter(isSo).map(({ now }) => quoted(now.label))
    if (names.length === 0) return []
    return [`${word} ${list(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)}`]
  }
  const more = [
    ...says('folded', ({ old, now }) => now.collapsed === true && old.collapsed !== true),
    ...says('unfolded', ({ old, now }) => now.collapsed !== true && old.collapsed === true),
    ...says('coloured', ({ old, now }) => now.colour !== old.colour),
    ...says('made bold or plain', ({ old, now }) => now.bold !== old.bold),
  ]
  const parts = partsSay(before, after, whole)
  return more.length === 0 ? parts : `${parts}${parts.includes(': ') ? ', ' : ': '}${more.join(', ')}`
}
/** Which parts of a schedule or a mind map came, went and got another label. */
export function partsSay(before: readonly Named[] = [], after: readonly Named[] = [], whole: string): string {
  const few = (names: readonly string[]) =>
    names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names
  const those = (all: readonly Named[], others: readonly Named[]) =>
    few(all.filter((one) => !others.some(({ id }) => id === one.id)).map(({ label }) => quoted(label)))
  const added = those(after, before),
    gone = those(before, after)
  const renamed = few(
    after.flatMap(({ id, label }) => {
      const was = before.find((one) => one.id === id)?.label
      return was === undefined || was === label ? [] : [`${quoted(was)} to ${quoted(label)}`]
    }),
  )
  const says = [
    ...(added.length === 0 ? [] : [`added ${list(added)}`]),
    ...(gone.length === 0 ? [] : [`removed ${list(gone)}`]),
    ...(renamed.length === 0 ? [] : [`renamed ${list(renamed)}`]),
  ]
  return `Changed ${whole}${says.length === 0 ? '' : `: ${says.join(', ')}`}`
}
