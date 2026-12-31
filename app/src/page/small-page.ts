/**
 * As much of a page as React needs to draw the editor in a test. Nothing has a place or a size but what says so, and
 * events go only to React. It counts what is changed on it.
 */
export class SmallNode {
  parentNode: SmallNode | null = null
  readonly childNodes: SmallNode[] = []
  readonly nodeType: number
  readonly nodeName: string
  readonly ownerDocument: unknown
  constructor(nodeType: number, nodeName: string, ownerDocument: unknown) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.ownerDocument = ownerDocument
  }
  get firstChild(): SmallNode | null {
    return this.childNodes[0] ?? null
  }
  get lastChild(): SmallNode | null {
    return this.childNodes.at(-1) ?? null
  }
  get nextSibling(): SmallNode | null {
    const beside = this.parentNode?.childNodes ?? []
    return beside[beside.indexOf(this) + 1] ?? null
  }
  get parentElement(): SmallNode | null {
    return this.parentNode
  }
  insertBefore(child: SmallNode, before: SmallNode | null): SmallNode {
    changes.count++
    child.parentNode?.removeChild(child)
    this.childNodes.splice(before === null ? this.childNodes.length : this.childNodes.indexOf(before), 0, child)
    child.parentNode = this
    return child
  }
  appendChild(child: SmallNode): SmallNode {
    return this.insertBefore(child, null)
  }
  removeChild(child: SmallNode): SmallNode {
    changes.count++
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
    return child
  }
  append(...children: readonly SmallNode[]): void {
    for (const child of children) this.insertBefore(child, null)
  }
  remove(): void {
    this.parentNode?.removeChild(this)
  }
  contains(other: SmallNode | null): boolean {
    for (let at = other; at !== null; at = at.parentNode) if (at === this) return true
    return false
  }
}
type Heard = (event: unknown) => void
type How = boolean | { readonly capture?: boolean }
const heardAs = (name: string, how: How | undefined): string =>
  how === true || (typeof how === 'object' && how.capture === true) ? `${name}/capture` : name
export const changes = { count: 0 }
export const box = { left: 0, top: 0, x: 0, y: 0, width: 1200, height: 800, right: 1200, bottom: 800 }

export class SmallElement extends SmallNode {
  readonly tagName: string
  readonly namespaceURI: string
  readonly attributes = new Map<string, string>()
  readonly listeners = new Map<string, Heard[]>()
  readonly style: Record<string, unknown>
  readonly clientWidth = box.width
  readonly clientHeight = box.height
  readonly clientLeft = 0
  readonly clientTop = 0
  readonly scrollLeft = 0
  readonly scrollTop = 0
  readonly options: unknown[] = []
  value = ''
  constructor(tag: string, namespace: string, ownerDocument: unknown) {
    super(1, tag, ownerDocument)
    this.tagName = tag.toUpperCase()
    this.namespaceURI = namespace
    this.style = new Proxy<Record<string, unknown>>(
      { setProperty: () => changes.count++ },
      {
        set: (style, name, value) => {
          changes.count++
          return Reflect.set(style, name, value)
        },
      },
    )
  }
  get dataset(): Record<string, string | undefined> {
    return new Proxy({}, { get: (_, name) => this.attributes.get(`data-${String(name)}`) })
  }
  set textContent(text: string) {
    changes.count++
    this.childNodes.length = 0
    if (text !== '') this.appendChild(new SmallText(text, this.ownerDocument))
  }
  setAttribute(name: string, value: string): void {
    changes.count++
    this.attributes.set(name, String(value))
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }
  removeAttribute(name: string): void {
    changes.count++
    this.attributes.delete(name)
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }
  addEventListener(name: string, listener: Heard, how?: How): void {
    const key = heardAs(name, how)
    this.listeners.set(key, [...(this.listeners.get(key) ?? []), listener])
  }
  removeEventListener(name: string, listener: Heard, how?: How): void {
    const key = heardAs(name, how)
    this.listeners.set(
      key,
      (this.listeners.get(key) ?? []).filter((one) => one !== listener),
    )
  }
  /** Knows lists of `tag`, `.class` and `[attribute]`, which is all that the canvas asks for. */
  matches(selector: string): boolean {
    return selector.split(',').some((one) => {
      const [, tag, name, attribute] = /^([a-z]*)(?:\.([\w-]+))?(?:\[([\w-]+)\])?$/.exec(one.trim()) ?? []
      if (tag === undefined) return false
      return (
        (tag === '' || this.nodeName === tag) &&
        (name === undefined || (this.attributes.get('class') ?? '').split(' ').includes(name)) &&
        (attribute === undefined || this.attributes.has(attribute))
      )
    })
  }
  closest(selector: string): SmallElement | null {
    for (let at: SmallNode | null = this; at !== null; at = at.parentNode)
      if (at instanceof SmallElement && at.matches(selector)) return at
    return null
  }
  all(selector: string): readonly SmallElement[] {
    return this.childNodes.flatMap((child) =>
      child instanceof SmallElement ? [...(child.matches(selector) ? [child] : []), ...child.all(selector)] : [],
    )
  }
  getBoundingClientRect(): typeof box {
    return box
  }
  getContext(): null {
    return null
  }
  get id(): string {
    return this.attributes.get('id') ?? ''
  }
  setPointerCapture(): void {}
  focus(): void {}
  showModal(): void {}
  /** Finds what `matches` knows, and nothing by any other selector. */
  querySelector(selector: string): SmallElement | null {
    return this.all(selector)[0] ?? null
  }
  querySelectorAll(selector: string): readonly SmallElement[] {
    return this.all(selector)
  }
  showPopover(): void {}
  hidePopover(): void {}
  scrollIntoView(): void {}
}
export class SmallText extends SmallNode {
  data: string
  constructor(text: string, ownerDocument: unknown) {
    super(3, '#text', ownerDocument)
    this.data = text
  }
  get nodeValue(): string {
    return this.data
  }
  set nodeValue(text: string) {
    changes.count++
    this.data = text
  }
}

/** Puts the page in place of the one that a browser has, and gives the element to draw in. */
export function smallPage(): SmallElement {
  const page = Object.assign(new SmallElement('#document', '', null), {
    createElement: (tag: string) => new SmallElement(tag, 'http://www.w3.org/1999/xhtml', page),
    createElementNS: (namespace: string, tag: string) => new SmallElement(tag, namespace, page),
    createTextNode: (text: string) => new SmallText(text, page),
    getElementById: () => null,
    getSelection: () => null,
    execCommand: () => true,
    queryCommandState: () => false,
    activeElement: null as unknown,
  })
  Object.assign(page, { nodeType: 9, defaultView: globalThis })
  const body = page.createElement('body')
  Object.assign(page, { body, documentElement: body, activeElement: body })
  class Watcher {
    observe(): void {}
    disconnect(): void {}
  }
  const still = { addEventListener: () => undefined, removeEventListener: () => undefined }
  const inBrowser = {
    window: globalThis,
    document: page,
    Element: SmallElement,
    HTMLElement: SmallElement,
    SVGElement: SmallElement,
    Text: SmallText,
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    getComputedStyle: () => ({ fontWeight: '400', fontStyle: 'normal' }),
    HTMLIFrameElement: class {},
    ResizeObserver: Watcher,
    MutationObserver: Watcher,
    devicePixelRatio: 1,
    innerWidth: box.width,
    innerHeight: box.height,
    ...still,
    matchMedia: () => ({ matches: false, ...still }),
    visualViewport: { ...box, offsetTop: 0, scale: 1, ...still },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => undefined,
    localStorage: { getItem: () => null, setItem: () => undefined },
  }
  for (const [name, value] of Object.entries(inBrowser))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  const root = page.createElement('div')
  body.appendChild(root)
  return root
}
