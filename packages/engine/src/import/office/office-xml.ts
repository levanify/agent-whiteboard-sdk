import { attribute, type Element, type Node } from '../../xml/element.ts'
import { textOfBytes } from '../../xml/encoding.ts'
import { BrokenXml, readXml } from '../../xml/read.ts'
import { Unreadable } from './unreadable.ts'

/** The names that our code uses, whatever a file calls them. */
const usual: ReadonlyMap<string, string> = new Map([
  ['schemas.openxmlformats.org/drawingml/2006/main', 'a'],
  ['schemas.openxmlformats.org/presentationml/2006/main', 'p'],
  ['schemas.openxmlformats.org/wordprocessingml/2006/main', 'w'],
  ['schemas.openxmlformats.org/spreadsheetml/2006/main', 'x'],
  ['schemas.openxmlformats.org/drawingml/2006/chart', 'c'],
  ['schemas.openxmlformats.org/drawingml/2006/diagram', 'dgm'],
  ['schemas.openxmlformats.org/drawingml/2006/picture', 'pic'],
  ['schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', 'wp'],
  ['schemas.openxmlformats.org/officeDocument/2006/relationships', 'r'],
  ['schemas.openxmlformats.org/officeDocument/2006/math', 'm'],
  ['schemas.openxmlformats.org/package/2006/relationships', 'rel'],
  ['schemas.openxmlformats.org/package/2006/content-types', 'ct'],
  ['schemas.openxmlformats.org/markup-compatibility/2006', 'mc'],
  ['schemas.microsoft.com/office/word/2010/wordprocessingShape', 'wps'],
  ['schemas.microsoft.com/office/word/2010/wordprocessingGroup', 'wpg'],
  ['schemas.microsoft.com/office/drawing/2010/main', 'a14'],
  // A drawing of SmartArt is written as a slide is.
  ['schemas.microsoft.com/office/drawing/2008/diagram', 'p'],
  // The stricter form of the same standard.
  ['purl.oclc.org/ooxml/drawingml/main', 'a'],
  ['purl.oclc.org/ooxml/presentationml/main', 'p'],
  ['purl.oclc.org/ooxml/wordprocessingml/main', 'w'],
  ['purl.oclc.org/ooxml/spreadsheetml/main', 'x'],
  ['purl.oclc.org/ooxml/drawingml/chart', 'c'],
  ['purl.oclc.org/ooxml/drawingml/diagram', 'dgm'],
  ['purl.oclc.org/ooxml/drawingml/picture', 'pic'],
  ['purl.oclc.org/ooxml/drawingml/wordprocessingDrawing', 'wp'],
  ['purl.oclc.org/ooxml/officeDocument/relationships', 'r'],
  ['purl.oclc.org/ooxml/officeDocument/math', 'm'],
  ['urn:schemas-microsoft-com:vml', 'v'],
])
type Scope = ReadonlyMap<string, string>
/** Not the old drawings of Windows, because a picture always comes with them. */
const shortNames = new Set([...usual.values()].filter((name) => name !== 'v'))

function widened(scope: Scope, { attributes }: Element): Scope {
  let inner: Map<string, string> | undefined
  for (const [name, address] of Object.entries(attributes)) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue
    inner ??= new Map(scope)
    inner.set(name.slice(6), usual.get(address.replace(/^https?:\/\//, '')) ?? '?')
  }
  return inner ?? scope
}
function renamed(name: string, scope: Scope, bare: string | undefined): string {
  const cut = name.indexOf(':'),
    prefix = cut < 0 ? bare : (scope.get(name.slice(0, cut)) ?? '?')
  return prefix === undefined || prefix === '' ? name : `${prefix}:${name.slice(cut + 1)}`
}
/** A newer way to draw something comes with an older one. We take the first that we know. */
function chosen(node: Element, scope: Scope): readonly Node[] {
  const isKnown = (one: Element): boolean =>
    (attribute(one, 'Requires') ?? '?').split(/\s+/).every((prefix) => {
      const inner = widened(scope, one).get(prefix)
      return inner !== undefined && shortNames.has(inner)
    })
  const ways = node.children.filter((one) => typeof one !== 'string'),
    local = (one: Element) => one.name.slice(one.name.indexOf(':') + 1)
  return (
    (ways.find((one) => local(one) === 'Choice' && isKnown(one)) ?? ways.find((one) => local(one) === 'Fallback'))
      ?.children ?? []
  )
}
function plain(node: Element, outer: Scope): Element {
  const scope = widened(outer, node),
    attributes: Record<string, string> = {}
  for (const [name, value] of Object.entries(node.attributes))
    if (!name.startsWith('xmlns')) attributes[renamed(name, scope, undefined)] = value
  const inside = (children: readonly Node[]): readonly Node[] =>
    children.flatMap((one) => {
      if (typeof one === 'string') return [one]
      const here = widened(scope, one)
      return renamed(one.name, here, here.get('')) === 'mc:AlternateContent'
        ? inside(chosen(one, here))
        : [plain(one, scope)]
    })
  return { name: renamed(node.name, scope, scope.get('')), attributes, children: inside(node.children) }
}

/** The text of a part. Most programs write UTF-8. */
export function partText(bytes: Uint8Array): string {
  const isWide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
  return isWide ? new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes) : textOfBytes(bytes)
}
/** One part of an Office file, with the names that our code uses. It can define nothing of its own and point nowhere. */
export function officeXml(text: string): Element {
  try {
    return plain(readXml(text), new Map())
  } catch (problem) {
    if (problem instanceof BrokenXml || problem instanceof RangeError)
      throw new Unreadable('invalid', 'This file is damaged. Open it in its own program and save it again')
    throw problem
  }
}
