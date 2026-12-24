import type { Attributes, Element, Node } from './element.ts'

const named: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
])
export class BrokenXml extends Error {}

const allowed = (code: number): boolean =>
  (code >= 32 && code < 0xd800) ||
  code === 9 ||
  code === 10 ||
  code === 13 ||
  (code > 0xdfff && code < 0xfffe) ||
  (code > 0xffff && code <= 0x10ffff)
function entity(whole: string, word: string | undefined, ten: string | undefined, sixteen: string | undefined): string {
  if (word !== undefined) {
    const sign = named.get(word)
    if (sign !== undefined) return sign
  }
  const code = ten === undefined ? Number.parseInt(sixteen ?? '', 16) : Number(ten)
  if (!allowed(code)) throw new BrokenXml(`${whole.slice(0, 20)} means nothing`)
  return String.fromCodePoint(code)
}
export const unescaped = (text: string): string =>
  text.includes('&') ? text.replace(/&(?:([a-z]+);|#(\d+);|#x([\da-f]+);)?/gi, entity) : text

class Open implements Element {
  readonly name: string
  readonly attributes: Attributes
  readonly #children: Node[] = []
  constructor(name: string, attributes: Attributes) {
    this.name = name
    this.attributes = attributes
  }
  get children(): readonly Node[] {
    return this.#children
  }
  add(node: Node): void {
    this.#children.push(node)
  }
  done(): Element {
    return {
      name: this.name,
      attributes: this.attributes,
      children: this.#children.map((c) => (c instanceof Open ? c.done() : c)),
    }
  }
}

const endsName = (code: number): boolean =>
  code < 64 &&
  (code <= 47 ? code <= 32 || code === 34 || code === 38 || code === 39 || code === 47 : code >= 60 && code <= 62)
function nameFrom(text: string, from: number): string {
  let end = from
  while (end < text.length && !endsName(text.charCodeAt(end))) end++
  if (end === from) throw new BrokenXml('A name is missing in a tag')
  return text.slice(from, end)
}
function attributesIn(
  text: string,
  from: number,
): { readonly attributes: Attributes; readonly end: number; readonly closed: boolean } {
  const attributes: Record<string, string> = {}
  let i = from
  for (;;) {
    const gap = i
    while (text.charCodeAt(i) <= 32) i++
    const c = text[i]
    if (c === '>') return { attributes, end: i + 1, closed: false }
    if (c === '/' && text[i + 1] === '>') return { attributes, end: i + 2, closed: true }
    if (c === undefined) throw new BrokenXml('The file ends inside a tag')
    const name = nameFrom(text, i)
    let at = i + name.length
    while (text.charCodeAt(at) <= 32) at++
    if (text[at] !== '=') throw new BrokenXml(`The attribute ${name.slice(0, 40)} has no value`)
    at++
    while (text.charCodeAt(at) <= 32) at++
    const mark = text[at]
    if (mark !== '"' && mark !== "'") throw new BrokenXml(`The attribute ${name.slice(0, 40)} has no quotes`)
    const end = text.indexOf(mark, at + 1)
    if (end < 0) throw new BrokenXml(`The attribute ${name.slice(0, 40)} never ends`)
    if (gap === i || (name in attributes && (name === '__proto__' || Object.hasOwn(attributes, name))))
      throw new BrokenXml(`The attribute ${name.slice(0, 40)} stands where it cannot stand`)
    attributes[name] = unescaped(text.slice(at + 1, end))
    i = end + 1
  }
}

const deepest = 1_000
export function readXml(text: string): Element {
  const stack: Open[] = []
  let root: Open | undefined
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const add = (node: Node): void => {
    const open = stack.at(-1)
    if (open === undefined) throw new BrokenXml('There is text outside the root')
    open.add(node)
  }
  const outside = (words: string): void => {
    if (words.trim() !== '') throw new BrokenXml('There is text outside the root')
  }
  while (i < text.length) {
    const tag = text.indexOf('<', i)
    if (tag < 0) {
      outside(text.slice(i))
      break
    }
    if (tag > i) {
      if (stack.length > 0) add(unescaped(text.slice(i, tag)))
      else outside(text.slice(i, tag))
    }
    const next = text[tag + 1]
    if (next === '?') {
      i = after(text, '?>', tag)
      continue
    }
    if (next === '!') {
      if (text.startsWith('<![CDATA[', tag)) {
        const end = text.indexOf(']]>', tag)
        if (end < 0) throw new BrokenXml('A block of text never ends')
        add(text.slice(tag + 9, end))
        i = end + 3
        continue
      }
      if (text.startsWith('<!DOCTYPE', tag)) throw new BrokenXml('A file with its own definitions is not accepted')
      i = after(text, '-->', tag)
      continue
    }
    if (next === '/') {
      const end = text.indexOf('>', tag),
        name = text.slice(tag + 2, end).trim(),
        open = stack.pop()
      if (open === undefined || open.name !== name)
        throw new BrokenXml(`</${name.slice(0, 40)}> closes something that is not open`)
      i = end + 1
      continue
    }
    const name = nameFrom(text, tag + 1),
      read = attributesIn(text, tag + 1 + name.length)
    const open = new Open(name, read.attributes)
    if (stack.length === 0) {
      if (root !== undefined) throw new BrokenXml('The file has two roots')
      root = open
    } else add(open)
    if (!read.closed) stack.push(open)
    if (stack.length > deepest) throw new BrokenXml('This file is nested deeper than any program writes')
    i = read.end
  }
  if (root === undefined || stack.length > 0) throw new BrokenXml('The file ends too early')
  return root.done()
}
export function readIfWhole(text: string): Element | undefined {
  try {
    return readXml(text)
  } catch (problem) {
    if (problem instanceof BrokenXml) return undefined
    throw problem
  }
}
function after(text: string, mark: string, from: number): number {
  const end = text.indexOf(mark, from)
  if (end < 0) throw new BrokenXml('The file ends too early')
  return end + mark.length
}
