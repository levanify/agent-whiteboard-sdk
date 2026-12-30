import { type Language, language, locale, wordFor } from './speaking.ts'

type Names<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never
export type Value = string | number
type Given<Text extends string, Kind> = [Names<Text>] extends [never]
  ? []
  : [values: Readonly<Record<Names<Text>, Kind>> & { readonly count?: number }]
export type Fill<Kind, Whole = string> = <const Text extends string>(
  english: Text,
  ...values: Given<Text, Kind>
) => Whole

const kept = <T>(make: (locale: string) => T) => {
  const made = new Map<string, T>()
  return (locale: string): T => {
    const known = made.get(locale) ?? make(locale)
    made.set(locale, known)
    return known
  }
}
const numbersIn = kept((locale) => new Intl.NumberFormat(locale)),
  pluralsIn = kept((locale) => {
    const rules = new Intl.PluralRules(locale)
    return {
      rules,
      forms: rules.resolvedOptions().pluralCategories.toSorted((a, b) => order.indexOf(a) - order.indexOf(b)),
    }
  }),
  listsIn = kept((locale) => new Intl.ListFormat(locale))
const order = ['zero', 'one', 'two', 'few', 'many', 'other']

/** The form for the first number in it: "{count} frame|{count} frames". */
export function formOf(text: string, values: Readonly<Record<string, unknown>>, locale: string): string {
  const forms = text.split('|'),
    count = Object.values(values).find((value) => typeof value === 'number')
  if (forms.length === 1 || count === undefined) return text
  const { rules, forms: names } = pluralsIn(locale)
  return forms[names.indexOf(rules.select(count))] ?? forms.at(-1) ?? text
}
const filled = (text: string, values: Readonly<Record<string, Value>>, locale: string): string =>
  formOf(text, values, locale).replaceAll(/\{(\w+)\}/g, (whole, name: string) => {
    const value = values[name]
    return value === undefined ? whole : typeof value === 'number' ? numbersIn(locale).format(value) : value
  })
/** The same English may need two words elsewhere. What is behind an @ says which one it is: "Open@comments". */
const plain = (english: string): string => english.replace(/@\w+$/, '')
/**
 * What the interface says, in the language that was chosen. The English stands here, with {names} for what goes into it
 * and with | between one and several. `pnpm texts` tells which words a language still needs.
 */
export const phrase: Fill<Value> = (english, ...[values]) => {
  const foreign = wordFor(english)
  if (values === undefined) return foreign ?? plain(english)
  return foreign === undefined
    ? filled(plain(english), values, language() === 'en' ? locale() : 'en')
    : filled(foreign, values, locale())
}
/** The same for a name that is not written here, such as that of a shape. */
export const nameIn = (english: string): string => wordFor(english) ?? english
/** A key by what is printed on it. "Delete" is a key and something to do. */
export const keyName = (key: string): string => wordFor(`${key}@key`) ?? key
/** A name in the middle of a sentence, where only German keeps its capital. */
export const nameWithin = (name: string): string => (language() === 'de' ? name : name.toLowerCase())
/** "Ana, Ben and Cy" */
export const allOf = (names: readonly string[]): string => listsIn(locale()).format(names)
export const dated = (at: string | number, look: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale(), look).format(new Date(at))

/** For a table of words outside of a component. It is read as if it was written there, in the language of the moment. */
export function perLanguage<Table extends object>(make: () => Table): Table {
  const made = new Map<Language, Table>()
  const now = (): Table => {
    const known = made.get(language()) ?? make()
    made.set(language(), known)
    return known
  }
  return new Proxy((Array.isArray(now()) ? [] : {}) as Table, {
    get: (_, name) => Reflect.get(now(), name),
    has: (_, name) => Reflect.has(now(), name),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, name) => Reflect.getOwnPropertyDescriptor(now(), name),
  })
}
