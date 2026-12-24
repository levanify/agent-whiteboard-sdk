import type { z } from 'zod'

type Issue = z.core.$ZodIssue
const mostSaid = 4
const depth = (issues: readonly Issue[]): number => issues.reduce((most, i) => Math.max(most, i.path.length), 0)
function inside(issue: Issue, above: readonly PropertyKey[]): readonly string[] {
  const path = [...above, ...issue.path],
    at = path
      .map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`))
      .join('')
      .replace(/^\./, ''),
    name = at === '' ? 'The input' : at
  if (issue.code === 'unrecognized_keys')
    return issue.keys.map((key) => `"${key}" is not known${at === '' ? '' : ` in ${at}`}`)
  if (issue.code === 'invalid_union') {
    const branches = [...issue.errors]
        .filter((b) => b.length > 0)
        .sort((a, b) => (depth(a) === depth(b) ? a.length - b.length : depth(b) - depth(a))),
      [closest = []] = branches
    if (depth(closest) > 0) return closest.flatMap((i) => inside(i, path))
    const wanted = [
      ...new Set(branches.flatMap((b) => b.flatMap((i) => (i.code === 'invalid_type' ? [i.expected] : [])))),
    ]
    // Words that are possible come from a field that tells branches apart, or from the branches themselves.
    const words = [
        ...('options' in issue && Array.isArray(issue.options) ? issue.options : []),
        ...branches.flatMap((b) => b.flatMap((i) => (i.code === 'invalid_value' ? i.values : []))),
      ],
      possible = [...(words.length === 0 ? [] : [`one of ${[...new Set(words)].map(String).join(', ')}`]), ...wanted]
    return [
      issue.input === undefined && /received undefined/.test(JSON.stringify(branches))
        ? `${name} is missing`
        : possible.length > 0
          ? `${name} has to be ${possible.join(' or ')}`
          : `${name} is not right`,
    ]
  }
  if (issue.code === 'invalid_type')
    return [issue.message.endsWith('received undefined') ? `${name} is missing` : `${name} has to be ${issue.expected}`]
  // A rule about the whole input says all of it in its own words.
  if (issue.code === 'custom' && at === '') return [issue.message]
  if (issue.code === 'invalid_format' && issue.format === 'regex' && issue.pattern === '/\\S/')
    return [`${name} cannot be empty`]
  if (issue.code === 'invalid_format' && issue.format === 'date') return [`${name} has to be a date such as 2026-07-03`]
  if (issue.code === 'invalid_format' && issue.format === 'regex' && issue.pattern === '/^#[0-9a-fA-F]{6}$/')
    return [`${name} has to be a colour such as #1f5eff`]
  const [, prefix] = (issue.code === 'invalid_format' && issue.pattern?.match(/^\/\^([a-z]_)\[/)) || []
  if (prefix !== undefined) return [`${name} has to be ${prefix} and then letters or digits`]
  return [`${name}: ${issue.message}`]
}
export function problemWith(error: z.ZodError): string {
  const all = [...new Set(error.issues.flatMap((i) => inside(i, [])))]
  const more = all.length - mostSaid
  return `${all.slice(0, mostSaid).join('. ')}${more > 0 ? `, and ${more} more ${more === 1 ? 'problem' : 'problems'}` : ''}`
}
