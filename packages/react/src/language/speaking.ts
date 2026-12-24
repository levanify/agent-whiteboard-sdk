import { useSyncExternalStore } from 'react'

/** The languages of the interface, each by its own name. English is what the code says. */
export const languages = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  ja: '日本語',
  'zh-Hans': '简体中文',
} as const
export type Language = keyof typeof languages
/** The English of the code, and what it is called in another language. */
export type Words = Readonly<Record<string, string>>
/** Where the words of each language come from. They are loaded when the language is chosen. */
export type Books = Readonly<Record<Exclude<Language, 'en'>, () => Promise<{ readonly words: Words }>>>

const books: Books[] = [
  {
    de: () => import('./de.ts'),
    fr: () => import('./fr.ts'),
    es: () => import('./es.ts'),
    ja: () => import('./ja.ts'),
    'zh-Hans': () => import('./zh-hans.ts'),
  },
]
/** For a page around the editor, which has words of its own. Call it before `speak`. */
export const alsoSpeak = (more: Books): void => void books.push(more)

let now: Language = 'en',
  words: Words = {},
  coming: { readonly language: Language; readonly done: Promise<void> } | undefined
const listeners = new Set<() => void>()
export const language = (): Language => now
export const wordFor = (english: string): string | undefined => words[english]

/**
 * Turns the interface to a language, for the whole page. A language that cannot be loaded leaves it as it is. Asked
 * twice for the same one, it answers with the same promise.
 */
export function speak(next: Language): Promise<void> {
  if (coming?.language === next) return coming.done
  const load = next === 'en' ? [] : books.map((book) => book[next]())
  const done = Promise.all(load).then(
    (loaded) => {
      if (coming?.done !== done) return
      ;[now, words] = [next, Object.assign({}, ...loaded.map((book) => book.words))]
      for (const listener of listeners) listener()
    },
    () => undefined,
  )
  coming = { language: next, done }
  return done
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
/** Give it as the `key` of what is drawn: the compiler keeps words that do not change, and would keep the old ones. */
export const useLanguage = (): Language => useSyncExternalStore(subscribe, language, language)

/** The first language of the browser that there is. Only its simplified Chinese is ours. */
export function languageOf(wanted: readonly string[]): Language {
  for (const tag of wanted) {
    const { language: one, script } = new Intl.Locale(tag).maximize(),
      found = one === 'zh' ? `zh-${script}` : one
    if (found in languages) return found as Language
  }
  return 'en'
}
/** The language as this person's browser writes it, such as British English, for dates and numbers. */
export const locale = (): string =>
  (typeof navigator === 'undefined' ? [] : (navigator.languages ?? [])).find(
    (tag) => languageOf([tag]) === now && tag.startsWith(now.slice(0, 2)),
  ) ?? now
