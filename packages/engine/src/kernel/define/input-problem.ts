import { type Issue, issuesOf, type Path } from './issues.ts'
import type { Unread } from './read-as.ts'

const mostSaid = 4
const depth = (issues: readonly Issue[]): number => issues.reduce((most, i) => Math.max(most, i.path.length), 0)
const isMissing = (issues: readonly Issue[]): boolean =>
  issues.some((i) => (i.kind === 'type' ? i.given === 'undefined' : i.kind === 'none' && i.branches.some(isMissing)))
function inFormat({ format, pattern, text }: Issue & { readonly kind: 'format' }): string {
  if (format === 'regex' && pattern === '/\\S/') return ' cannot be empty'
  if (format === 'date') return ' has to be a date such as 2026-07-03'
  if (format === 'regex' && pattern === '/^#[0-9a-fA-F]{6}$/') return ' has to be a colour such as #1f5eff'
  const [, prefix] = /^\/\^([a-z]_)\[/.exec(pattern) ?? []
  return prefix === undefined ? `: ${text}` : ` has to be ${prefix} and then letters or digits`
}
function inside(issue: Issue, above: Path): readonly string[] {
  const path = [...above, ...issue.path],
    at = path
      .map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`))
      .join('')
      .replace(/^\./, ''),
    name = at === '' ? 'The input' : at
  switch (issue.kind) {
    case 'unknown':
      return issue.keys.map((key) => `"${key}" is not known${at === '' ? '' : ` in ${at}`}`)
    case 'none': {
      const branches = issue.branches
          .filter((b) => b.length > 0)
          .toSorted((a, b) => (depth(a) === depth(b) ? a.length - b.length : depth(b) - depth(a))),
        [closest = []] = branches
      if (depth(closest) > 0) return closest.flatMap((i) => inside(i, path))
      const wanted = new Set(branches.flatMap((b) => b.flatMap((i) => (i.kind === 'type' ? [i.wanted] : []))))
      // Words that are possible come from a field that tells branches apart, or from the branches themselves.
      const words = new Set([
          ...(issue.names ?? []),
          ...branches.flatMap((b) => b.flatMap((i) => (i.kind === 'value' ? i.values : []))),
        ]),
        possible = [...(words.size === 0 ? [] : [`one of ${[...words].map(String).join(', ')}`]), ...wanted]
      if (branches.some(isMissing)) return [`${name} is missing`]
      return [possible.length > 0 ? `${name} has to be ${possible.join(' or ')}` : `${name} is not right`]
    }
    case 'type':
      return [issue.given === 'undefined' ? `${name} is missing` : `${name} has to be ${issue.wanted}`]
    case 'format':
      return [`${name}${inFormat(issue)}`]
    // A rule about the whole input says all of it in its own words.
    case 'own':
      return [at === '' ? issue.text : `${name}: ${issue.text}`]
    default:
      return [`${name}: ${textOf(issue)}`]
  }
}
export function problemWith({ schema, given }: Unread): string {
  const all = [...new Set(issuesOf(schema, given).flatMap((i) => inside(i, [])))]
  const more = all.length - mostSaid
  return `${all.slice(0, mostSaid).join('. ')}${more > 0 ? `, and ${more} more ${more === 1 ? 'problem' : 'problems'}` : ''}`
}

const quoted = (value: unknown): string => (typeof value === 'string' ? `"${value}"` : String(value))
function textOf(issue: Issue): string {
  switch (issue.kind) {
    case 'type':
      return `Invalid input: expected ${issue.wanted}, received ${issue.given}`
    case 'value':
      return issue.values.length === 1
        ? `Invalid input: expected ${issue.values.map(quoted).join('')}`
        : `Invalid option: expected one of ${issue.values.map(quoted).join('|')}`
    case 'unknown':
      return `Unrecognized key${issue.keys.length > 1 ? 's' : ''}: ${issue.keys.map(quoted).join(', ')}`
    case 'none':
      return issue.names === undefined
        ? 'Invalid input'
        : `Invalid discriminator value. Expected ${issue.names.map((name) => `'${String(name)}'`).join(' | ')}`
    default:
      return issue.text
  }
}
export interface Problem {
  readonly kind: Issue['kind']
  readonly path: Path
  readonly message: string
  /** The keys that nobody knows, if that is the problem. */
  readonly unknown?: readonly string[]
}
/** Every problem, with the place where it is. */
export const problemsOf = ({ schema, given }: Unread): readonly Problem[] =>
  issuesOf(schema, given).map((issue) => ({
    kind: issue.kind,
    path: issue.path,
    message: textOf(issue),
    ...(issue.kind === 'unknown' ? { unknown: issue.keys } : {}),
  }))
export const isAllTooBig = ({ schema, given }: Unread): boolean =>
  issuesOf(schema, given).every((issue) => issue.kind === 'size' && issue.tooBig)

const step = (key: PropertyKey, n: number): string => {
  if (typeof key === 'number') return `[${key}]`
  const name = String(key)
  return /[^\w$]/.test(name) ? `[${JSON.stringify(name)}]` : `${n === 0 ? '' : '.'}${name}`
}
/** All problems, each on lines of its own, those of the whole first. */
export const problemsInFull = (unread: Unread): string =>
  problemsOf(unread)
    .toSorted((a, b) => a.path.length - b.path.length)
    .flatMap(({ path, message }) => [
      `✖ ${message}`,
      ...(path.length === 0 ? [] : [`  → at ${path.map(step).join('')}`]),
    ])
    .join('\n')
