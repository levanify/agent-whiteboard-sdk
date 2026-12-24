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
    return [
      issue.input === undefined && /received undefined/.test(JSON.stringify(branches))
        ? `${name} is missing`
        : wanted.length === 0
          ? `${name} is not right`
          : `${name} has to be ${wanted.join(' or ')}`,
    ]
  }
  if (issue.code === 'invalid_type')
    return [issue.message.endsWith('received undefined') ? `${name} is missing` : `${name} has to be ${issue.expected}`]
  return [`${name}: ${issue.message}`]
}
export function problemWith(error: z.ZodError): string {
  const all = [...new Set(error.issues.flatMap((i) => inside(i, [])))]
  return `${all.slice(0, mostSaid).join('. ')}${all.length > mostSaid ? `, and ${all.length - mostSaid} more problems` : ''}`
}
