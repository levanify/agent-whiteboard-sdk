import { afterEach, expect, test, vi } from 'vitest'
import { type Held, keepsFocus, next, standIn } from './keep-focus.ts'

const held = (item: string, instead?: string): Held<string> => ({ item, instead: () => instead })
const there =
  (...items: readonly string[]) =>
  (item: string) =>
    items.includes(item)

test('after a dialog closes, the focus is back on what opened it', () => {
  expect(next([held('Note'), held('Share'), held('Close')], there('Note', 'Share'))).toBe('Share')
})
test('after a menu closes that was opened by another menu, the focus passes over what is gone', () => {
  expect(next([held('Insert'), held('Link'), held('Web address')], there('Insert'))).toBe('Insert')
})
test('after a row of a list is deleted, the focus is on what took its place', () => {
  expect(next([held('Share'), held('Delete Tom', 'Delete Una')], there('Share', 'Delete Una'))).toBe('Delete Una')
})
test('after a frame is deleted, the focus is on the board and not on the frame before it', () => {
  expect(next([held('Note 1', 'Board'), held('Note 2', 'Board')], there('Note 1', 'Board'))).toBe('Board')
})
test('with nothing left there is nowhere to go', () => {
  expect(next([held('a'), held('b')], there())).toBeUndefined()
})
test('what is drawn anew keeps the focus, and in a list of equal buttons the next one gets it', () => {
  const button = (name: string) => ({ name }),
    named = ({ name }: { readonly name: string }) => name
  const [find, present, panel] = [button('Find'), button('Present'), button('Panel')],
    anew = button('Present')
  expect(standIn(present, [find, present, panel], named)([button('Find'), anew, panel])).toBe(anew)

  const [first, second, third] = [button('Remove'), button('Remove'), button('Remove')],
    inList = standIn(second, [first, second, third], named)
  expect(inList([first, third])).toBe(third)
  expect(inList([first])).toBe(first)
  expect(inList([])).toBeUndefined()
})

afterEach(() => void vi.unstubAllGlobals())
test('a press in another field gets the focus there, although the field that is left goes away', () => {
  let changed = () => {}
  const page: { activeElement: unknown; body: unknown } = { activeElement: null, body: {} },
    hears = new Map<string, (event: unknown) => void>()
  class Thing {
    isConnected = true
    ownerDocument = page
    addEventListener = (name: string, go: (event: unknown) => void) => void hears.set(name, go)
    removeEventListener = () => {}
    querySelectorAll = () => []
    closest = () => null
    matches = () => false
    checkVisibility = () => true
    focus = () => {
      hears.get('focusout')?.({ target: page.activeElement, relatedTarget: this })
      page.activeElement = this
      hears.get('focusin')?.({ target: this })
    }
  }
  vi.stubGlobal('HTMLElement', Thing)
  vi.stubGlobal('SVGElement', class {})
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(go: () => void) {
        changed = go
      }
      observe() {}
      disconnect() {}
    },
  )
  const [root, frame, writing, field] = [new Thing(), new Thing(), new Thing(), new Thing()]
  const close = keepsFocus(() => frame as unknown as HTMLElement)(root as unknown as HTMLElement)
  writing.focus()
  // The browser has taken the focus from the text and not yet given it to the field when the text goes away.
  hears.get('focusout')?.({ target: writing, relatedTarget: field })
  page.activeElement = page.body
  writing.isConnected = false
  changed()
  expect(page.activeElement).toBe(page.body)
  page.activeElement = field
  hears.get('focusin')?.({ target: field })

  // A field that goes away by itself still leaves the focus to the frame.
  field.isConnected = false
  hears.get('focusout')?.({ target: field, relatedTarget: null })
  page.activeElement = page.body
  changed()
  expect(page.activeElement).toBe(frame)
  close?.()
})

test('a field that is drawn anew with what was written in it keeps the focus, and no button gets it', () => {
  let changed = () => {}
  const page: { activeElement: unknown; body: unknown } = { activeElement: null, body: {} },
    hears = new Map<string, (event: unknown) => void>()
  let shown: Thing[] = []
  class Thing {
    isConnected = true
    ownerDocument = page
    addEventListener = (name: string, go: (event: unknown) => void) => void hears.set(name, go)
    removeEventListener = () => {}
    querySelectorAll = () => shown
    checkVisibility = () => true
    isSelected = false
    readonly name: string
    readonly kind: 'field' | 'button' | 'panel'
    constructor(name: string, kind: 'field' | 'button' | 'panel') {
      this.name = name
      this.kind = kind
    }
    closest = (what: string) => (what.includes('.ao-panel') ? panel : null)
    matches = (what: string) => what.startsWith('textarea') && this.kind === 'field'
    getAttribute = () => this.name
    select = () => {
      this.isSelected = true
    }
    focus = () => {
      page.activeElement = this
      hears.get('focusin')?.({ target: this })
    }
  }
  vi.stubGlobal('HTMLElement', Thing)
  vi.stubGlobal('SVGElement', class {})
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(go: () => void) {
        changed = go
      }
      observe() {}
      disconnect() {}
    },
  )
  const panel = new Thing('Panel', 'panel'),
    [x, flip, anew] = [new Thing('X', 'field'), new Thing('Flip', 'button'), new Thing('X', 'field')]
  shown = [x, flip]
  const close = keepsFocus(() => null)(panel as unknown as HTMLElement)
  x.focus()
  x.isConnected = false
  shown = [anew, flip]
  page.activeElement = page.body
  changed()
  expect(page.activeElement).toBe(anew)
  expect(anew.isSelected).toBe(true)

  // A field that is gone for good still leaves the focus to a button.
  anew.isConnected = false
  shown = [flip]
  page.activeElement = page.body
  changed()
  expect(page.activeElement).toBe(flip)
  close?.()
})
