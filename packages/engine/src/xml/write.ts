import type { Element } from './element.ts'

const forText: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
])
const forValue: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ['\n', '&#10;'],
  ['\r', '&#13;'],
  ['\t', '&#9;'],
])
const allowed = (code: number): boolean =>
  code >= 32 ? code !== 0xfffe && code !== 0xffff : code === 9 || code === 10 || code === 13
function clean(text: string): string {
  for (let i = 0; i < text.length; i++)
    if (!allowed(text.charCodeAt(i)))
      return Array.from(text)
        .filter((c) => allowed(c.charCodeAt(0)))
        .join('')
        .toWellFormed()
  return text.toWellFormed()
}
export const escapeText = (text: string): string => clean(text).replace(/[&<>]/g, (c) => forText.get(c) ?? c)
export const escapeValue = (text: string): string => clean(text).replace(/[&<>"\n\r\t]/g, (c) => forValue.get(c) ?? c)

export function writeXml(root: Element, declaration = true): string {
  const out: string[] = declaration ? ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'] : []
  const write = (e: Element): void => {
    out.push('<', e.name)
    for (const [name, value] of Object.entries(e.attributes)) out.push(' ', name, '="', escapeValue(value), '"')
    if (e.children.length === 0) {
      out.push('/>')
      return
    }
    out.push('>')
    for (const c of e.children)
      if (typeof c === 'string') out.push(escapeText(c))
      else write(c)
    out.push('</', e.name, '>')
  }
  write(root)
  return out.join('')
}
