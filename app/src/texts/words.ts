import { existsSync, writeFileSync } from 'node:fs'
import { languages, type Words } from '../../../packages/react/src/language/speaking.ts'

export interface Used {
  readonly english: string
  readonly at: string
}
export const foreign = Object.keys(languages).filter((locale) => locale !== 'en')
/** Between the languages in the list of what is missing. Nobody writes it in a text. */
const bar = ' ¦ '
const fileOf = (folder: string, locale: string): string => `${folder}${locale.toLowerCase()}.ts`
const quoted = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

const valuesIn = (text: string): string =>
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name))].sort().join(' ')
/** How many forms of a word a language has for numbers, at most. */
const formsIn = (locale: string): number => new Intl.PluralRules(locale).resolvedOptions().pluralCategories.length

/** What is wrong with the words of one language for one text, if something is. */
export function faultOf(english: string, words: string, locale: string): string | undefined {
  const forms = words.split('|')
  if (words.trim() === '') return 'is empty'
  if (!english.includes('|') && forms.length > 1) return 'has several forms, and the English has one'
  if (forms.length > formsIn(locale)) return `has ${forms.length} forms, and the language has ${formsIn(locale)}`
  const wanted = valuesIn(english)
  // "A private note" need not say that it is one.
  const withoutCount = valuesIn(english.replaceAll('{count}', ''))
  for (const [at, form] of forms.entries())
    if (valuesIn(form) !== wanted && (at === forms.length - 1 || valuesIn(form) !== withoutCount))
      return `needs the values “${wanted}”, and has “${valuesIn(form)}”`
  return undefined
}

/** The words of all languages, in the files where they are kept. */
export class Dictionaries {
  readonly #root: string
  readonly #files = new Map<string, Words>()

  constructor(root: string) {
    this.#root = root
  }
  static async read(root: string, folders: readonly string[]): Promise<Dictionaries> {
    const all = new Dictionaries(root)
    for (const folder of folders)
      for (const locale of foreign) {
        const file = fileOf(folder, locale)
        const { words } = existsSync(root + file)
          ? ((await import(root + file)) as { readonly words: Words })
          : { words: {} }
        all.#files.set(file, words)
      }
    return all
  }
  of(folder: string, locale: string): Words {
    return this.#files.get(fileOf(folder, locale)) ?? {}
  }
  /** Puts new words where they belong, brings along those of texts that moved, and takes out what is said nowhere. */
  settle(used: Readonly<Record<string, readonly Used[]>>, added: ReadonlyMap<string, Words>): readonly string[] {
    const changed: string[] = [],
      folders = Object.keys(used)
    for (const locale of foreign) {
      const known: Words = Object.assign({}, ...folders.map((folder) => this.of(folder, locale)), added.get(locale))
      for (const [folder, texts] of Object.entries(used)) {
        const file = fileOf(folder, locale),
          now = this.of(folder, locale),
          wanted = new Set(texts.map(({ english }) => english)),
          order = [...new Set([...Object.keys(now), ...wanted])].filter((one) => wanted.has(one) && known[one])
        const next = Object.fromEntries(order.map((english) => [english, known[english] ?? '']))
        if (JSON.stringify(next) === JSON.stringify(now)) continue
        const from = folder.startsWith('app/') ? '@agent-whiteboard/react' : './speaking.ts',
          lines = Object.entries(next).map(([english, words]) => `  ${quoted(english)}: ${quoted(words)},\n`)
        writeFileSync(
          this.#root + file,
          `import type { Words } from '${from}'\n\nexport const words: Words = {\n${lines.join('')}}\n`,
        )
        this.#files.set(file, next)
        changed.push(file)
      }
    }
    return changed
  }
  /** What keeps the languages from being whole, each with how to put it right. */
  faults(used: Readonly<Record<string, readonly Used[]>>): readonly string[] {
    const found: string[] = []
    for (const locale of foreign)
      for (const [folder, texts] of Object.entries(used)) {
        const file = fileOf(folder, locale),
          words = this.of(folder, locale),
          wanted = new Set(texts.map(({ english }) => english))
        for (const { english, at } of texts) {
          const one = words[english],
            fault = one === undefined ? undefined : faultOf(english, one, locale)
          if (one === undefined) found.push(`${at}: “${english}” has no words in ${file}. Add a line for it there`)
          else if (fault !== undefined) found.push(`${file}: “${english}” ${fault}`)
        }
        for (const english of Object.keys(words))
          if (!wanted.has(english))
            found.push(`${file}: “${english}” is said nowhere. Run \`pnpm texts\` to take it out`)
      }
    return found
  }
  /** A line for each text that some language has no words for, with a place for each language. */
  missing(used: Readonly<Record<string, readonly Used[]>>): readonly string[] {
    return Object.entries(used).flatMap(([folder, texts]) =>
      texts.flatMap(({ english }) => {
        const all = foreign.map((locale) => this.of(folder, locale)[english] ?? '')
        return all.includes('') ? [[english, ...all].join(bar)] : []
      }),
    )
  }
}
/** Reads such lines after somebody filled them in. */
export function filledIn(list: string): ReadonlyMap<string, Words> {
  const added = new Map<string, Record<string, string>>(foreign.map((locale) => [locale, {}]))
  for (const line of list.split('\n').filter((one) => one.includes('¦'))) {
    const [english = '', ...all] = line.split('¦').map((one) => one.trim())
    for (const [at, locale] of foreign.entries()) {
      const words = all[at],
        into = added.get(locale)
      if (words !== undefined && words !== '' && into !== undefined) into[english] = words
    }
  }
  return added
}
